import asyncio
import json

import pytest
from bleak.exc import BleakBluetoothNotAvailableError

from service import bledom
from service.app import Service
from service.led import LedConnection, NotConnectedError
from service.state_store import StateStore
from service.strips import StripConfig, Strips

from .fakes import FakeStrip, wait_until

TABLE = "AA:BB:CC:DD:EE:01"
SHELF = "AA:BB:CC:DD:EE:02"
BED = "AA:BB:CC:DD:EE:03"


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


class Env:
    def __init__(self, tmp_path, *, night_active=False, connect_results=None, min_delay=0.01, implicit=None, grace=10.0,
                 wake_repeat_delay=0.05):
        self.fakes: dict[str, FakeStrip] = {}
        self.connect_results = connect_results or {}
        self.min_delay = min_delay
        self.store = StateStore(tmp_path / "s.json")
        self.writer = ListWriter()
        self.night = FakeNightLight(night_active)
        self.blinked = []
        self.service = Service(
            self.writer,
            Strips(self.store, self.make),
            night_light=self.night,
            scan=_fake_scan,
            blink=self.fake_blink,
            implicit_config=implicit,
            configure_grace=grace,
            wake_repeat_delay=wake_repeat_delay,
        )
        self._id = 0

    def make(self, address, memory):
        fake = self.fakes.setdefault(address, FakeStrip(self.connect_results.get(address)))
        return LedConnection(address, memory, client_factory=fake.factory, write_interval=0.0, stream_interval=0.001, min_delay=self.min_delay,
                             max_delay=max(self.min_delay, 0.05), connect_timeout=0.3, startup_window=0, blink_interval=0.0)

    async def fake_blink(self, address):
        self.blinked.append(address)

    def data(self, address):
        return self.fakes[address].data if address in self.fakes else []

    def led(self, address):
        return self.service.strips.get(address)

    async def call(self, cmd, **params):
        self._id += 1
        request_id = self._id  # calls may overlap
        await self.service.handle_line(json.dumps({"id": request_id, "cmd": cmd, "params": params}))
        return self.writer.response(request_id)

    async def configure(self, strips, groups=(), wait=True):
        resp = await self.call("configure", strips=strips, groups=list(groups))
        if wait:
            await wait_until(lambda: all(self.led(s["address"]).connection == "connected"
                                         for s in strips if s.get("connected", True)))
        return resp


@pytest.fixture
async def make_env(tmp_path):
    envs = []

    def factory(**kw):
        env = Env(tmp_path, **kw)
        envs.append(env)
        env.service.start()
        return env

    yield factory
    for env in envs:
        await env.service.close()


@pytest.fixture
async def env(make_env):
    return make_env()


def desk_and_bed(night_light=False, off_with_pc=True, joined=True):
    strips = [
        {"address": TABLE, "group": "desk"},
        {"address": SHELF, "group": "desk"},
        {"address": BED},
    ]
    groups = [{"id": "desk", "joined": joined, "night_light": night_light, "off_with_pc": off_with_pc}]
    return strips, groups


async def _fake_scan(seconds):
    return [{"address": "X"}]


# ------------------------------------------------------------- basics

async def test_ready_is_the_first_message_with_protocol_2(env):
    assert env.writer.messages[0] == {"event": "ready", "data": {"protocol": 2}}


async def test_get_state_lists_strips_groups_and_night_light(env):
    await env.configure(*desk_and_bed())
    state = (await env.call("get_state"))["result"]
    assert [s["address"] for s in state["strips"]] == [TABLE, SHELF, BED]
    assert state["strips"][0]["group"] == "desk" and state["strips"][0]["connection"] == "connected"
    assert state["groups"][0]["id"] == "desk" and state["groups"][0]["members"] == [TABLE, SHELF]
    assert state["night_light"] == {"active": False}


async def test_unknown_command(env):
    await env.service.handle_line('{"id": 7, "cmd": "dance"}')
    assert env.writer.response(7)["error"]["code"] == "unknown_command"


async def test_malformed_json_then_keeps_working(env):
    await env.service.handle_line("{oops")
    assert env.writer.response(None)["error"]["code"] == "bad_request"
    assert (await env.call("get_state"))["ok"] is True


async def test_shutdown_command_responds_then_stops(env):
    assert (await env.call("shutdown"))["ok"] is True
    await asyncio.wait_for(env.service.wait_stopped(), 1)


