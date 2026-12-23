"""Color stream through the protocol (specs: color-stream, service-protocol, night-light-sync)."""

import asyncio
import json
import time

import pytest

from service import bledom

from .fakes import wait_until
from .test_app import BED, SHELF, TABLE, desk_and_bed, env, make_env  # noqa: F401 - fixtures

ON, OFF = bledom.power(True), bledom.power(False)
RED, WARM, BLUE = (255, 0, 0), (255, 140, 60), (0, 0, 255)


async def settle(env, *addresses):
    await asyncio.sleep(0.01)
    await wait_until(lambda: all(env.led(a).idle for a in addresses))


async def prepare(env, config=None, on=(TABLE, SHELF, BED), color=WARM):
    """Connected strips; those in `on` are on and `color`, the others are off."""
    await env.configure(*(config or desk_and_bed()))
    addresses = [s.address for s in env.service.strips]
    for address in addresses:
        await env.call("power", on=address in on, target={"strip": address})
        if address in on:
            await env.call("set_color", r=color[0], g=color[1], b=color[2], target={"strip": address})
    await settle(env, *addresses)
    for address in addresses:
        env.fakes[address].writes.clear()


async def start(env, color=BLUE, **target):
    resp = await env.call("stream_start", target=target)
    assert resp["ok"], resp
    if color:
        await send(env, color)
    return resp


async def send(env, color):
    return await env.call("stream_color", r=color[0], g=color[1], b=color[2])


async def shows(env, address, color):
    await wait_until(lambda: env.data(address) and env.data(address)[-1] == bledom.color(*color))


def last_stream(env):
    return env.writer.events("state")[-1]["stream"]


# ------------------------------------------------------------------ commands


async def test_streams_to_a_group_and_turns_on_its_dark_strips(env):
    await prepare(env, on=(TABLE, BED))
    resp = await start(env, group="desk")
    assert resp["result"]["stream"] == {"group": "desk"}
    assert last_stream(env) == {"group": "desk"}
    await shows(env, TABLE, BLUE)
    await shows(env, SHELF, BLUE)
    assert env.data(SHELF)[0] == ON
    assert ON not in env.data(TABLE)
    assert env.data(BED) == []


async def test_stream_color_answers_null_and_causes_no_state_events(env):
    await prepare(env)
    await start(env, color=None, strip=TABLE)
    events = len(env.writer.events("state"))
    for n in range(20):
        resp = await send(env, (n, 0, 0))
        assert resp["ok"] and resp["result"] is None
    await shows(env, TABLE, (19, 0, 0))
    assert len(env.writer.events("state")) == events
    state = (await env.call("get_state"))["result"]
    assert state["strips"][0]["color"] == list(WARM)


@pytest.mark.parametrize("target", [{"all": True}, {"strip": "AA:BB:CC:DD:EE:99"}, {"group": "nope"}, None])
async def test_bad_target_is_rejected(env, target):
    await prepare(env)
    resp = await env.call("stream_start", target=target)
    assert resp["error"]["code"] == "invalid_params"
    assert env.service.stream is None


async def test_stream_errors(env):
    await prepare(env)
    assert (await send(env, BLUE))["error"]["code"] == "no_stream"
    assert (await env.call("stream_stop"))["ok"]
    await start(env, strip=TABLE)
    assert (await send(env, (300, 0, 0)))["error"]["code"] == "invalid_params"
    await send(env, RED)
    await shows(env, TABLE, RED)


async def test_start_needs_a_connected_strip(make_env):
    env = make_env(connect_results={TABLE: [OSError("gone")] * 1000})
    await env.configure([{"address": TABLE}], wait=False)
    resp = await env.call("stream_start", target={"strip": TABLE})
    assert resp["error"]["code"] == "not_connected"
    assert env.service.stream is None


async def test_unconnected_group_member_does_not_turn_on_after_the_stream(make_env):
    env = make_env(connect_results={SHELF: [OSError("gone")] * 20})
    strips, groups = desk_and_bed()
    await env.configure(strips, groups, wait=False)
    await wait_until(lambda: env.led(TABLE).connection == "connected")
    await start(env, group="desk")
    await shows(env, TABLE, BLUE)
    await env.call("stream_stop")
    await wait_until(lambda: env.led(SHELF).connection == "connected", timeout=5)
    await asyncio.sleep(0.05)
    assert env.data(SHELF) == []


# -------------------------------------------------------------- the way back


