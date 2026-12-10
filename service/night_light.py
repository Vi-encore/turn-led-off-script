"""Windows Night Light state: parsing and watching for changes.

Windows keeps the Night Light state in an undocumented binary blob in the
registry. All knowledge about that blob lives in parse_night_light(), so if
a Windows update changes the format, that is the one function to fix.
"""

import logging
import threading
import winreg
from typing import Callable

log = logging.getLogger(__name__)

REG_PATH = (
    r"Software\Microsoft\Windows\CurrentVersion\CloudStore\Store\DefaultAccount\Current"
    r"\default$windows.data.bluelightreduction.bluelightreductionstate"
    r"\windows.data.bluelightreduction.bluelightreductionstate"
)

# winnt.h value; pywin32's win32con does not export this one.
REG_NOTIFY_CHANGE_LAST_SET = 0x00000004

_read_failed = False  # so an unreadable key produces one warning, not one every 30 s


def parse_night_light(data: bytes | None) -> bool:
    # Found experimentally (see the legacy red_light_check/ in git history): when Night Light is
    # active, byte 23 of the blob becomes 0x10 or 0x13.
    return bool(data) and len(data) > 23 and data[23] in (0x10, 0x13)


def read_night_light() -> bool:
    """Read the current state; an unreadable key counts as "off" (spec)."""
    global _read_failed
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, REG_PATH) as key:
            data, _ = winreg.QueryValueEx(key, "Data")
    except OSError as e:
        if not _read_failed:
            log.warning("Не вдалося прочитати стан нічника, вважаю його вимкненим: %s", e)
        _read_failed = True
        return False
    _read_failed = False
    return parse_night_light(data)


class NightLightWatcher:
    """Calls on_change(active) from a background thread when the state changes.

    Instead of re-reading the registry every 4 seconds like the legacy
    main.py, it asks Windows to signal an event when the key changes
    (RegNotifyChangeKeyValue) and sleeps until then. A 30-second timeout
    re-reads anyway, as a safety net in case a notification is missed. If
    subscribing fails for any reason, it falls back to plain polling.
    """

    def __init__(
        self,
        on_change: Callable[[bool], None],
        read: Callable[[], bool] = read_night_light,
        *,
        use_notifications: bool = True,
        poll_interval: float = 4.0,
        safety_timeout: float = 30.0,
    ):
        self.on_change = on_change
        self.read = read
        self.use_notifications = use_notifications
        self.poll_interval = poll_interval
        self.safety_timeout = safety_timeout
        self.current = False
        self._stop = threading.Event()
        self._stop_handle = None
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self.current = self.read()
        self._thread = threading.Thread(target=self._run, name="night-light", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._stop_handle is not None:
            import win32event

            win32event.SetEvent(self._stop_handle)
        if self._thread is not None:
            self._thread.join(timeout=2)

    def refresh(self) -> bool:
        """Re-read right now (used after waking from sleep)."""
        self.current = self.read()
        return self.current

    def _check(self) -> None:
        active = self.read()
        if active != self.current:
            self.current = active
            self.on_change(active)

    def _run(self) -> None:
        if self.use_notifications:
            try:
                self._run_notifications()
                return
            except Exception as e:  # noqa: BLE001 - any failure here means "fall back"
                log.warning("Сповіщення реєстру недоступні, перехожу на опитування: %s", e)
        while not self._stop.wait(self.poll_interval):
            self._check()

    def _run_notifications(self) -> None:
        # Imported here so the module (and parse_night_light) can be imported
        # and tested without pywin32 being involved.
        import win32api
        import win32con
        import win32event

        key = win32api.RegOpenKeyEx(win32con.HKEY_CURRENT_USER, REG_PATH, 0, win32con.KEY_NOTIFY | win32con.KEY_READ)
        changed = win32event.CreateEvent(None, False, False, None)
        self._stop_handle = win32event.CreateEvent(None, False, False, None)
        timeout_ms = int(self.safety_timeout * 1000)
        try:
            while not self._stop.is_set():
                # The subscription is one-shot, so re-arm it on every loop.
                win32api.RegNotifyChangeKeyValue(key, False, REG_NOTIFY_CHANGE_LAST_SET, changed, True)
                result = win32event.WaitForMultipleObjects([changed, self._stop_handle], False, timeout_ms)
                if result == win32event.WAIT_OBJECT_0 + 1:
                    break
                self._check()
        finally:
            win32api.RegCloseKey(key)