async def test_bluetooth_unavailable(tmp_path):
    async def broken_scan(seconds):
        raise BleakBluetoothNotAvailableError("off", None)

    writer = ListWriter()
    service = Service(writer, Strips(StateStore(tmp_path / "s.json"), None), scan=broken_scan)
    await service.handle_line('{"id": 1, "cmd": "scan"}')
    assert writer.response(1)["error"]["code"] == "bluetooth_unavailable"


# ---------------------------------------------------------- configure

async def test_configure_connects_strips(env):
    resp = await env.configure([{"address": TABLE}, {"address": SHELF}])
    assert resp["ok"] is True
    assert [s["address"] for s in resp["result"]["strips"]] == [TABLE, SHELF]
    state = (await env.call("get_state"))["result"]
    assert {s["connection"] for s in state["strips"]} == {"connected"}


async def test_unchanged_strip_keeps_its_connection(env):
    await env.configure([{"address": TABLE}])
    await env.configure([{"address": TABLE}, {"address": SHELF}])
    assert len(env.fakes[TABLE].clients) == 1


async def test_strip_in_unknown_group_is_rejected_and_nothing_changes(env):
    await env.configure([{"address": TABLE}])
    resp = await env.call("configure", strips=[{"address": SHELF, "group": "ghost"}], groups=[])
    assert resp["error"]["code"] == "invalid_params"
    assert env.led(TABLE) is not None and env.led(SHELF) is None


async def test_switching_strips_in_one_request(env):
    await env.configure([{"address": SHELF}])
    await env.configure([{"address": BED}])
    assert env.led(SHELF) is None
    assert not env.fakes[SHELF].clients[0].connected
    assert (await env.call("power", on=True, target={"strip": BED}))["ok"] is True
    assert env.data(BED) == [bledom.power(True)]


async def test_removed_strip_forgets_its_color(env):
    await env.configure([{"address": TABLE}, {"address": SHELF}])
    await env.call("set_color", r=1, g=2, b=3, target={"strip": SHELF})
    await env.configure([{"address": TABLE}])
    await env.configure([{"address": TABLE}, {"address": SHELF}])
    assert env.led(SHELF).color is None


# ------------------------------------------------------------ targets

async def test_power_color_brightness_for_one_strip(env):
    await env.configure([{"address": TABLE}, {"address": SHELF}])
    target = {"strip": TABLE}
    assert (await env.call("power", on=True, target=target))["ok"]
    assert (await env.call("set_color", r=255, g=120, b=0, target=target))["ok"]
    resp = await env.call("set_brightness", level=40, target=target)
    assert env.data(TABLE) == [bledom.power(True), bledom.color(255, 120, 0), bledom.brightness(40)]
    assert env.data(SHELF) == []
    assert resp["result"]["strips"][0]["brightness"] == 40


async def test_color_for_a_group_reaches_every_member(env):
    await env.configure(*desk_and_bed())
    resp = await env.call("set_color", r=255, g=200, b=150, target={"group": "desk"})
    assert resp["ok"] is True
    assert env.data(TABLE) == env.data(SHELF) == [bledom.color(255, 200, 150)]
    assert env.data(BED) == []
    assert resp["result"]["groups"][0]["color"] == [255, 200, 150]


async def test_adjusting_one_member_makes_the_group_mixed(env):
    await env.configure(*desk_and_bed())
    await env.call("set_color", r=255, g=200, b=150, target={"group": "desk"})
    resp = await env.call("set_color", r=255, g=0, b=0, target={"strip": TABLE})
    assert resp["result"]["groups"][0]["color"] == "mixed"
    assert env.data(SHELF) == [bledom.color(255, 200, 150)]


async def test_split_group_is_rejected_as_target(env):
    await env.configure(*desk_and_bed(joined=False))
    resp = await env.call("power", on=True, target={"group": "desk"})
    assert resp["error"]["code"] == "invalid_params"


async def test_missing_target(env):
    await env.configure([{"address": TABLE}])
    resp = await env.call("set_color", r=1, g=2, b=3)
    assert resp["error"]["code"] == "invalid_params"


async def test_turn_everything_off(env):
    await env.configure(*desk_and_bed())
    await env.call("power", on=True, target={"group": "desk"})
    await env.call("power", on=True, target={"strip": BED})
    resp = await env.call("power", on=False, target={"all": True})
    assert resp["ok"] is True
    assert all(env.data(a)[-1] == bledom.power(False) for a in (TABLE, SHELF, BED))


