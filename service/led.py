"""Persistent connection to one BLEDOM strip and the command queue.

Two background tasks do all the work:

* the *connection task* keeps (re)connecting with an increasing delay and
  then waits until the connection is lost;
* the *writer task* sends pending values to the strip, at most one write per
  `write_interval`.

Callers never touch the Bluetooth client directly. They call set_power /
set_color / set_brightness, which put the value into `_pending` and wait
until the writer has actually written it.

Several LedConnections (one per strip) share one `connect_lock`: the PC has a
single Bluetooth adapter, and two scans or connects at the same time often
both fail on it. Writes to strips that are already connected do not wait.
"""

import asyncio
import time
import logging
from dataclasses import dataclass, field
from typing import Any, Callable

from .direct_client import DirectFirstClient

from . import bledom
from .state_store import StripMemory

log = logging.getLogger(__name__)

# Order matters: when several kinds are pending, power goes first. That way
# "power on" followed by the remembered color/brightness arrives in the right
# order, and "power off" during shutdown is never stuck behind a color change.
PRIORITY = ("power", "color", "brightness")


def describe_link(params: dict) -> str:
    return "інтервал {interval_ms:.2f} мс, затримка {latency}, тайм-аут {timeout_ms:.0f} мс".format(**params)


class NotConnectedError(Exception):
    pass


class NoDeviceError(Exception):
    pass


@dataclass
class _Pending:
    value: Any
    futures: list = field(default_factory=list)


