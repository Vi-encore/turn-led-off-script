import asyncio

import pytest
from bleak.exc import BleakBluetoothNotAvailableError

from service import bledom
from service.app import Service
from service.led import LedConnection
from service.state_store import StateStore

from .fakes import FakeStrip, wait_until

ADDR = "AA:BB:CC:DD:EE:FF"


class ListWriter:
    def __init__(self):
        self.messages = []

    def write(self, message):
        self.messages.append(message)

    def response(self, request_id):
        return next(m for m in self.messages if m.get("id") == request_id and "ok" in m)

    def events(self, name):
        return [m["data"] for m in self.messages if m.get("event") == name]


class FakeNightLight:
    def __init__(self, active=False):
        self.current = active

    def start(self):
        pass

    def stop(self):
        pass

    def refresh(self):
        return self.current


@pytest.fixture
async def env(tmp_path):
    strip = FakeStrip()
    led = LedConnection(
        ADDR,
        StateStore(tmp_path / "state.json"),
        client_factory=strip.factory,
        min_delay=0.01,
        max_delay=0.05,
        write_interval=0.0,
        connect_timeout=0.3,
    )
    writer = ListWriter()
    night = FakeNightLight()
    service = Service(writer, led, night_light=night)
    service.start()
    await wait_until(lambda: led.connection == "connected")
    yield service, writer, strip, night
    await service.close()


async def call(service, line):
    await service.handle_line(line)


async def test_ready_is_the_first_message(env):
    _, writer, _, _ = env
    assert writer.messages[0] == {"event": "ready", "data": {"protocol": 1}}


async def test_get_state(env):
    service, writer, _, _ = env
    await call(service, '{"id": 1, "cmd": "get_state"}')
    resp = writer.response(1)
    assert resp["ok"] is True
    assert resp["result"]["connection"] == "connected"
    assert resp["result"]["night_light"] == {"active": False, "sync": True}


async def test_power_color_brightness(env):
    service, writer, strip, _ = env
    await call(service, '{"id": 1, "cmd": "power", "params": {"on": true}}')
    await call(service, '{"id": 2, "cmd": "set_color", "params": {"r": 255, "g": 120, "b": 0}}')
    await call(service, '{"id": 3, "cmd": "set_brightness", "params": {"level": 40}}')
    assert all(writer.response(i)["ok"] for i in (1, 2, 3))
    assert strip.data == [bledom.power(True), bledom.color(255, 120, 0), bledom.brightness(40)]
    assert writer.response(3)["result"]["brightness"] == 40


@pytest.mark.parametrize(
    "line",
    [
        '{"id": 9, "cmd": "set_color", "params": {"r": 300, "g": 0, "b": 0}}',
        '{"id": 9, "cmd": "set_brightness", "params": {"level": 150}}',
        '{"id": 9, "cmd": "power", "params": {"on": "yes"}}',
        '{"id": 9, "cmd": "scan", "params": {"seconds": 60}}',
        '{"id": 9, "cmd": "set_device", "params": {"address": "nope"}}',
    ],
)
async def test_invalid_params(env, line):
    service, writer, strip, _ = env
    await call(service, line)
    assert writer.response(9)["error"]["code"] == "invalid_params"
    assert strip.writes == []


async def test_unknown_command(env):
    service, writer, _, _ = env
    await call(service, '{"id": 7, "cmd": "dance"}')
    assert writer.response(7)["error"]["code"] == "unknown_command"


async def test_malformed_json_then_keeps_working(env):
    service, writer, _, _ = env
    await call(service, "{oops")
    await call(service, '{"id": 2, "cmd": "get_state"}')
    assert writer.response(None)["error"]["code"] == "bad_request"
    assert writer.response(2)["ok"] is True


async def test_no_device(tmp_path):
    writer = ListWriter()
    led = LedConnection(None, StateStore(tmp_path / "s.json"))
    service = Service(writer, led, scan=_fake_scan)
    service.start()
    await call(service, '{"id": 1, "cmd": "power", "params": {"on": true}}')
    await call(service, '{"id": 2, "cmd": "scan", "params": {"seconds": 1}}')
    assert writer.response(1)["error"]["code"] == "no_device"
    assert writer.response(2)["result"] == [{"address": "X"}]
    await service.close()


async def _fake_scan(seconds):
    return [{"address": "X"}]


async def test_bluetooth_unavailable(tmp_path):
    async def broken_scan(seconds):
        raise BleakBluetoothNotAvailableError("off", None)

    writer = ListWriter()
    service = Service(writer, LedConnection(None, StateStore(tmp_path / "s.json")), scan=broken_scan)
    await call(service, '{"id": 1, "cmd": "scan"}')
    assert writer.response(1)["error"]["code"] == "bluetooth_unavailable"