async def test_all_is_only_for_power(env):
    await env.configure([{"address": TABLE}])
    resp = await env.call("set_color", r=1, g=2, b=3, target={"all": True})
    assert resp["error"]["code"] == "invalid_params"


@pytest.mark.parametrize(
    "cmd,params",
    [
        ("set_color", {"r": 300, "g": 0, "b": 0}),
        ("set_brightness", {"level": 150}),
        ("power", {"on": "yes"}),
        ("scan", {"seconds": 60}),
        ("identify", {"address": "nope"}),
    ],
)
async def test_invalid_params(env, cmd, params):
    await env.configure([{"address": TABLE}])
    resp = await env.call(cmd, target={"strip": TABLE}, **params)
    assert resp["error"]["code"] == "invalid_params"
    assert env.data(TABLE) == []


async def test_group_command_succeeds_if_one_member_did_it(env):
    await env.configure(*desk_and_bed())
    env.fakes[SHELF].connect_results = [OSError("gone")] * 100
    env.fakes[SHELF].unplug()
    await wait_until(lambda: env.led(SHELF).connection != "connected")
    resp = await env.call("power", on=True, target={"group": "desk"})
    assert resp["ok"] is True
    assert env.data(TABLE) == [bledom.power(True)]


async def test_command_to_a_released_strip_is_not_connected(env):
    await env.configure([{"address": TABLE, "connected": False}], wait=False)
    resp = await env.call("power", on=True, target={"strip": TABLE})
    assert resp["error"]["code"] == "not_connected"


async def test_no_strips_and_scan_still_works(env):
    await env.configure([])
    assert (await env.call("power", on=True, target={"all": True}))["error"]["code"] == "not_connected"
    assert (await env.call("scan", seconds=1))["result"] == [{"address": "X"}]


# ----------------------------------------------------------- identify

async def test_identify_a_configured_strip_blinks_it(env):
    await env.configure([{"address": TABLE}])
    await env.call("power", on=True, target={"strip": TABLE})
    assert (await env.call("identify", address=TABLE.lower()))["ok"] is True
    assert env.data(TABLE)[1:] == [bledom.power(False), bledom.power(True)] * 3
    assert env.blinked == []


async def test_identify_a_scanned_strip_uses_a_temporary_connection(env):
    await env.configure([{"address": TABLE}])
    assert (await env.call("identify", address=BED))["ok"] is True
    assert env.blinked == [BED]


async def test_identify_failure_is_not_connected(env):
    async def unreachable(address):
        raise NotConnectedError("стрічка не відповідає")

    env.service.blink = unreachable
    assert (await env.call("identify", address=BED))["error"]["code"] == "not_connected"


# ---------------------------------------------- startup configuration

async def test_nothing_is_connected_before_configure(make_env):
    env = make_env(implicit=([StripConfig(TABLE, night_light=True)], []), night_active=True)
    await asyncio.sleep(0.05)
    assert env.fakes == {}


async def test_started_from_a_terminal_uses_the_implicit_strip(make_env):
    env = make_env(implicit=([StripConfig(TABLE, night_light=True)], []), night_active=True, grace=0.02)
    await wait_until(lambda: env.data(TABLE) == [bledom.power(True)])
    env.service.on_night_light(False)
    await wait_until(lambda: env.data(TABLE)[-1] == bledom.power(False))


async def test_started_with_sync_disabled(make_env):
    # "Configured by the app": Night Light unchecked everywhere, Night Light active.
    env = make_env(night_active=True, implicit=([StripConfig(TABLE, night_light=True)], []), grace=0.05)
    await env.configure([{"address": TABLE, "night_light": False}])
    await asyncio.sleep(0.1)
    assert env.data(TABLE) == []


async def test_no_address_and_no_configure(make_env):
    env = make_env(grace=0.01)
    await wait_until(lambda: env.service.configured)
    assert (await env.call("power", on=True, target={"all": True}))["error"]["code"] == "not_connected"


# --------------------------------------------------------- Night Light

async def test_night_light_turns_on_only_checked_groups(env):
    await env.configure(*desk_and_bed(night_light=True))
    env.service.on_night_light(False)
    env.service.on_night_light(True)
    await wait_until(lambda: env.data(TABLE) == env.data(SHELF) == [bledom.power(True)])
    env.service.on_night_light(False)
    await wait_until(lambda: env.data(TABLE)[-1] == bledom.power(False))
    assert env.data(BED) == []
    assert env.writer.events("state")[-1]["night_light"]["active"] is False


