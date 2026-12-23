"""The Service: wires the components together and speaks the protocol.

It owns the strips (see strips.py), the Night Light watcher and the
power-events window, turns incoming request lines into method calls and
pushes `state` events to the client whenever something changes.

Everything here runs on the asyncio loop. Background threads (stdin reader,
Night Light watcher, power-events window) hand their work over with
loop.call_soon_threadsafe / run_coroutine_threadsafe, so the Service itself
never has to think about locks.
"""

import asyncio
import logging
import time
from typing import Any, Awaitable, Callable

from bleak.exc import BleakBluetoothNotAvailableError

from . import bledom, discovery, protocol
from .led import LedConnection, NoDeviceError, NotConnectedError, blink_unconfigured
from .protocol import ErrorCode, ProtocolError
from .stream import ColorStream, wait_written
from .strips import MAC_RE, GroupConfig, StripConfig, Strips, parse_config

log = logging.getLogger(__name__)

SYSTEM_POWER_OFF_TIMEOUT = 4.0
# Bluetooth is often slow right after Windows boots or wakes from sleep (20+ s
# seen on the real PC); the usual 15 s would withdraw the request before the
# strip is even reachable.
SLOW_BLUETOOTH_TIMEOUT = 120.0
# After waking, the first "power on" can be lost on a link that is still
# settling (the controller never acknowledges writes, so nobody would know).
# It is sent once more after this delay.
WAKE_REPEAT_DELAY = 5.0
# How long to wait for strips to get their own color back after a stream, when
# the connection is about to be closed.
STREAM_RESTORE_TIMEOUT = 1.0