class LedConnection:
    def __init__(
        self,
        address: str | None,
        store: StripMemory,
        on_change: Callable[[], None] = lambda: None,
        *,
        client_factory: Callable[..., Any] = DirectFirstClient,
        connect_timeout: float = 15.0,
        min_delay: float = 2.0,
        max_delay: float = 60.0,
        write_interval: float = 0.05,
        startup_retry_delay: float = 1.0,
        startup_window: float = 120.0,
        connect_lock: asyncio.Semaphore | None = None,
        blink_interval: float = 0.4,
        stable_after: float = 5.0,
    ):
        self.address = address
        self.store = store
        self.on_change = on_change
        self._client_factory = client_factory
        self._connect_timeout = connect_timeout
        self._min_delay = min_delay
        self._max_delay = max_delay
        self._write_interval = write_interval
        # Right after the PC starts, the Bluetooth adapter is busy reconnecting
        # keyboards, mice and headphones, and a scan or a connection fails a
        # few times before it works. Waiting 2, 4, 8 s between those attempts
        # only adds time, so until the first connection, and for at most
        # `startup_window` seconds, retry after a short fixed pause. After
        # that the growing delay applies, so a strip that is unplugged is not
        # scanned for non-stop.
        self._startup_retry_delay = startup_retry_delay
        self._startup_window = startup_window
        self._ever_connected = False
        self._connect_lock = connect_lock
        self._blink_interval = blink_interval
        # A connection that drops sooner than this counts as a failed attempt
        # for the backoff (see the connection loop).
        self._stable_after = stable_after
        # Released by the user ("connected" switch off): no connection, no
        # reconnecting, commands fail at once. The strip keeps its state, so a
        # phone can connect to it meanwhile.
        self.released = False

        # The controller never reports its state, so this is "what we last sent".
        self.power: bool | None = None
        self.connection = "disconnected" if address else "no_device"

        self._client = None
        self._pending: dict[str, _Pending] = {}
        self._connected = asyncio.Event()  # set while a client is usable
        self._lost = asyncio.Event()  # set to make the connection task drop the client
        self._retry_now = asyncio.Event()  # set to skip the current backoff delay
        self._wake_writer = asyncio.Event()
        self._tasks: list[asyncio.Task] = []
        self._attempt: asyncio.Task | None = None  # the connect() in progress, if any
        self._stopping = False

    # ------------------------------------------------------------------ state

    @property
    def color(self):
        return self.store.color

    @property
    def brightness(self):
        return self.store.brightness

    def snapshot(self) -> dict:
        return {
            "address": self.address,
            "connection": self.connection,
            "power": self.power,
            "color": list(self.color) if self.color else None,
            "brightness": self.brightness,
        }

    def _set_connection(self, value: str) -> None:
        if self.connection != value:
            self.connection = value
            log.info("Стан з'єднання %s: %s", self.address, value)
            self.on_change()

    # -------------------------------------------------------------- lifecycle

    def start(self) -> None:
        loop = asyncio.get_running_loop()
        self._tasks = [
            loop.create_task(self._connection_loop(), name="led-connection"),
            loop.create_task(self._writer_loop(), name="led-writer"),
        ]

    async def stop(self) -> None:
        """Disconnect without changing the strip state (spec: service termination)."""
        self._stopping = True
        for task in self._tasks:
            task.cancel()
        if self._attempt is not None:
            self._attempt.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        await self._drop_client()
        for pending in self._pending.values():
            for fut in pending.futures:
                if not fut.done():
                    fut.set_exception(NotConnectedError("сервіс зупиняється"))
        self._pending.clear()
        await self.store.flush()

    def set_released(self, released: bool) -> None:
        """Let go of the strip (True) or start connecting to it again (False)."""
        if released == self.released:
            return
        self.released = released
        if released:
            log.info("Стрічку %s відпущено вручну", self.address)
            self._fail_pending(NotConnectedError("стрічку відключено вручну"))
            self._lost.set()
        else:
            log.info("Стрічку %s знову підключаю", self.address)
        self._retry_now.set()
        self._set_connection(self._idle_state())

    def _idle_state(self) -> str:
        if self.address is None:
            return "no_device"
        return "released" if self.released else "disconnected"

    def has_pending(self, kind: str) -> bool:
        """True while a value of this kind ("power", "color", "brightness") waits to be written."""
        return kind in self._pending

    def retry_now(self) -> None:
        """Skip the current backoff delay, but keep a working connection."""
        self._retry_now.set()

    def wake(self) -> None:
        """The PC woke up: start a fresh connection at once.

        Drops an established connection (almost certainly stale after sleep)
        and also cancels an attempt in progress: that attempt started before
        the PC went to sleep, and a link it completes after waking can look
        connected while writes reach the strip late or never.
        """
        if self._attempt is not None and not self._attempt.done():
            log.info("Скасовую поточне підключення до %s і починаю нове", self.address)
            self._attempt.cancel()
        # Also covers an attempt that has just finished but whose result the
        # connection task has not picked up yet: it sees _lost and starts over.
        self._lost.set()
        self._retry_now.set()

    # --------------------------------------------------------------- commands

    async def set_power(self, on: bool, timeout: float | None = None) -> None:
        await self._submit("power", bool(on), timeout)

    async def set_color(self, r: int, g: int, b: int, timeout: float | None = None) -> None:
        bledom.color(r, g, b)  # validate now, so a bad value fails before being queued
        await self._submit("color", (r, g, b), timeout)

    async def set_brightness(self, level: int, timeout: float | None = None) -> None:
        bledom.brightness(level)
        await self._submit("brightness", level, timeout)

    async def identify(self) -> None:
        """Blink three times so the user can see which strip this is.

        Ends in the power state the strip had: a strip that was off goes
        on/off three times, anything else (on, or unknown) goes off/on.
        """
        if self.connection != "connected":
            raise NotConnectedError("стрічка не підключена")
        was_off = self.power is False
        for _ in range(3):
            await self.set_power(was_off)
            await asyncio.sleep(self._blink_interval)
            await self.set_power(not was_off)
            await asyncio.sleep(self._blink_interval)

    async def _submit(self, kind: str, value: Any, timeout: float | None) -> None:
        if self.address is None:
            raise NoDeviceError("адресу стрічки не задано")
        if self.released:
            raise NotConnectedError("стрічку відключено вручну")

        fut = asyncio.get_running_loop().create_future()
        # We wait on a shield of fut, so if our waiter is cancelled (service
        # stopping) nobody reads fut's exception and asyncio logs a scary
        # "Future exception was never retrieved". Read it here, always.
        fut.add_done_callback(lambda f: f.cancelled() or f.exception())
        pending = self._pending.get(kind)
        if pending is None:
            self._pending[kind] = _Pending(value, [fut])
        else:
            # "Latest value per kind": a newer value replaces the older one.
            # The older request's future stays attached and resolves when the
            # newer value is written: its intent was superseded, not lost.
            pending.value = value
            pending.futures.append(fut)
        self._wake_writer.set()

        try:
            await asyncio.wait_for(asyncio.shield(fut), timeout or self._connect_timeout)
        except asyncio.TimeoutError:
            # Withdraw the request: a "power on" that silently fires two
            # minutes later, when the strip finally connects, would be a
            # surprise, not a feature.
            pending = self._pending.get(kind)
            if pending and fut in pending.futures:
                pending.futures.remove(fut)
                if not pending.futures:
                    del self._pending[kind]
            raise NotConnectedError("стрічка не підключена") from None

    def _fail_pending(self, exc: Exception | None) -> None:
        if exc is None:
            return
        for pending in self._pending.values():
            for fut in pending.futures:
                if not fut.done():
                    fut.set_exception(exc)
        self._pending.clear()

    # ---------------------------------------------------------- writer task

    async def _writer_loop(self) -> None:
        while True:
            if not self._pending:
                self._wake_writer.clear()
                await self._wake_writer.wait()
                continue
            await self._connected.wait()
            if not self._pending:
                continue  # requests timed out and were withdrawn while we waited

            kind = next(k for k in PRIORITY if k in self._pending)
            pending = self._pending.pop(kind)
            try:
                await self._write(kind, pending.value)
            except Exception as e:  # noqa: BLE001 - any write failure means "connection is bad"
                log.warning("Не вдалося надіслати %s: %s", kind, e)
                # Put the value back unless a newer one arrived meanwhile,
                # then let the connection task reconnect.
                if kind in self._pending:
                    self._pending[kind].futures.extend(pending.futures)
                else:
                    self._pending[kind] = pending
                self._connected.clear()
                self._lost.set()
                continue

            for fut in pending.futures:
                if not fut.done():
                    fut.set_result(None)
            await asyncio.sleep(self._write_interval)

    async def _write(self, kind: str, value: Any) -> None:
        if kind == "power":
            data = bledom.power(value)
        elif kind == "color":
            data = bledom.color(*value)
        else:
            data = bledom.brightness(value)

        # Write *without response*: the BLEDOM controller does not acknowledge
        # writes, and waiting for an ack it never sends only adds latency.
        await self._client.write_gatt_char(bledom.CHARACTERISTIC_UUID, data, response=False)
        log.info("Надіслано %s=%s", kind, value)

        if kind == "power":
            self.power = value
            if value:
                self._queue_remembered()
        elif kind == "color":
            self.store.update(color=value)
        else:
            self.store.update(brightness=value)
        self.on_change()

    def _queue_remembered(self) -> None:
        """After power-on, re-apply the remembered color and brightness.

        Only if the caller has not already queued a newer value of that kind.
        """
        if self.color is not None and "color" not in self._pending:
            self._pending["color"] = _Pending(self.color)
        if self.brightness is not None and "brightness" not in self._pending:
            self._pending["brightness"] = _Pending(self.brightness)

    # ------------------------------------------------------ connection task

    async def _connection_loop(self) -> None:
        delay = self._min_delay
        loop_started = time.monotonic()
        while True:
            if self.address is None or self.released:
                self._retry_now.clear()
                await self._retry_now.wait()
                continue

            self._lost.clear()
            self._set_connection("connecting")
            address = self.address
            client = self._client_factory(
                address,
                disconnected_callback=self._on_disconnected,
                timeout=self._connect_timeout,
            )
            attempt_started = time.monotonic()
            # A task of its own, so wake() can cancel just this attempt
            # without cancelling the connection task.
            self._attempt = asyncio.ensure_future(self._connect(client))
            try:
                await self._attempt
            except asyncio.CancelledError:
                if asyncio.current_task().cancelling():
                    raise  # stop(): the connection task itself is being cancelled
                # wake() cancelled the attempt: throw the client away, retry now.
                self._client = client
                await self._drop_client()
                self._retry_now.clear()
                self._set_connection(self._idle_state())
                continue
            except Exception as e:  # noqa: BLE001 - bleak raises many kinds of errors here
                elapsed = time.monotonic() - attempt_started
                starting = not self._ever_connected and time.monotonic() - loop_started < self._startup_window
                wait = self._startup_retry_delay if starting else delay
                log.warning(
                    "Не вдалося підключитися до %s за %.1f с: %s. Повтор через %.0f с",
                    address,
                    elapsed,
                    e or type(e).__name__,
                    wait,
                )
                self._set_connection(self._idle_state())
                await self._sleep_or_retry(wait)
                if not starting:
                    delay = min(delay * 2, self._max_delay)
                continue

            if self._lost.is_set() or self.released:
                # Released, or a reconnect was requested, while we were
                # connecting; throw this client away and start over.
                self._client = client
                await self._drop_client()
                continue

            self._client = client
            if not self._ever_connected:
                log.info("Перше підключення: %.1f с від старту сервісу", time.monotonic() - loop_started)
            self._ever_connected = True
            log.info("Підключено за %.1f с", time.monotonic() - attempt_started)
            self._tune_link(client)
            self._connected.set()
            self._set_connection("connected")
            connected_at = time.monotonic()

            await self._lost.wait()
            await self._drop_client()
            self._set_connection(self._idle_state())

            lasted = time.monotonic() - connected_at
            if lasted >= self._stable_after:
                delay = self._min_delay
            elif not self._retry_now.is_set():
                # Not requested (wake, release): the link dropped on its own
                # almost at once, e.g. the first write failed on a link Windows
                # reused. Reconnecting at once would loop many times a second,
                # so this counts as a failed attempt for the backoff.
                log.warning("З'єднання з %s протрималося лише %.1f с. Повтор через %.0f с", address, lasted, delay)
                await self._sleep_or_retry(delay)
                delay = min(delay * 2, self._max_delay)

    def _tune_link(self, client) -> None:
        """Ask for a fast link and log its parameters (see direct_client.py).

        Only clients that know about link parameters have these methods; the
        test fakes and any other client are simply skipped. Nothing here may
        break a connection that is already working.
        """
        read = getattr(client, "link_parameters", None)
        if read is None:
            return
        try:
            fast = client.request_fast_link()
            if fast is None:
                log.warning("Швидкий режим з'єднання для %s недоступний", self.address)
            elif not fast:
                log.warning("Windows не дала швидкий режим з'єднання для %s", self.address)
            params = read()
            if params is None:
                log.warning("Параметри з'єднання %s недоступні", self.address)
                return
            log.info("Параметри з'єднання %s: %s", self.address, describe_link(params))
            address = self.address
            client.watch_link(
                lambda p: log.info("Windows змінила параметри з'єднання %s: %s", address, describe_link(p))
            )
        except Exception as e:  # noqa: BLE001 - diagnostics only
            log.warning("Не вдалося налаштувати з'єднання %s: %s", self.address, e or type(e).__name__)

    async def _connect(self, client) -> None:
        if self._connect_lock is None:
            await client.connect()
        else:
            async with self._connect_lock:
                await client.connect()

    def _on_disconnected(self, client) -> None:
        # bleak calls this on the event loop when the strip goes away.
        if client is self._client and not self._stopping:
            log.warning("Стрічка відключилася")
            self._lost.set()

    async def _drop_client(self) -> None:
        self._connected.clear()
        client, self._client = self._client, None
        if client is not None:
            try:
                await client.disconnect()
            except Exception as e:  # noqa: BLE001 - we are throwing it away anyway
                log.debug("Помилка під час відключення: %s", e)

    async def _sleep_or_retry(self, delay: float) -> None:
        # Clear *after* waiting: a retry requested while connect() was still
        # running must not be lost.
        try:
            await asyncio.wait_for(self._retry_now.wait(), delay)
        except asyncio.TimeoutError:
            pass
        self._retry_now.clear()


