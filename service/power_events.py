"""Turning the strip off on PC shutdown and sleep.

Why the legacy Task Scheduler approach fails: the task is triggered by an
event-log entry that is written when Windows is already stopping services,
Bluetooth included. Applications that own a *window* are asked much earlier,
with WM_QUERYENDSESSION, while everything still works. So the service creates
an invisible window just to receive that message (and WM_POWERBROADCAST for
sleep/wake).

The window lives on its own thread because a Windows message loop blocks.
When a message arrives, the handler asks the asyncio loop to do the actual
work (run_coroutine_threadsafe) and waits for it with a timeout.
"""

import asyncio
import ctypes
import logging
import threading
from ctypes import wintypes
from typing import Awaitable, Callable

log = logging.getLogger(__name__)

WM_QUERYENDSESSION = 0x0011
WM_ENDSESSION = 0x0016
WM_POWERBROADCAST = 0x0218
WM_DESTROY = 0x0002
WM_CLOSE = 0x0010
PBT_APMSUSPEND = 0x0004
PBT_APMRESUMEAUTOMATIC = 0x0012
CTRL_LOGOFF_EVENT = 5
CTRL_SHUTDOWN_EVENT = 6

# 0x300-0x3FF is the "shut me down first" range for applications. The
# highest value means Windows asks us before ordinary apps, Electron included,
# so the strip is turned off before Electron closes our stdin.
SHUTDOWN_LEVEL = 0x3FF

DELAY_REASON = "Вимикаю LED-стрічку…"

_user32 = ctypes.WinDLL("user32", use_last_error=True)
_user32.ShutdownBlockReasonCreate.argtypes = [wintypes.HWND, wintypes.LPCWSTR]
_user32.ShutdownBlockReasonCreate.restype = wintypes.BOOL
_user32.ShutdownBlockReasonDestroy.argtypes = [wintypes.HWND]
_user32.ShutdownBlockReasonDestroy.restype = wintypes.BOOL
_kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
_kernel32.SetProcessShutdownParameters.argtypes = [wintypes.DWORD, wintypes.DWORD]
_kernel32.SetProcessShutdownParameters.restype = wintypes.BOOL


class PowerEvents:
    def __init__(
        self,
        loop: asyncio.AbstractEventLoop,
        on_shutdown: Callable[[], Awaitable[None]],
        on_suspend: Callable[[], Awaitable[None]],
        on_resume: Callable[[], None],
        *,
        shutdown_timeout: float = 4.0,
        suspend_timeout: float = 2.0,
    ):
        self.loop = loop
        self.on_shutdown = on_shutdown
        self.on_suspend = on_suspend
        self.on_resume = on_resume
        self.shutdown_timeout = shutdown_timeout
        self.suspend_timeout = suspend_timeout
        self.hwnd = None
        self._ready = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if not _kernel32.SetProcessShutdownParameters(SHUTDOWN_LEVEL, 0):
            log.warning("SetProcessShutdownParameters не спрацював: %s", ctypes.get_last_error())
        self._thread = threading.Thread(target=self._run, name="power-events", daemon=True)
        self._thread.start()
        self._ready.wait(timeout=5)
        # When Electron starts us, we are a console program (with a hidden
        # console). At shutdown Windows sends console programs a separate
        # CTRL_SHUTDOWN_EVENT and, with the default handler, terminates them
        # at once. Hardware testing showed that kill ~15 ms after
        # WM_QUERYENDSESSION. The window normally switches the strip off
        # first, but we must not rely on that order: handle the console
        # signal as well and make sure the strip is off before returning.
        import win32api

        win32api.SetConsoleCtrlHandler(self._console_handler, True)

    def _console_handler(self, ctrl_type: int) -> bool:
        if ctrl_type not in (CTRL_LOGOFF_EVENT, CTRL_SHUTDOWN_EVENT):
            return False  # Ctrl+C etc.: default handling
        log.info("Отримано консольний сигнал завершення роботи (%s)", ctrl_type)
        # Sending "off" a second time is harmless and takes milliseconds when
        # the strip is connected. Windows terminates us after we return.
        self._run_on_loop(self.on_shutdown, self.shutdown_timeout)
        return True

    def stop(self) -> None:
        import win32api

        try:
            win32api.SetConsoleCtrlHandler(self._console_handler, False)
        except Exception:  # noqa: BLE001 - not registered (start failed)
            pass
        if self.hwnd:
            import win32gui

            win32gui.PostMessage(self.hwnd, WM_CLOSE, 0, 0)
        if self._thread is not None:
            self._thread.join(timeout=2)

    def _run(self) -> None:
        import win32api
        import win32gui

        wc = win32gui.WNDCLASS()
        wc.lpfnWndProc = self._wnd_proc
        wc.lpszClassName = "LedStripServicePowerEvents"
        wc.hInstance = win32api.GetModuleHandle(None)
        atom = win32gui.RegisterClass(wc)
        # A regular top-level window that is simply never shown. It must NOT
        # be a message-only window (parent HWND_MESSAGE): those do not receive
        # broadcast messages such as WM_QUERYENDSESSION.
        self.hwnd = win32gui.CreateWindow(atom, "LED strip service", 0, 0, 0, 0, 0, 0, 0, wc.hInstance, None)
        log.info("Приховане вікно для подій живлення створено")
        self._ready.set()
        win32gui.PumpMessages()
        win32gui.UnregisterClass(atom, wc.hInstance)

    def _wnd_proc(self, hwnd, msg, wparam, lparam):
        import win32gui

        if msg == WM_QUERYENDSESSION:
            log.info("Отримано сигнал завершення роботи Windows")
            # Shown on the "these apps are preventing shutdown" screen if the
            # power-off takes noticeable time.
            _user32.ShutdownBlockReasonCreate(hwnd, DELAY_REASON)
            try:
                self._run_on_loop(self.on_shutdown, self.shutdown_timeout)
            finally:
                _user32.ShutdownBlockReasonDestroy(hwnd)
            # TRUE = "go ahead". We only ever delay shutdown, never cancel it.
            return True

        if msg == WM_ENDSESSION:
            return 0

        if msg == WM_POWERBROADCAST:
            if wparam == PBT_APMSUSPEND:
                log.info("ПК переходить у сон")
                self._run_on_loop(self.on_suspend, self.suspend_timeout)
            elif wparam == PBT_APMRESUMEAUTOMATIC:
                # Windows always sends RESUMEAUTOMATIC on wake (and
                # RESUMESUSPEND only if a user is present), so reacting to this
                # one avoids handling the same wake twice.
                log.info("ПК прокинувся")
                self.loop.call_soon_threadsafe(self.on_resume)
            return True

        if msg == WM_DESTROY:
            win32gui.PostQuitMessage(0)
            return 0

        return win32gui.DefWindowProc(hwnd, msg, wparam, lparam)

    def _run_on_loop(self, coro_fn: Callable[[], Awaitable[None]], timeout: float) -> None:
        future = asyncio.run_coroutine_threadsafe(coro_fn(), self.loop)
        try:
            future.result(timeout=timeout)
        except Exception as e:  # noqa: BLE001 - must never break the window thread
            log.warning("Не встигла вимкнути стрічку за %.0f с: %s", timeout, e or type(e).__name__)
            future.cancel()