async def test_night_light_transitions(env):
    service, writer, strip, _ = env
    service.on_night_light(True)
    await wait_until(lambda: strip.data == [bledom.power(True)])
    service.on_night_light(False)
    await wait_until(lambda: strip.data[-1] == bledom.power(False))
    assert writer.events("state")[-1]["night_light"]["active"] is False


async def _start_with(tmp_path, *, night_active, sync=True, remembered=None):
    strip = FakeStrip()
    store = StateStore(tmp_path / "s.json")
    if remembered:
        store.color, store.brightness = remembered
    led = LedConnection(ADDR, store, client_factory=strip.factory, write_interval=0.0, min_delay=0.01)
    service = Service(ListWriter(), led, night_light=FakeNightLight(active=night_active), sync_enabled=sync)
    service.start()
    await wait_until(lambda: led.connection == "connected")
    return service, strip


async def test_evening_start_turns_strip_on_with_remembered_color(tmp_path):
    service, strip = await _start_with(tmp_path, night_active=True, remembered=((255, 140, 60), 60))
    await wait_until(lambda: len(strip.writes) == 3)
    assert strip.data == [bledom.power(True), bledom.color(255, 140, 60), bledom.brightness(60)]
    await service.close()


async def test_daytime_start_sends_nothing(tmp_path):
    # A strip switched on with the remote must stay on: never power off at startup.
    service, strip = await _start_with(tmp_path, night_active=False)
    await asyncio.sleep(0.05)
    assert strip.writes == []
    await service.close()


async def test_start_with_sync_disabled_sends_nothing(tmp_path):
    service, strip = await _start_with(tmp_path, night_active=True, sync=False)
    await asyncio.sleep(0.05)
    assert strip.writes == []
    await service.close()


async def test_startup_power_on_waits_for_a_slow_connection(tmp_path):
    # Connection takes longer than the regular 0.3 s request timeout,
    # but the startup power-on must still go through.
    strip = FakeStrip([OSError("not yet")] * 3)
    led = LedConnection(
        ADDR, StateStore(tmp_path / "s.json"), client_factory=strip.factory,
        write_interval=0.0, min_delay=0.15, max_delay=0.15, connect_timeout=0.3, startup_window=0,
    )
    service = Service(ListWriter(), led, night_light=FakeNightLight(active=True))
    service.start()
    await wait_until(lambda: strip.data == [bledom.power(True)], timeout=3)
    await service.close()


async def test_disabled_sync_reports_but_does_not_act(env):
    service, writer, strip, _ = env
    await call(service, '{"id": 1, "cmd": "set_night_light_sync", "params": {"enabled": false}}')
    service.on_night_light(True)
    await asyncio.sleep(0.05)
    assert strip.writes == []
    assert writer.events("state")[-1]["night_light"] == {"active": True, "sync": False}


async def test_system_power_off(env):
    service, _, strip, _ = env
    await service.led.set_power(True)
    await service.power_off_for_system()
    assert strip.data[-1] == bledom.power(False)


async def test_resume_turns_on_when_night_light_active(env):
    service, _, strip, night = env
    night.current = True
    service.on_resume()
    await wait_until(lambda: bledom.power(True) in strip.data)


async def test_resume_power_on_waits_for_a_slow_connection(tmp_path):
    # Regression from the hardware check: Bluetooth needed ~20 s after waking,
    # longer than the regular request timeout, and the strip stayed dark.
    strip = FakeStrip()
    led = LedConnection(
        ADDR, StateStore(tmp_path / "s.json"), client_factory=strip.factory,
        write_interval=0.0, min_delay=0.15, max_delay=0.15, connect_timeout=0.3,
    )
    night = FakeNightLight(active=False)
    service = Service(ListWriter(), led, night_light=night)
    service.start()
    await wait_until(lambda: led.connection == "connected")

    strip.connect_results = [OSError("waking up")] * 3  # ~0.45 s > 0.3 s timeout
    strip.unplug()
    night.current = True
    service.on_resume()
    await wait_until(lambda: bledom.power(True) in strip.data, timeout=3)
    await service.close()


async def test_resume_during_the_day_stays_off(env):
    service, _, strip, night = env
    night.current = False
    service.on_resume()
    await wait_until(lambda: service.led.connection == "connected" and len(strip.clients) >= 2)
    await asyncio.sleep(0.05)
    assert strip.writes == []


async def test_shutdown_command_responds_then_stops(env):
    service, writer, _, _ = env
    await call(service, '{"id": 1, "cmd": "shutdown"}')
    assert writer.response(1)["ok"] is True
    await asyncio.wait_for(service.wait_stopped(), 1)


async def test_set_device(env):
    service, writer, strip, _ = env
    await call(service, '{"id": 1, "cmd": "set_device", "params": {"address": "11:22:33:44:55:66"}}')
    assert writer.response(1)["result"]["address"] == "11:22:33:44:55:66"
    await wait_until(lambda: strip.clients[-1].address == "11:22:33:44:55:66")