async def blink_unconfigured(
    address: str,
    *,
    client_factory: Callable[..., Any] = DirectFirstClient,
    connect_lock: asyncio.Semaphore | None = None,
    timeout: float = 15.0,
    interval: float = 0.4,
) -> None:
    """Blink a strip that is not configured yet (the "add strip" dialog).

    Connects only for the blink and disconnects afterwards, so a strip that
    turns out to be a neighbor's is left alone. Its power state is unknown,
    so it ends on. Takes a turn of the shared connect lock, like every
    connection attempt, so it never collides with a strip reconnecting.
    """
    client = client_factory(address, timeout=timeout)
    try:
        try:
            if connect_lock is None:
                await asyncio.wait_for(client.connect(), timeout)
            else:
                async with connect_lock:
                    await asyncio.wait_for(client.connect(), timeout)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 - timeout or any bleak error means "could not reach it"
            log.warning("Не вдалося підключитися до %s, щоб блимнути: %s", address, e or type(e).__name__)
            raise NotConnectedError("стрічка не відповідає") from None
        log.info("Блимаю стрічкою %s", address)
        for on in (False, True) * 3:
            await client.write_gatt_char(bledom.CHARACTERISTIC_UUID, bledom.power(on), response=False)
            await asyncio.sleep(interval)
    finally:
        try:
            await client.disconnect()
        except Exception as e:  # noqa: BLE001 - we are letting go anyway
            log.debug("Помилка під час відключення: %s", e)