async def test_stop_gives_back_color_and_power(env):
    await prepare(env, on=(TABLE, BED))
    await start(env, group="desk")
    await shows(env, SHELF, BLUE)
    resp = await env.call("stream_stop")
    assert resp["result"]["stream"] is None and last_stream(env) is None
    await shows(env, TABLE, WARM)
    await wait_until(lambda: env.data(SHELF)[-1] == OFF)
    assert OFF not in env.data(TABLE)


async def test_unknown_power_before_the_stream_stays_on(env):
    await env.configure([{"address": TABLE}])
    await start(env, strip=TABLE)
    await shows(env, TABLE, BLUE)
    await env.call("stream_stop")
    await settle(env, TABLE)
    assert OFF not in env.data(TABLE)
    assert env.data(TABLE)[-1] == bledom.color(*BLUE)  # nothing remembered, nothing sent


async def test_second_stream_replaces_the_first(env):
    await prepare(env)
    await start(env, strip=TABLE)
    await shows(env, TABLE, BLUE)
    await start(env, color=RED, strip=BED)
    await shows(env, TABLE, WARM)
    await shows(env, BED, RED)
    assert last_stream(env) == {"strip": BED}


async def test_restarting_keeps_the_power_state_from_before(env):
    await prepare(env, on=())
    await start(env, strip=TABLE)
    await shows(env, TABLE, BLUE)
    await start(env, color=RED, strip=TABLE.lower())
    await shows(env, TABLE, RED)
    assert OFF not in env.data(TABLE)
    await env.call("stream_stop")
    await wait_until(lambda: env.data(TABLE)[-1] == OFF)


async def test_commands_during_a_stream(env):
    await prepare(env)
    await start(env, strip=TABLE)
    await env.call("set_brightness", level=40, target={"strip": TABLE})
    assert bledom.brightness(40) in env.data(TABLE)
    resp = await env.call("set_color", r=255, g=0, b=0, target={"strip": TABLE})
    assert resp["result"]["strips"][0]["color"] == list(RED)
    await send(env, BLUE)
    await settle(env, TABLE)
    assert bledom.color(*RED) not in env.data(TABLE)
    await env.call("stream_stop")
    await shows(env, TABLE, RED)


async def test_turned_off_during_a_stream_stays_off(env):
    await prepare(env)
    await start(env, strip=TABLE)
    await env.call("power", on=False, target={"strip": TABLE})
    await send(env, RED)
    await env.call("stream_stop")
    await settle(env, TABLE)
    writes = env.data(TABLE)
    assert set(writes[writes.index(OFF):]) == {OFF}


# --------------------------------------------------------------- Night Light


async def test_night_light_off_is_applied_after_the_stream(make_env):
    env = make_env(night_active=True)
    await prepare(env, desk_and_bed(night_light=True))
    await start(env, group="desk")
    env.service.on_night_light(False)
    await send(env, RED)
    await shows(env, TABLE, RED)
    assert OFF not in env.data(TABLE)
    await env.call("stream_stop")
    await wait_until(lambda: env.data(TABLE)[-1] == OFF and env.data(SHELF)[-1] == OFF)


async def test_night_light_on_keeps_the_strips_on_after_the_stream(env):
    await prepare(env, desk_and_bed(night_light=True))
    for address in (TABLE, SHELF):
        await env.call("power", on=False, target={"strip": address})
    env.fakes[TABLE].writes.clear()
    await start(env, group="desk")
    env.service.on_night_light(True)
    await env.call("stream_stop")
    await settle(env, TABLE)
    assert env.data(TABLE)[-1] == bledom.color(*WARM)
    assert OFF not in env.data(TABLE)


async def test_night_light_without_the_checkbox_changes_nothing(env):
    await prepare(env)
    await start(env, strip=TABLE)
    env.service.on_night_light(True)
    env.service.on_night_light(False)
    await env.call("stream_stop")
    await shows(env, TABLE, WARM)
    assert OFF not in env.data(TABLE)


# ------------------------------------------------------------- configuration


async def test_splitting_the_group_ends_the_stream(env):
    await prepare(env)
    await start(env, group="desk")
    await shows(env, SHELF, BLUE)
    await env.configure(*desk_and_bed(joined=False))
    assert env.service.stream is None and last_stream(env) is None
    await shows(env, TABLE, WARM)
    await shows(env, SHELF, WARM)


