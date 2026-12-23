"""Persistent connection to one BLEDOM strip and the command queue.

Two background tasks do all the work:

* the *connection task* keeps (re)connecting with an increasing delay and
  then waits until the connection is lost;
* the *writer task* sends pending values to the strip, at most one write per
  `write_interval`. During a color stream (see stream.py) it also sends the
  latest streamed color, at its own faster rate.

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

# Streamed colors per second. The strip follows 60 (scripts/measure_stream.py),
# but the screen is captured at most 30 times a second, so more has no use.
STREAM_RATE = 30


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
        stream_interval: float = 1 / STREAM_RATE,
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
        self._stream_interval = stream_interval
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

        # Color stream: temporary colors that never reach the memory or the state.
        self.streaming = False
        self.stream_sent = 0
        self._stream_color: tuple[int, int, int] | None = None  # the latest one
        self._stream_waiting = False  # _stream_color still has to be written
        self._stream_started = 0.0  # when the last streamed color was written

        self._client = None
        self._writing = False
        self._last_kind: str | None = None
        self._power_in_write: bool | None = None  # the power value being written now
        self._blink: object | None = None  # identifies the running identify()
        self._power_before_blink: bool | None = None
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

    @property
    def power_ahead(self) -> bool | None:
        """The power the strip will have once everything queued is written."""
        if "power" in self._pending:
            return self._pending["power"].value
        return self.power if self._power_in_write is None else self._power_in_write

    @property
    def settled_power(self) -> bool | None:
        """The same, but looking past the on/off of a strip that is blinking."""
        return self._power_before_blink if self.blinking else self.power_ahead

    @property
    def blinking(self) -> bool:
        return self._blink is not None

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

    async def set_power(self, on: bool, timeout: float | None = None, *, withdraw_if_cancelled: bool = False) -> None:
        """Cancelling the caller normally leaves the command queued: "off" for
        sleep must still arrive when the wait for it is cut short."""
        await self._submit("power", bool(on), timeout, withdraw_if_cancelled)

    async def set_color(self, r: int, g: int, b: int, timeout: float | None = None) -> None:
        bledom.color(r, g, b)  # validate now, so a bad value fails before being queued
        if self.streaming:
            # The stream owns the strip for now: remember the color, so it is
            # what the strip returns to when the stream ends.
            self._check_usable()
            self.store.update(color=(r, g, b))
            # An older color still in the queue would overwrite this one.
            older = self._pending.pop("color", None)
            if older is not None:
                self._complete(older)
            log.info("Колір %s запам'ятовано до кінця трансляції", (r, g, b))
            self.on_change()
            return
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
        before = self.settled_power
        was_off = before is False
        blink = self._blink = object()
        self._power_before_blink = before
        try:
            for on in (was_off, not was_off) * 3:
                await self.set_power(on)
                await asyncio.sleep(self._blink_interval)
                if self._blink is not blink:
                    return  # a stream started or ended and set the power itself
        finally:
            if self._blink is blink:
                self._blink = None

    # ---------------------------------------------------------- color stream

    def begin_stream(self) -> None:
        self._blink = None
        self.streaming = True
        self.stream_sent = 0
        self._stream_color = None
        self._stream_waiting = False

    def stream_color(self, color: tuple[int, int, int]) -> None:
        """Show a streamed color as soon as possible; a newer one replaces it.

        Returns at once and reports nothing back: by the time an answer came,
        the color would be outdated.
        """
        self._stream_color = color
        self._stream_waiting = True
        # The remembered color that a power-on queued (nobody waits for it)
        # would only flash before this one.
        queued = self._pending.get("color")
        if queued is not None and not queued.futures:
            del self._pending["color"]
        self._wake_writer.set()

    def end_stream(self, restore_color: bool) -> None:
        self._blink = None
        self.streaming = False
        self._stream_color = None
        self._stream_waiting = False
        if restore_color and self.color is not None and "color" not in self._pending:
            self._pending["color"] = _Pending(self.color)
            self._wake_writer.set()

    @property
    def idle(self) -> bool:
        """True when no command is queued or being written."""
        return not self._pending and not self._writing

    # ------------------------------------------------------------- the queue

    def _check_usable(self) -> None:
        if self.address is None:
            raise NoDeviceError("адресу стрічки не задано")
        if self.released:
            raise NotConnectedError("стрічку відключено вручну")

    async def _submit(
        self, kind: str, value: Any, timeout: float | None, withdraw_if_cancelled: bool = False
    ) -> None:
        self._check_usable()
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
            self._withdraw(kind, fut)
            raise NotConnectedError("стрічка не підключена") from None
        except asyncio.CancelledError:
            if withdraw_if_cancelled:
                self._withdraw(kind, fut)
            raise

    def _withdraw(self, kind: str, fut: asyncio.Future) -> None:
        pending = self._pending.get(kind)
        if pending and fut in pending.futures:
            pending.futures.remove(fut)
            if not pending.futures:
                del self._pending[kind]

    def _fail_pending(self, exc: Exception | None) -> None:
        if exc is None:
            return
        for pending in self._pending.values():
            for fut in pending.futures:
                if not fut.done():
                    fut.set_exception(exc)
        self._pending.clear()

    # ---------------------------------------------------------- writer task

    def _next_kind(self) -> str | None:
        """What to write next: a queued kind, "stream", or None."""
        if "power" in self._pending:
            return "power"
        # A strip that is off gets no streamed colors.
        stream = self.streaming and self._stream_waiting and self.power is True
        queued = next((k for k in PRIORITY if k in self._pending), None)
        # Take turns, or dragging the brightness slider would freeze the stream.
        if stream and (queued is None or self._last_kind != "stream"):
            return "stream"
        return queued

    async def _writer_loop(self) -> None:
        while True:
            if self._next_kind() is None:
                self._wake_writer.clear()
                await self._wake_writer.wait()
                continue
            await self._connected.wait()
            kind = self._next_kind()
            if kind is None:
                continue  # requests timed out and were withdrawn while we waited

            self._last_kind = kind
            self._writing = True
            try:
                if kind == "stream":
                    await self._write_stream()
                else:
                    await self._write_pending(kind)
            finally:
                self._writing = False
            if not self._connected.is_set():
                continue  # the write failed; wait for the new connection
            if kind == "stream":
                await self._stream_pause()
            else:
                await asyncio.sleep(self._write_interval)

    async def _write_pending(self, kind: str) -> None:
        pending = self._pending.pop(kind)
        if kind == "power":
            self._power_in_write = pending.value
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
            self._connection_failed()
            return
        finally:
            self._power_in_write = None
        self._complete(pending)

    @staticmethod
    def _complete(pending: _Pending) -> None:
        for fut in pending.futures:
            if not fut.done():
                fut.set_result(None)

    async def _write_stream(self) -> None:
        self._stream_started = time.perf_counter()
        self._stream_waiting = False  # before the write: a newer color may arrive during it
        try:
            await self._client.write_gatt_char(
                bledom.CHARACTERISTIC_UUID, bledom.color(*self._stream_color), response=False
            )
        except Exception as e:  # noqa: BLE001 - as above
            log.warning("Не вдалося надіслати колір трансляції: %s", e)
            self._stream_waiting = True
            self._connection_failed()
            return
        self.stream_sent += 1

    async def _stream_pause(self) -> None:
        # Not asyncio.sleep: on Windows it is only accurate to about 16 ms, and
        # 33 ms would become 46 (22 colors per second). time.sleep uses a
        # high-resolution timer; in a thread it does not block the loop.
        remaining = self._stream_started + self._stream_interval - time.perf_counter()
        if remaining > 0:
            await asyncio.to_thread(time.sleep, remaining)

    def _connection_failed(self) -> None:
        self._connected.clear()
        self._lost.set()

    async def _write(self, kind: str, value: Any) -> None:
        if kind == "power":
            data = bledom.power(value)
        elif kind == "color":
            data = bledom.color(*value)
        else:
            data = bledom.brightness(value)

        # Write *without response*: the BLEDOM controller does not acknowledge
        # writes, and waiting for an ack it never sends only adds latency.
        remembered = self.color
        await self._client.write_gatt_char(bledom.CHARACTERISTIC_UUID, data, response=False)
        log.info("Надіслано %s=%s", kind, value)

        if kind == "power":
            self.power = value
            if value:
                self._queue_remembered()
        elif kind == "color":
            # Unless a stream started and a newer color was picked during the write.
            if self.color == remembered:
                self.store.update(color=value)
        else:
            self.store.update(brightness=value)
        self.on_change()

    def _queue_remembered(self) -> None:
        """After power-on, re-apply the remembered color and brightness.

        Only if the caller has not already queued a newer value of that kind.
        During a stream its latest color takes the place of the remembered one.
        """
        if self.streaming and self._stream_color is not None:
            self._stream_waiting = True
        elif self.color is not None and "color" not in self._pending:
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
            if self._stream_color is not None:
                self._stream_waiting = True  # the strip may have missed or lost it
                self._wake_writer.set()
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