class Service:
    def __init__(
        self,
        writer: protocol.LineWriter,
        strips: Strips,
        *,
        night_light=None,
        scan: Callable = discovery.scan,
        blink: Callable[[str], Awaitable[None]] = blink_unconfigured,
        implicit_config: tuple[list[StripConfig], list[GroupConfig]] | None = None,
        configure_grace: float = 2.0,
        wake_repeat_delay: float = WAKE_REPEAT_DELAY,
    ):
        self.writer = writer
        self.strips = strips
        self.night_light = night_light
        self.scan = scan
        self.blink = blink
        # Used only if no client sends `configure` (the service was started
        # from a terminal): the strip from --address / .env.
        self.implicit_config = implicit_config or ([], [])
        self.configure_grace = configure_grace
        self.wake_repeat_delay = wake_repeat_delay
        self.configured = False
        self.night_active: bool | None = None
        self.stream: ColorStream | None = None
        self._configuring = asyncio.Lock()

        strips.on_change = self.emit_state
        self._stopped = asyncio.Event()
        self._tasks: set[asyncio.Task] = set()
        self._system_power_off: asyncio.Task | None = None
        self._commands = {
            "get_state": self.cmd_get_state,
            "configure": self.cmd_configure,
            "power": self.cmd_power,
            "set_color": self.cmd_set_color,
            "set_brightness": self.cmd_set_brightness,
            "stream_start": self.cmd_stream_start,
            "stream_color": self.cmd_stream_color,
            "stream_stop": self.cmd_stream_stop,
            "identify": self.cmd_identify,
            "scan": self.cmd_scan,
            "shutdown": self.cmd_shutdown,
        }

    # ------------------------------------------------------------- lifecycle

    def start(self) -> None:
        if self.night_light is not None:
            self.night_light.start()
            self.night_active = self.night_light.current
        self.writer.write(protocol.event("ready", {"protocol": protocol.PROTOCOL_VERSION}))
        self.emit_state()
        self._spawn(self._configure_fallback())

    async def _configure_fallback(self) -> None:
        # The app sends `configure` right after `ready`. Waiting for it before
        # connecting anything means a strip the user released or unchecked
        # for Night Light is never touched at startup.
        await asyncio.sleep(self.configure_grace)
        if self.configured:
            return
        strips, groups = self.implicit_config
        if strips:
            log.info("Клієнт не надіслав налаштування, працюю зі стрічкою %s", strips[0].address)
        await self._apply_config(strips, groups)

    async def _apply_config(self, strips: list[StripConfig], groups: list[GroupConfig]) -> None:
        # One at a time: giving strips back takes a moment, and a later
        # configuration must not be overwritten by an earlier one.
        async with self._configuring:
            first = not self.configured
            self.configured = True
            await self._release_from_stream(strips, groups)
            await self.strips.configure(strips, groups)
            self._extend_stream()
            if first:
                self._startup_actions()

    def _startup_actions(self) -> None:
        # Startup only ever turns strips ON (spec: "startup behavior"). They
        # were turned off when the PC shut down, so an evening start would
        # otherwise stay dark; never turning one off keeps a strip switched on
        # with the remote untouched.
        if self.night_active:
            for led in self.strips.with_flag("night_light"):
                self._spawn(self._set_power_logged(led, True, "старт", SLOW_BLUETOOTH_TIMEOUT))

    async def wait_stopped(self) -> None:
        await self._stopped.wait()

    def request_stop(self) -> None:
        self._stopped.set()

    async def close(self) -> None:
        # If Windows is shutting down and Electron already closed our stdin,
        # finish turning the strips off before letting go of the connections.
        if self._system_power_off is not None and not self._system_power_off.done():
            await asyncio.wait([self._system_power_off], timeout=SYSTEM_POWER_OFF_TIMEOUT)
        if self.stream is not None:
            leds = self._end_stream("сервіс зупиняється")
            await wait_written(leds, STREAM_RESTORE_TIMEOUT)
        for task in list(self._tasks):
            task.cancel()
        if self.night_light is not None:
            self.night_light.stop()
        await self.strips.stop()
        await self.strips.store.flush()

    # ------------------------------------------------------------ messaging

    def state(self) -> dict:
        return {
            **self.strips.summary(),
            "night_light": {"active": bool(self.night_active)},
            "stream": self.stream.target if self.stream else None,
        }

    def emit_state(self) -> None:
        self.writer.write(protocol.event("state", self.state()))

    def handle_line(self, line: str) -> asyncio.Task:
        """Handle one request line in its own task.

        Separate tasks so a slow request (a 15-second wait for the strip, a
        30-second scan) never blocks the requests that come after it.
        """
        return self._spawn(self._handle(line))

    async def _handle(self, line: str) -> None:
        request_id = None
        try:
            request = protocol.parse_request(line)
            request_id = request.id
            handler = self._commands.get(request.cmd)
            if handler is None:
                raise ProtocolError(ErrorCode.UNKNOWN_COMMAND, f"невідома команда '{request.cmd}'", request_id)
            result = await handler(request.params)
            self.writer.write(protocol.ok(request_id, result))
        except ProtocolError as e:
            rid = e.request_id if e.request_id is not None else request_id
            self.writer.write(protocol.error(rid, e.code, e.message))
        except bledom.CommandError as e:
            self.writer.write(protocol.error(request_id, ErrorCode.INVALID_PARAMS, str(e)))
        except NotConnectedError as e:
            self.writer.write(protocol.error(request_id, ErrorCode.NOT_CONNECTED, str(e)))
        except NoDeviceError as e:
            self.writer.write(protocol.error(request_id, ErrorCode.NO_DEVICE, str(e)))
        except BleakBluetoothNotAvailableError as e:
            self.writer.write(protocol.error(request_id, ErrorCode.BLUETOOTH_UNAVAILABLE, str(e)))
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 - every request gets exactly one response
            log.exception("Помилка під час обробки запиту")
            self.writer.write(protocol.error(request_id, ErrorCode.INTERNAL, str(e)))

    # -------------------------------------------------------------- commands

    async def cmd_get_state(self, params: dict) -> dict:
        return self.state()

    async def cmd_configure(self, params: dict) -> dict:
        strips, groups = parse_config(params)
        await self._apply_config(strips, groups)
        return self.state()

    async def cmd_power(self, params: dict) -> dict:
        on = params.get("on")
        if not isinstance(on, bool):
            raise ProtocolError(ErrorCode.INVALID_PARAMS, "'on' must be true or false")
        leds = self.strips.resolve(params.get("target"), allow_all=True)
        if self.stream is not None:
            for led in leds:
                self.stream.set_power_after(led, on)
        return await self._each(leds, lambda led: led.set_power(on))

    async def cmd_set_color(self, params: dict) -> dict:
        leds = self.strips.resolve(params.get("target"))
        r, g, b = params.get("r"), params.get("g"), params.get("b")
        bledom.color(r, g, b)  # validate once, before anything is queued
        return await self._each(leds, lambda led: led.set_color(r, g, b))

    async def cmd_set_brightness(self, params: dict) -> dict:
        leds = self.strips.resolve(params.get("target"))
        level = params.get("level")
        bledom.brightness(level)
        return await self._each(leds, lambda led: led.set_brightness(level))

    async def cmd_stream_start(self, params: dict) -> dict:
        # Not while a configuration is being applied: the stream would start
        # with strips that are just leaving the target.
        async with self._configuring:
            # A power command received just before this one reaches the strip's
            # queue one loop step later (see _each); it must count.
            await asyncio.sleep(0)
            return self._start_stream(params.get("target"))

    def _start_stream(self, target) -> dict:
        leds = self.strips.resolve(target)
        if not any(led.connection == "connected" for led in leds):
            raise NotConnectedError("стрічка не підключена")
        if "strip" in target:
            target = {"strip": target["strip"].upper()}

        stream = ColorStream(target, self._send_stream_power)
        old = self.stream
        # A strip that stays in the stream keeps the power state from before
        # the first one; its power now is only the stream's doing.
        after = {led: old.power_after(led) if old and led in old else led.settled_power for led in leds}
        if old is not None:
            for led in old.leds:
                old.remove(led, restore=led not in after)
            self._log_stream_end(old, "почалася інша")
        self.stream = stream
        for led, power_after in after.items():
            stream.add(led, power_after)
        log.info("Трансляцію кольору почато: %s", target)
        self.emit_state()
        return self.state()

    async def cmd_stream_color(self, params: dict) -> None:
        if self.stream is None:
            raise ProtocolError(ErrorCode.NO_STREAM, "трансляцію не запущено")
        color = params.get("r"), params.get("g"), params.get("b")
        bledom.color(*color)  # validate
        self.stream.send(color)

    async def cmd_stream_stop(self, params: dict) -> dict:
        # The same lock, so a stop never overtakes the start sent before it.
        async with self._configuring:
            if self.stream is not None:
                self._end_stream("зупинив клієнт")
            return self.state()

    async def cmd_identify(self, params: dict) -> dict:
        address = params.get("address")
        if not isinstance(address, str) or not MAC_RE.match(address):
            raise ProtocolError(ErrorCode.INVALID_PARAMS, "'address' must look like AA:BB:CC:DD:EE:FF")
        led = self.strips.get(address)
        if led is not None:
            await led.identify()
        else:
            await self.blink(address.upper())
        return self.state()

    async def cmd_scan(self, params: dict) -> list:
        seconds = params.get("seconds", discovery.DEFAULT_SECONDS)
        if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not 0 < seconds <= discovery.MAX_SECONDS:
            raise ProtocolError(ErrorCode.INVALID_PARAMS, f"'seconds' must be between 0 and {discovery.MAX_SECONDS}")
        return await self.scan(seconds)

    async def cmd_shutdown(self, params: dict) -> None:
        # Respond first (the caller of _handle writes the response right after
        # we return), then stop on the next loop iteration.
        asyncio.get_running_loop().call_soon(self.request_stop)
        return None

    async def _each(self, leds: list[LedConnection], action) -> dict:
        """Run one command on several strips at once.

        A group or "all" succeeds if at least one strip did it; the state
        event shows which ones did. Only when every strip failed does the
        client get the error.
        """
        results = await asyncio.gather(*(action(led) for led in leds), return_exceptions=True)
        errors = [r for r in results if isinstance(r, BaseException)]
        for led, result in zip(leds, results):
            if isinstance(result, BaseException):
                log.warning("Стрічка %s не виконала команду: %s", led.address, result)
        if errors and len(errors) == len(leds):
            raise errors[0]
        return self.state()

    # ---------------------------------------------------------- color stream

    def _send_stream_power(self, led: LedConnection, on: bool, reason: str, withdraw: bool) -> asyncio.Task:
        return self._spawn(self._set_power_logged(led, on, reason, SLOW_BLUETOOTH_TIMEOUT, withdraw))

    def _end_stream(self, reason: str, turning_off: list[LedConnection] = ()) -> list[LedConnection]:
        """Give every strip back. Those in `turning_off` are turned off by the
        caller, so nothing is sent to them here."""
        stream, self.stream = self.stream, None
        leds = stream.leds
        for led in leds:
            stream.remove(led, restore=led not in turning_off)
        self._log_stream_end(stream, reason)
        self.emit_state()
        return leds

    def _log_stream_end(self, stream: ColorStream, reason: str) -> None:
        log.info(
            "Трансляцію кольору завершено (%s): %.0f с, отримано кольорів: %d, надіслано: %d",
            reason,
            time.monotonic() - stream.started,
            stream.received,
            stream.total_sent(),
        )

    async def _release_from_stream(self, strips: list[StripConfig], groups: list[GroupConfig]) -> None:
        """Before a new configuration: give back the strips it takes out of the
        stream, while they are still connected."""
        if self.stream is None:
            return
        staying = self.strips.usable_after(self.stream.target, strips, groups)
        leaving = [led for led in self.stream.leds if led.address not in staying]
        if not staying:
            self._end_stream("змінилися налаштування")
        else:
            for led in leaving:
                self.stream.remove(led)
        if leaving:
            await wait_written(leaving, STREAM_RESTORE_TIMEOUT)

    def _extend_stream(self) -> None:
        """After a new configuration: strips that joined the target join the stream."""
        if self.stream is None:
            return
        # Strips that left are out already, see _release_from_stream.
        for led in self.strips.resolve(self.stream.target):
            if led not in self.stream:
                self.stream.add(led, led.settled_power)

    # ----------------------------------------------------------- Night Light

    def on_night_light(self, active: bool) -> None:
        """Called on the loop whenever the watcher sees a change."""
        previous, self.night_active = self.night_active, active
        if previous == active:
            return
        log.info("Нічне світло %s", "увімкнулось" if active else "вимкнулось")
        self.emit_state()
        if previous is not None and self.configured:
            for led in self.strips.with_flag("night_light"):
                if self.stream is not None and led in self.stream:
                    self.stream.set_power_after(led, active)  # the stream wins until it ends
                else:
                    self._spawn(self._set_power_logged(led, active, "нічник"))

    async def _set_power_logged(
        self, led: LedConnection, on: bool, reason: str, timeout: float | None = None, withdraw_if_cancelled: bool = False
    ) -> bool:
        try:
            await led.set_power(on, timeout, withdraw_if_cancelled=withdraw_if_cancelled)
        except (NotConnectedError, NoDeviceError) as e:
            log.warning("Не вдалося %s стрічку %s (%s): %s", "увімкнути" if on else "вимкнути", led.address, reason, e)
            return False
        return True

    # --------------------------------------------------------- power events

    async def power_off_for_system(self) -> None:
        """Shutdown / sleep: turn off every strip with "turn off with the PC", in parallel."""
        self._system_power_off = asyncio.current_task()
        leds = self.strips.with_flag("off_with_pc")
        given_back: list[LedConnection] = []
        if self.stream is not None:
            streamed = self._end_stream("ПК вимикається або засинає", turning_off=leds)
            given_back = [led for led in streamed if led not in leds]
        for led in leds:
            led.retry_now()  # if it is in a backoff delay, try connecting right away
        await asyncio.gather(
            *(self._set_power_logged(led, False, "завершення роботи", SYSTEM_POWER_OFF_TIMEOUT) for led in leds),
            # Windows goes on as soon as this returns, so strips that stay on
            # must have their own color back by then.
            wait_written(given_back, STREAM_RESTORE_TIMEOUT),
        )

    def on_resume(self) -> None:
        # The old connections, and attempts started before sleep, are not to
        # be trusted after waking: start fresh ones.
        if self.stream is not None:
            # Normally ended before sleep; Windows does not always announce it.
            self._end_stream("ПК прокинувся")
        for led in self.strips:
            if not led.released:
                led.wake()
        if self.night_light is None:
            return
        self.night_active = self.night_light.refresh()
        self.emit_state()
        # Strips turned off for sleep come back on if Night Light is active:
        # only those that were turned off, i.e. with both checkboxes.
        if self.night_active:
            turned_off = set(self.strips.with_flag("off_with_pc"))
            for led in self.strips.with_flag("night_light"):
                if led in turned_off:
                    self._spawn(self._wake_power_on(led))

    async def _wake_power_on(self, led: LedConnection) -> None:
        if not await self._set_power_logged(led, True, "пробудження", SLOW_BLUETOOTH_TIMEOUT):
            return
        await asyncio.sleep(self.wake_repeat_delay)
        # Not if the user (or Night Light) turned it off or released it
        # meanwhile, including an "off" still waiting in the queue: the repeat
        # would replace it there ("latest value per kind") and win.
        if led.power is True and not led.released and not led.has_pending("power"):
            log.info("Ще раз вмикаю стрічку %s після пробудження", led.address)
            await self._set_power_logged(led, True, "пробудження, повтор")

    # ----------------------------------------------------------------- utils

    def _spawn(self, coro) -> asyncio.Task:
        # Keep a reference: asyncio only holds weak references to tasks, and an
        # unreferenced task can be garbage-collected mid-flight.
        task = asyncio.get_running_loop().create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task


def attach(service: Service, loop: asyncio.AbstractEventLoop) -> dict[str, Any]:
    """Thread-safe entry points for the background threads."""
    return {
        "on_line": lambda line: loop.call_soon_threadsafe(service.handle_line, line),
        "on_night_light": lambda active: loop.call_soon_threadsafe(service.on_night_light, active),
    }