async def test_removed_and_released_strips_get_their_color_back_first(env):
    await prepare(env)
    await start(env, group="desk")
    await shows(env, TABLE, BLUE)
    await shows(env, SHELF, BLUE)
    strips, groups = desk_and_bed()
    strips[1]["connected"] = False
    await env.configure(strips, groups)
    assert env.data(SHELF)[-1] == bledom.color(*WARM)
    await send(env, RED)
    await shows(env, TABLE, RED)  # the rest of the group goes on
    await env.configure([{"address": BED}])
    assert env.data(TABLE)[-1] == bledom.color(*WARM)
    assert env.service.stream is None


async def test_member_joining_and_leaving(env):
    await prepare(env)
    await start(env, group="desk")
    strips, groups = desk_and_bed()
    strips[2]["group"] = "desk"
    await env.configure(strips, groups)
    await shows(env, BED, BLUE)
    strips[1]["group"] = None
    await env.configure(strips, groups)
    await shows(env, SHELF, WARM)
    await send(env, RED)
    await shows(env, BED, RED)
    assert env.data(SHELF)[-1] == bledom.color(*WARM)


async def test_unrelated_configuration_does_not_interrupt(env):
    await prepare(env)
    await start(env, strip=TABLE)
    await shows(env, TABLE, BLUE)
    writes = len(env.data(TABLE))
    strips, groups = desk_and_bed()
    await env.configure(strips[:2], groups)
    await settle(env, TABLE)
    assert len(env.data(TABLE)) == writes
    assert last_stream(env) == {"strip": TABLE}


# --------------------------------------------------------- sleep and shutdown


async def test_sleep_ends_the_stream_and_waking_does_not_resume_it(env):
    strips, groups = desk_and_bed()
    strips[2].update(group="desk")
    await prepare(env, (strips, groups))
    await start(env, group="desk")
    await shows(env, TABLE, BLUE)
    await env.service.power_off_for_system()
    assert last_stream(env) is None
    assert (await send(env, RED))["error"]["code"] == "no_stream"
    assert env.data(TABLE)[-1] == OFF
    assert bledom.color(*WARM) not in env.data(TABLE)
    env.service.on_resume()
    await wait_until(lambda: env.led(TABLE).connection == "connected")
    await settle(env, TABLE)
    assert env.data(TABLE)[-1] == OFF


async def test_sleep_gives_the_color_back_to_a_strip_that_stays_on(env):
    await prepare(env, desk_and_bed(off_with_pc=False))
    await start(env, strip=TABLE)
    await shows(env, TABLE, BLUE)
    await env.service.power_off_for_system()
    await shows(env, TABLE, WARM)
    assert OFF not in env.data(TABLE)


async def test_closing_the_service_gives_the_state_back(env):
    await prepare(env, on=(TABLE,))
    await start(env, group="desk")
    await shows(env, TABLE, BLUE)
    await shows(env, SHELF, BLUE)
    await env.service.close()
    assert env.data(TABLE)[-1] == bledom.color(*WARM)
    assert env.data(SHELF)[-1] == OFF


async def test_closing_does_not_wait_for_a_strip_that_hangs(env):
    await prepare(env)
    await start(env, strip=TABLE)
    await shows(env, TABLE, BLUE)

    async def hang(*args, **kw):
        await asyncio.sleep(3600)

    env.fakes[TABLE].clients[-1].write_gatt_char = hang
    started = time.monotonic()
    await env.service.close()
    assert time.monotonic() - started < 2


# ------------------------------------------------------------ awkward timing


def slow_writes(env, address, delay=0.05):
    """Every write to this strip takes a while, as on a busy link."""
    client = env.fakes[address].clients[-1]
    write = client.write_gatt_char

    async def slow(*args, **kw):
        await asyncio.sleep(delay)
        await write(*args, **kw)

    client.write_gatt_char = slow


async def test_sleep_waits_until_the_color_is_back(env):
    await prepare(env, desk_and_bed(off_with_pc=False))
    strips, groups = desk_and_bed(off_with_pc=False)
    strips[2]["off_with_pc"] = False
    await env.configure(strips, groups)  # no strip is turned off for sleep
    await start(env, strip=BED)
    await shows(env, BED, BLUE)
    slow_writes(env, BED)
    await env.service.power_off_for_system()
    assert env.data(BED)[-1] == bledom.color(*WARM)