async def test_night_light_skips_released_strip(env):
    await env.configure([{"address": TABLE, "night_light": True, "connected": False}, {"address": SHELF, "night_light": True}])
    env.service.on_night_light(False)
    env.service.on_night_light(True)
    await wait_until(lambda: env.data(SHELF) == [bledom.power(True)])
    assert env.fakes[TABLE].clients == []


async def test_disabling_sync_reports_but_does_not_act(env):
    await env.configure(*desk_and_bed(night_light=False))
    env.service.on_night_light(False)
    env.service.on_night_light(True)
    await asyncio.sleep(0.05)
    assert env.data(TABLE) == env.data(BED) == []
    assert env.writer.events("state")[-1]["night_light"] == {"active": True}


async def test_strip_joining_a_group_follows_its_night_light(env):
    strips, groups = desk_and_bed(night_light=True)
    strips[2] = {"address": BED, "group": "desk", "night_light": False}
    await env.configure(strips, groups)
    env.service.on_night_light(False)
    env.service.on_night_light(True)
    await wait_until(lambda: env.data(BED) == [bledom.power(True)])


async def test_split_group_still_follows_night_light(env):
    await env.configure(*desk_and_bed(night_light=True, joined=False))
    env.service.on_night_light(False)
    env.service.on_night_light(True)
    await wait_until(lambda: env.data(TABLE) == env.data(SHELF) == [bledom.power(True)])


async def test_evening_start_turns_checked_strips_on_with_their_colors(make_env, tmp_path):
    env = make_env(night_active=True)
    env.store.strip(TABLE).color, env.store.strip(TABLE).brightness = (255, 0, 0), 60
    env.store.strip(SHELF).color = (255, 255, 0)
    await env.configure([{"address": TABLE, "night_light": True}, {"address": SHELF, "night_light": True}, {"address": BED}])
    await wait_until(lambda: len(env.data(TABLE)) == 3 and len(env.data(SHELF)) == 2)
    assert env.data(TABLE) == [bledom.power(True), bledom.color(255, 0, 0), bledom.brightness(60)]
    assert env.data(SHELF) == [bledom.power(True), bledom.color(255, 255, 0)]
    assert env.data(BED) == []


async def test_daytime_start_sends_nothing(env):
    await env.configure([{"address": TABLE, "night_light": True}])
    await asyncio.sleep(0.05)
    assert env.data(TABLE) == []


async def test_startup_power_on_waits_for_a_slow_connection(make_env):
    # Connection takes longer than the regular 0.3 s request timeout,
    # but the startup power-on must still go through.
    env = make_env(night_active=True, connect_results={TABLE: [OSError("not yet")] * 3}, min_delay=0.15)
    await env.configure([{"address": TABLE, "night_light": True}], wait=False)
    await wait_until(lambda: env.data(TABLE) == [bledom.power(True)], timeout=3)


async def test_second_configure_does_not_repeat_startup(make_env):
    env = make_env(night_active=True)
    await env.configure([{"address": TABLE, "night_light": True}])
    await wait_until(lambda: env.data(TABLE) == [bledom.power(True)])
    await env.call("power", on=False, target={"strip": TABLE})
    await env.configure([{"address": TABLE, "night_light": True}, {"address": SHELF, "night_light": True}])
    await asyncio.sleep(0.05)
    assert env.data(TABLE)[-1] == bledom.power(False)
    assert env.data(SHELF) == []


# -------------------------------------------------------- power events

async def test_system_power_off_only_for_checked(env):
    strips, groups = desk_and_bed(off_with_pc=True)
    strips[2] = {"address": BED, "off_with_pc": False}
    await env.configure(strips, groups)
    await env.call("power", on=True, target={"all": True})
    await env.service.power_off_for_system()
    assert env.data(TABLE)[-1] == env.data(SHELF)[-1] == bledom.power(False)
    assert env.data(BED) == [bledom.power(True)]


async def test_system_power_off_skips_released(env):
    await env.configure([{"address": TABLE, "connected": False}], wait=False)
    await env.service.power_off_for_system()
    assert env.fakes[TABLE].clients == []


