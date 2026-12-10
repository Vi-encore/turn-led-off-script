"""The Service: wires the components together and speaks the protocol.

It owns the strip connection, the Night Light watcher and the power-events
window, turns incoming request lines into method calls and pushes `state`
events to the client whenever something changes.

Everything here runs on the asyncio loop. Background threads (stdin reader,
Night Light watcher, power-events window) hand their work over with
loop.call_soon_threadsafe / run_coroutine_threadsafe, so the Service itself
never has to think about locks.
"""

import asyncio
import logging
import re
from typing import Any, Callable

from bleak.exc import BleakBluetoothNotAvailableError

from . import bledom, discovery, protocol
from .led import LedConnection, NoDeviceError, NotConnectedError
from .protocol import ErrorCode, ProtocolError

log = logging.getLogger(__name__)

MAC_RE = re.compile(r"^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$")
SYSTEM_POWER_OFF_TIMEOUT = 4.0
# Bluetooth is often slow right after Windows boots or wakes from sleep (20+ s
# seen on the real PC); the usual 15 s would withdraw the request before the
# strip is even reachable.
SLOW_BLUETOOTH_TIMEOUT = 120.0


class Service:
    def __init__(
        self,
        writer: protocol.LineWriter,
        led: LedConnection,
        *,
        night_light=None,
        scan: Callable = discovery.scan,
        sync_enabled: bool = True,
    ):
        self.writer = writer
        self.led = led
        self.night_light = night_light
        self.scan = scan
        self.sync_enabled = sync_enabled
        self.night_active: bool | None = None

        led.on_change = self.emit_state
        self._stopped = asyncio.Event()
        self._tasks: set[asyncio.Task] = set()
        self._system_power_off: asyncio.Task | None = None
        self._commands = {
            "get_state": self.cmd_get_state,
            "power": self.cmd_power,
            "set_color": self.cmd_set_color,
            "set_brightness": self.cmd_set_brightness,
            "scan": self.cmd_scan,
            "set_device": self.cmd_set_device,
            "set_night_light_sync": self.cmd_set_night_light_sync,
            "shutdown": self.cmd_shutdown,
        }

    # ------------------------------------------------------------- lifecycle

    def start(self) -> None:
        self.led.start()
        if self.night_light is not None:
            self.night_light.start()
            self.night_active = self.night_light.current
        self.writer.write(protocol.event("ready", {"protocol": protocol.PROTOCOL_VERSION}))
        self.emit_state()
        # Startup only ever turns the strip ON (spec: "startup behavior"). The
        # strip was turned off when the PC shut down, so an evening start would
        # otherwise stay dark; never turning it off keeps a strip switched on
        # with the remote untouched.
        if self.sync_enabled and self.night_active and self.led.address is not None:
            self._spawn(self._set_power_logged(True, "старт", SLOW_BLUETOOTH_TIMEOUT))

    async def wait_stopped(self) -> None:
        await self._stopped.wait()

    def request_stop(self) -> None:
        self._stopped.set()

    async def close(self) -> None:
        # If Windows is shutting down and Electron already closed our stdin,
        # finish turning the strip off before letting go of the connection.
        if self._system_power_off is not None and not self._system_power_off.done():
            await asyncio.wait([self._system_power_off], timeout=SYSTEM_POWER_OFF_TIMEOUT)
        for task in list(self._tasks):
            task.cancel()
        if self.night_light is not None:
            self.night_light.stop()
        await self.led.stop()

    # ------------------------------------------------------------ messaging

    def state(self) -> dict:
        return {
            **self.led.snapshot(),
            "night_light": {"active": bool(self.night_active), "sync": self.sync_enabled},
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

    async def cmd_power(self, params: dict) -> dict:
        on = params.get("on")
        if not isinstance(on, bool):
            raise ProtocolError(ErrorCode.INVALID_PARAMS, "'on' must be true or false")
        await self.led.set_power(on)
        return self.state()

    async def cmd_set_color(self, params: dict) -> dict:
        await self.led.set_color(params.get("r"), params.get("g"), params.get("b"))
        return self.state()

    async def cmd_set_brightness(self, params: dict) -> dict:
        await self.led.set_brightness(params.get("level"))
        return self.state()

    async def cmd_scan(self, params: dict) -> list:
        seconds = params.get("seconds", discovery.DEFAULT_SECONDS)
        if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not 0 < seconds <= discovery.MAX_SECONDS:
            raise ProtocolError(ErrorCode.INVALID_PARAMS, f"'seconds' must be between 0 and {discovery.MAX_SECONDS}")
        return await self.scan(seconds)

    async def cmd_set_device(self, params: dict) -> dict:
        address = params.get("address")
        if address is not None and (not isinstance(address, str) or not MAC_RE.match(address)):
            raise ProtocolError(ErrorCode.INVALID_PARAMS, "'address' must look like AA:BB:CC:DD:EE:FF or be null")
        log.info("Нова адреса стрічки: %s", address)
        await self.led.set_address(address.upper() if address else None)
        self.emit_state()
        return self.state()

    async def cmd_set_night_light_sync(self, params: dict) -> dict:
        enabled = params.get("enabled")
        if not isinstance(enabled, bool):
            raise ProtocolError(ErrorCode.INVALID_PARAMS, "'enabled' must be true or false")
        self.sync_enabled = enabled
        log.info("Синхронізація з нічником: %s", "увімкнена" if enabled else "вимкнена")
        self.emit_state()
        return self.state()

    async def cmd_shutdown(self, params: dict) -> None:
        # Respond first (the caller of _handle writes the response right after
        # we return), then stop on the next loop iteration.
        asyncio.get_running_loop().call_soon(self.request_stop)
        return None

    # ----------------------------------------------------------- Night Light

    def on_night_light(self, active: bool) -> None:
        """Called on the loop whenever the watcher sees a change."""
        previous, self.night_active = self.night_active, active
        if previous == active:
            return
        log.info("Нічне світло %s", "увімкнулось" if active else "вимкнулось")
        self.emit_state()
        if self.sync_enabled and previous is not None:
            self._spawn(self._set_power_logged(active, "нічник"))

    async def _set_power_logged(self, on: bool, reason: str, timeout: float | None = None) -> None:
        try:
            await self.led.set_power(on, timeout)
        except (NotConnectedError, NoDeviceError) as e:
            log.warning("Не вдалося %s стрічку (%s): %s", "увімкнути" if on else "вимкнути", reason, e)

    # --------------------------------------------------------- power events

    async def power_off_for_system(self) -> None:
        """Shutdown / sleep: turn the strip off as fast as possible."""
        self._system_power_off = asyncio.current_task()
        self.led.retry_now()  # if we are in a backoff delay, try connecting right away
        await self._set_power_logged(False, "завершення роботи", SYSTEM_POWER_OFF_TIMEOUT)

    def on_resume(self) -> None:
        # The old connection is almost certainly dead after sleep.
        self.led.reconnect_now()
        if self.night_light is None:
            return
        self.night_active = self.night_light.refresh()
        self.emit_state()
        # The strip was turned off when going to sleep, and Night Light did not
        # change, so the transition logic will not fire; turn it back on here.
        if self.sync_enabled and self.night_active:
            self._spawn(self._set_power_logged(True, "пробудження", SLOW_BLUETOOTH_TIMEOUT))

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