@pytest.mark.parametrize("wanted, before", [(True, False), (False, True)])
async def test_power_command_still_queued_at_the_start_counts(env, wanted, before):
    await prepare(env, on=(TABLE,) if before else ())
    target = {"strip": TABLE}
    env.service.handle_line(json.dumps({"id": 900, "cmd": "power", "params": {"on": wanted, "target": target}}))
    env.service.handle_line(json.dumps({"id": 901, "cmd": "stream_start", "params": {"target": target}}))
    await asyncio.sleep(0.02)
    await send(env, BLUE)
    await shows(env, TABLE, BLUE)
    await env.call("stream_stop")
    await settle(env, TABLE)
    assert env.led(TABLE).power is wanted


async def test_power_command_being_written_at_the_start_counts(env):
    await prepare(env)
    slow_writes(env, TABLE)
    off = asyncio.create_task(env.call("power", on=False, target={"strip": TABLE}))
    await asyncio.sleep(0.02)
    await start(env, strip=TABLE)
    await off
    await shows(env, TABLE, BLUE)
    await env.call("stream_stop")
    await asyncio.sleep(0.01)
    await wait_until(lambda: env.led(TABLE).idle)
    assert env.led(TABLE).power is False


@pytest.mark.parametrize("moment", ["queued", "being written"])
async def test_older_color_does_not_replace_the_one_picked_during_a_stream(env, moment):
    await prepare(env)
    slow_writes(env, TABLE)
    line = {"id": 900, "cmd": "set_color", "params": {"r": 1, "g": 2, "b": 3, "target": {"strip": TABLE}}}
    old = env.service.handle_line(json.dumps(line))
    await asyncio.sleep(0.02 if moment == "being written" else 0)
    await start(env, color=None, strip=TABLE)
    await env.call("set_color", r=255, g=0, b=0, target={"strip": TABLE})
    await old
    assert env.writer.response(900)["ok"]
    await settle(env, TABLE)
    assert env.led(TABLE).color == RED
    await env.call("stream_stop")
    await shows(env, TABLE, RED)


@pytest.mark.parametrize("was_on", [True, False])
@pytest.mark.parametrize("steps", [0, 1])
async def test_stream_started_while_the_strip_blinks(env, was_on, steps):
    await prepare(env, on=(TABLE,) if was_on else ())
    led = env.led(TABLE)
    led._blink_interval = 0.05
    blink = asyncio.create_task(env.call("identify", address=TABLE))
    await asyncio.sleep(0.02 + 0.05 * steps)
    await start(env, strip=TABLE)
    assert (await blink)["ok"]
    await asyncio.sleep(0.12)
    assert led.power is True
    await send(env, RED)
    await shows(env, TABLE, RED)
    await env.call("stream_stop")
    await settle(env, TABLE)
    assert led.power is was_on


@pytest.mark.parametrize("known", [True, False])
async def test_stream_stopped_while_the_strip_blinks(env, known):
    if known:
        await prepare(env, on=())
    else:
        await env.configure([{"address": TABLE}])
    await start(env, strip=TABLE)
    await shows(env, TABLE, BLUE)
    led = env.led(TABLE)
    led._blink_interval = 0.05
    blink = asyncio.create_task(env.call("identify", address=TABLE))
    await asyncio.sleep(0.02)
    await env.call("stream_stop")
    await blink
    await asyncio.sleep(0.12)
    assert led.power is (False if known else True)


async def test_stream_started_during_a_configuration_change_uses_the_new_one(env):
    await prepare(env)
    await start(env, group="desk")
    await shows(env, SHELF, BLUE)
    slow_writes(env, SHELF)
    strips, groups = desk_and_bed()
    strips[1]["group"] = None
    change = asyncio.create_task(env.configure(strips, groups))
    await asyncio.sleep(0.01)
    await start(env, color=RED, group="desk")
    await change
    await shows(env, TABLE, RED)
    await settle(env, SHELF)
    assert env.led(SHELF) not in env.service.stream
    assert env.data(SHELF)[-1] == bledom.color(*WARM)


async def test_stop_sent_right_after_start_wins(env):
    await prepare(env, on=())
    env.service.handle_line(json.dumps({"id": 900, "cmd": "stream_start", "params": {"target": {"strip": TABLE}}}))
    await env.call("stream_stop")
    await settle(env, TABLE)
    assert env.writer.response(900)["ok"]
    assert env.service.stream is None
    assert env.led(TABLE).power is False