async def test_resume_turns_on_strips_with_both_checkboxes(env):
    await env.configure([
        {"address": TABLE, "night_light": True, "off_with_pc": True},
        {"address": BED, "night_light": True, "off_with_pc": False},
    ])
    env.night.current = True
    env.service.on_resume()
    await wait_until(lambda: bledom.power(True) in env.data(TABLE))
    await asyncio.sleep(0.05)
    assert env.data(BED) == []


async def test_resume_repeats_the_power_on_once(env):
    await env.configure([{"address": TABLE, "night_light": True, "off_with_pc": True}])
    env.night.current = True
    env.service.on_resume()
    await wait_until(lambda: env.data(TABLE).count(bledom.power(True)) == 2)
    await asyncio.sleep(0.15)
    assert env.data(TABLE).count(bledom.power(True)) == 2


async def test_resume_repeat_skipped_when_turned_off_meanwhile(make_env):
    env = make_env(wake_repeat_delay=0.2)
    await env.configure([{"address": TABLE, "night_light": True, "off_with_pc": True}])
    env.night.current = True
    env.service.on_resume()
    await wait_until(lambda: bledom.power(True) in env.data(TABLE))
    await env.call("power", on=False, target={"strip": TABLE})
    await asyncio.sleep(0.35)
    assert env.data(TABLE).count(bledom.power(True)) == 1
    assert env.data(TABLE)[-1] == bledom.power(False)


async def test_resume_repeat_does_not_override_a_pending_off(make_env):
    # The user (or Night Light) turns the strip off while the link is down:
    # the "off" waits in the queue, and the repeat must not replace it.
    env = make_env(wake_repeat_delay=0.2)
    await env.configure([{"address": TABLE, "night_light": True, "off_with_pc": True}])
    fake, led = env.fakes[TABLE], env.led(TABLE)
    env.night.current = True
    env.service.on_resume()
    await wait_until(lambda: bledom.power(True) in env.data(TABLE))
    fake.default_connect = False  # reconnect attempts hang
    fake.unplug()
    await asyncio.sleep(0.03)
    off = asyncio.create_task(env.call("power", on=False, target={"strip": TABLE}))
    await asyncio.sleep(0.22)  # the repeat came due while "off" was pending
    fake.default_connect = True
    led.wake()
    await off
    await wait_until(lambda: env.data(TABLE)[-1] == bledom.power(False))
    assert env.data(TABLE).count(bledom.power(True)) == 1


async def test_resume_repeat_skipped_for_a_strip_released_meanwhile(make_env):
    env = make_env(wake_repeat_delay=0.2)
    await env.configure([{"address": TABLE, "night_light": True, "off_with_pc": True}])
    env.night.current = True
    env.service.on_resume()
    await wait_until(lambda: bledom.power(True) in env.data(TABLE))
    env.led(TABLE).set_released(True)
    await asyncio.sleep(0.35)
    assert env.data(TABLE).count(bledom.power(True)) == 1


async def test_manual_power_on_is_sent_once(env):
    await env.configure([{"address": TABLE}])
    await env.call("power", on=True, target={"strip": TABLE})
    await asyncio.sleep(0.15)
    assert env.data(TABLE) == [bledom.power(True)]


async def test_resume_power_on_waits_for_a_slow_connection(make_env):
    # Regression from the hardware check: Bluetooth needed ~20 s after waking,
    # longer than the regular request timeout, and the strip stayed dark.
    env = make_env(min_delay=0.15)
    await env.configure([{"address": TABLE, "night_light": True}])
    env.fakes[TABLE].connect_results = [OSError("waking up")] * 3  # ~0.45 s > 0.3 s timeout
    env.fakes[TABLE].unplug()
    env.night.current = True
    env.service.on_resume()
    await wait_until(lambda: bledom.power(True) in env.data(TABLE), timeout=3)


async def test_resume_during_the_day_stays_off(env):
    await env.configure([{"address": TABLE, "night_light": True}])
    env.night.current = False
    env.service.on_resume()
    await wait_until(lambda: env.led(TABLE).connection == "connected" and len(env.fakes[TABLE].clients) >= 2)
    await asyncio.sleep(0.05)
    assert env.data(TABLE) == []


async def test_resume_leaves_released_strips_alone(env):
    await env.configure([{"address": TABLE, "connected": False, "night_light": True}], wait=False)
    env.night.current = True
    env.service.on_resume()
    await asyncio.sleep(0.05)
    assert env.fakes[TABLE].clients == []
