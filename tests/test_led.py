import asyncio
import json
import logging
import statistics
import time

import pytest

from service import bledom
from service.led import LedConnection, NoDeviceError, NotConnectedError, blink_unconfigured
from service.state_store import StateStore

from .fakes import FakeClient, FakeStrip, wait_until

ADDR = "AA:BB:CC:DD:EE:FF"


@pytest.fixture
def store(tmp_path):
    return StateStore(tmp_path / "state.json", min_interval=0.01).strip(ADDR)


def make(strip, store, address=ADDR, **kw):
    kw.setdefault("min_delay", 0.01)
    kw.setdefault("max_delay", 0.05)
    kw.setdefault("write_interval", 0.0)
    kw.setdefault("connect_timeout", 0.5)
    kw.setdefault("startup_window", 0)  # most tests check the normal backoff
    changes = []
    led = LedConnection(address, store, lambda: changes.append(led.snapshot()), client_factory=strip.factory, **kw)
    led.changes = changes
    return led


async def test_reconnects_after_failures_with_growing_delay(store):
    strip = FakeStrip([OSError("nope"), OSError("nope"), True])
    led = make(strip, store, min_delay=0.02, max_delay=1)
    led.start()
    await wait_until(lambda: led.connection == "connected")
    gaps = [b - a for a, b in zip(strip.attempts, strip.attempts[1:])]
    assert len(strip.attempts) == 3
    assert gaps[1] > gaps[0]  # 0.02 then 0.04
    await led.stop()


async def test_retries_quickly_until_the_first_connection(store):
    strip = FakeStrip([OSError("busy"), OSError("busy"), OSError("busy"), True])
    led = make(strip, store, min_delay=0.5, max_delay=1, startup_retry_delay=0.02, startup_window=60)
    led.start()
    await wait_until(lambda: led.connection == "connected")
    gaps = [b - a for a, b in zip(strip.attempts, strip.attempts[1:])]
    assert len(strip.attempts) == 4
    assert max(gaps) < 0.3  # never the 0.5 s backoff
    await led.stop()


async def test_backoff_again_after_the_startup_window(store):
    strip = FakeStrip([OSError("nope")] * 12 + [True])
    led = make(strip, store, min_delay=0.05, max_delay=0.06, startup_retry_delay=0.005, startup_window=0.03)
    led.start()
    await wait_until(lambda: led.connection == "connected", timeout=3)
    gaps = [b - a for a, b in zip(strip.attempts, strip.attempts[1:])]
    assert gaps[0] < 0.03  # quick retry at first
    assert gaps[-1] >= 0.04  # the regular backoff once the window is over
    await led.stop()


async def test_commands_reuse_one_connection(store):
    strip = FakeStrip()
    led = make(strip, store)
    led.start()
    await led.set_power(True)
    await led.set_power(False)
    assert len(strip.clients) == 1
    assert strip.data == [bledom.power(True), bledom.power(False)]
    await led.stop()


async def test_reconnects_after_unplug(store):
    strip = FakeStrip()
    led = make(strip, store)
    led.start()
    await wait_until(lambda: led.connection == "connected")
    strip.unplug()
    await wait_until(lambda: len(strip.clients) == 2 and led.connection == "connected")
    states = [c["connection"] for c in led.changes]
    assert "disconnected" in states[states.index("connected"):]
    await led.stop()


async def test_not_connected_after_timeout_and_request_is_withdrawn(store):
    strip = FakeStrip(default_connect=False)  # connect hangs forever
    led = make(strip, store, connect_timeout=0.05)
    led.start()
    with pytest.raises(NotConnectedError):
        await led.set_power(True)
    assert led._pending == {}
    await led.stop()


async def test_no_device_without_address(store):
    led = make(FakeStrip(), store, address=None)
    led.start()
    assert led.connection == "no_device"
    with pytest.raises(NoDeviceError):
        await led.set_power(True)
    await led.stop()


async def test_rapid_values_are_rate_limited_and_last_wins(store):
    strip = FakeStrip()
    led = make(strip, store, write_interval=0.05)
    led.start()
    await wait_until(lambda: led.connection == "connected")

    tasks = []
    started = time.monotonic()
    for value in range(50):
        tasks.append(asyncio.create_task(led.set_brightness(value)))
        await asyncio.sleep(0.01)
    await asyncio.gather(*tasks)
    elapsed = time.monotonic() - started

    # Windows timers tick every ~15 ms, so the burst lasts longer than
    # 50 x 10 ms. Check the actual invariant: at most one write per 50 ms.
    times = [t for t, _ in strip.writes]
    gaps = [b - a for a, b in zip(times, times[1:])]
    assert len(strip.writes) < 50
    assert len(strip.writes) <= elapsed / 0.05 + 2
    assert min(gaps) >= 0.045
    assert strip.data[-1] == bledom.brightness(49)
    await led.stop()


async def test_power_has_priority_over_color(store):
    strip = FakeStrip()
    led = make(strip, store)
    await asyncio.gather(led.set_color(1, 2, 3), led.set_power(False), _start_later(led))
    assert strip.data[0] == bledom.power(False)


async def _start_later(led):
    await asyncio.sleep(0.01)
    led.start()


async def test_invalid_values_are_rejected_before_queueing(store):
    led = make(FakeStrip(), store)
    with pytest.raises(bledom.CommandError):
        await led.set_color(300, 0, 0)
    with pytest.raises(bledom.CommandError):
        await led.set_brightness(150)
    assert led._pending == {}


async def test_state_snapshot_and_events(store):
    strip = FakeStrip()
    led = make(strip, store)
    led.start()
    await led.set_power(True)
    await led.set_color(0, 0, 255)
    snap = led.snapshot()
    assert snap["power"] is True and snap["color"] == [0, 0, 255] and snap["connection"] == "connected"
    assert led.changes[-1] == snap
    await led.stop()


async def test_power_on_reapplies_remembered_color_and_brightness(store):
    store.color, store.brightness = (255, 140, 60), 60
    strip = FakeStrip()
    led = make(strip, store)
    led.start()
    await led.set_power(True)
    await wait_until(lambda: len(strip.writes) == 3)
    assert strip.data == [bledom.power(True), bledom.color(255, 140, 60), bledom.brightness(60)]
    await led.stop()


async def test_power_on_with_nothing_remembered_sends_only_power(store):
    strip = FakeStrip()
    led = make(strip, store)
    led.start()
    await led.set_power(True)
    await asyncio.sleep(0.05)
    assert strip.data == [bledom.power(True)]
    await led.stop()


async def test_state_survives_restart(tmp_path):
    path = tmp_path / "state.json"
    led = make(FakeStrip(), StateStore(path, min_interval=0.01).strip(ADDR))
    led.start()
    await led.set_color(10, 20, 30)
    await led.set_brightness(70)
    await led.stop()  # flushes

    reloaded = StateStore(path)
    reloaded.load()
    memory = reloaded.strip(ADDR)
    assert memory.color == (10, 20, 30) and memory.brightness == 70


async def test_wake_cancels_an_attempt_from_before_sleep(store):
    strip = FakeStrip([False])  # the first attempt hangs across "sleep"
    led = make(strip, store)
    led.start()
    await wait_until(lambda: led.connection == "connecting")
    led.wake()
    await wait_until(lambda: led.connection == "connected")
    assert len(strip.clients) == 2  # a fresh attempt, not the stale one
    assert led._client is strip.clients[1]
    await led.set_power(True)
    assert strip.data == [bledom.power(True)]
    await led.stop()


async def test_wake_during_a_backoff_delay_retries_at_once(store):
    strip = FakeStrip([OSError("asleep")])
    led = make(strip, store, min_delay=5, max_delay=10)
    led.start()
    await wait_until(lambda: len(strip.attempts) == 1 and led.connection == "disconnected")
    led.wake()
    await wait_until(lambda: led.connection == "connected", timeout=1)
    await led.stop()


async def test_wake_drops_an_established_connection(store):
    strip = FakeStrip()
    led = make(strip, store)
    led.start()
    await wait_until(lambda: led.connection == "connected")
    led.wake()
    await wait_until(lambda: len(strip.clients) == 2 and led.connection == "connected")
    assert not strip.clients[0].connected
    await led.stop()


class DroppingClient(FakeClient):
    """Connects, then loses the link at once, like a write failing on a reused link."""

    async def connect(self):
        await super().connect()
        asyncio.get_running_loop().call_soon(self.strip.unplug)


async def test_connection_that_drops_at_once_backs_off(store):
    strip = FakeStrip()
    strip.factory = lambda address, disconnected_callback=None, timeout=None: (
        strip.clients.append(c := DroppingClient(strip, address, disconnected_callback)) or c
    )
    led = make(strip, store, min_delay=0.05, max_delay=1, stable_after=10)
    led.start()
    await asyncio.sleep(0.4)
    # Without backoff this loops every few ms; with it: 0.05, 0.1, 0.2 s pauses.
    assert 2 <= len(strip.attempts) <= 5
    await led.stop()


async def test_stable_connection_resets_the_backoff(store):
    strip = FakeStrip()
    led = make(strip, store, min_delay=0.05, max_delay=1, stable_after=0.05)
    led.start()
    await wait_until(lambda: led.connection == "connected")
    await asyncio.sleep(0.1)  # longer than stable_after
    strip.unplug()
    await wait_until(lambda: len(strip.attempts) == 2 and led.connection == "connected", timeout=0.04)
    await led.stop()


async def test_stop_during_an_attempt_finishes_cleanly(store):
    strip = FakeStrip(default_connect=False)
    led = make(strip, store)
    led.start()
    await wait_until(lambda: led.connection == "connecting")
    await asyncio.wait_for(led.stop(), 1)
    assert all(t.done() for t in led._tasks) and led._attempt.done()


class LinkClient(FakeClient):
    """A FakeClient that also knows about link parameters, like DirectFirstClient."""

    def __init__(self, *args, params=None, fast=True, fail=False):
        super().__init__(*args)
        self.params = params
        self.fast = fast
        self.fail = fail
        self.watchers = []
        self.fast_requests = 0

    def request_fast_link(self):
        if self.fail:
            raise RuntimeError("boom")
        self.fast_requests += 1
        return self.fast

    def link_parameters(self):
        return self.params

    def watch_link(self, callback):
        self.watchers.append(callback)


class LinkStrip(FakeStrip):
    def __init__(self, **client_kw):
        super().__init__()
        self.client_kw = client_kw

    def factory(self, address, disconnected_callback=None, timeout=None):
        client = LinkClient(self, address, disconnected_callback, **self.client_kw)
        self.clients.append(client)
        return client


PARAMS = {"interval_ms": 7.5, "latency": 0, "timeout_ms": 2000}


async def test_connecting_asks_for_a_fast_link_and_logs_it(store, caplog):
    caplog.set_level(logging.INFO, logger="service.led")
    strip = LinkStrip(params=PARAMS)
    led = make(strip, store)
    led.start()
    await wait_until(lambda: led.connection == "connected")
    client = strip.clients[0]
    assert client.fast_requests == 1
    assert "інтервал 7.50 мс, затримка 0, тайм-аут 2000 мс" in caplog.text
    client.watchers[0]({"interval_ms": 30.0, "latency": 0, "timeout_ms": 2000})
    assert "змінила параметри з'єднання" in caplog.text and "інтервал 30.00 мс" in caplog.text
    await led.stop()


async def test_link_without_parameters_only_warns(store, caplog):
    strip = LinkStrip(params=None, fast=False)
    led = make(strip, store)
    led.start()
    await led.set_power(True)
    assert led.connection == "connected" and strip.data == [bledom.power(True)]
    assert "швидкий режим" in caplog.text and "недоступні" in caplog.text
    await led.stop()


async def test_fast_link_not_available_is_logged_as_such(store, caplog):
    strip = LinkStrip(params=PARAMS, fast=None)
    led = make(strip, store)
    led.start()
    await wait_until(lambda: led.connection == "connected")
    assert "Швидкий режим з'єднання" in caplog.text and "недоступний" in caplog.text
    assert "Windows не дала" not in caplog.text
    await led.stop()


async def test_link_tuning_error_does_not_break_the_connection(store, caplog):
    strip = LinkStrip(params=PARAMS, fail=True)
    led = make(strip, store)
    led.start()
    await led.set_power(True)
    assert led.connection == "connected" and strip.data == [bledom.power(True)]
    assert "Не вдалося налаштувати з'єднання" in caplog.text
    await led.stop()


async def test_released_strip_disconnects_and_stays_away(store):
    strip = FakeStrip()
    led = make(strip, store)
    led.start()
    await led.set_power(True)
    led.set_released(True)
    await wait_until(lambda: led.connection == "released" and not strip.clients[0].connected)
    await asyncio.sleep(0.05)
    assert len(strip.clients) == 1  # no reconnect attempts
    assert strip.data == [bledom.power(True)]  # the strip was left as it was
    await led.stop()


async def test_command_to_a_released_strip_fails_at_once(store):
    led = make(FakeStrip(), store, connect_timeout=5)
    led.set_released(True)
    led.start()
    started = time.monotonic()
    with pytest.raises(NotConnectedError):
        await led.set_power(True)
    assert time.monotonic() - started < 0.1
    assert led.connection == "released"
    await led.stop()


async def test_connect_again_after_release(store):
    strip = FakeStrip()
    led = make(strip, store)
    led.set_released(True)
    led.start()
    await asyncio.sleep(0.03)
    assert strip.clients == []
    led.set_released(False)
    await wait_until(lambda: led.connection == "connected")
    await led.set_power(True)
    await led.stop()


async def test_release_during_a_connection_attempt(store):
    strip = FakeStrip(default_connect=False)  # the attempt hangs
    led = make(strip, store, connect_timeout=5)
    led.start()
    await wait_until(lambda: led.connection == "connecting")
    led.set_released(True)
    assert led.connection == "released"
    await led.stop()


async def test_connection_attempts_take_turns(tmp_path):
    lock = asyncio.Semaphore(1)
    active, peak = 0, 0

    class SlowStrip(FakeStrip):
        def factory(self, address, disconnected_callback=None, timeout=None):
            client = super().factory(address, disconnected_callback, timeout)
            original = client.connect

            async def connect():
                nonlocal active, peak
                active += 1
                peak = max(peak, active)
                await asyncio.sleep(0.03)
                await original()
                active -= 1

            client.connect = connect
            return client

    store = StateStore(tmp_path / "s.json")
    a = make(SlowStrip(), store.strip(ADDR), connect_lock=lock)
    b = make(SlowStrip(), store.strip("11:22:33:44:55:66"), address="11:22:33:44:55:66", connect_lock=lock)
    a.start()
    b.start()
    await wait_until(lambda: a.connection == b.connection == "connected")
    assert peak == 1
    await a.stop()
    await b.stop()


async def test_identify_blinks_and_returns_to_on(store):
    strip = FakeStrip()
    led = make(strip, store, blink_interval=0.0)
    led.start()
    await led.set_power(True)
    await led.identify()
    assert strip.data == [bledom.power(True)] + [bledom.power(False), bledom.power(True)] * 3
    assert led.power is True
    await led.stop()


async def test_identify_a_strip_that_was_off_ends_off(store):
    strip = FakeStrip()
    led = make(strip, store, blink_interval=0.0)
    led.start()
    await led.set_power(False)
    await led.identify()
    assert strip.data[-6:] == [bledom.power(True), bledom.power(False)] * 3
    assert led.power is False
    await led.stop()


async def test_identify_needs_a_connection(store):
    led = make(FakeStrip(default_connect=False), store)
    led.start()
    with pytest.raises(NotConnectedError):
        await led.identify()
    await led.stop()


async def test_blink_an_unconfigured_strip_connects_only_for_the_blink():
    strip = FakeStrip()
    await blink_unconfigured(ADDR, client_factory=strip.factory, interval=0.0)
    assert strip.data == [bledom.power(False), bledom.power(True)] * 3
    assert not strip.clients[0].connected


async def test_blink_an_unreachable_strip_is_not_connected():
    strip = FakeStrip(default_connect=False)  # held by a phone: connect never finishes
    with pytest.raises(NotConnectedError):
        await blink_unconfigured(ADDR, client_factory=strip.factory, timeout=0.05)
    assert not strip.clients[0].connected


async def test_blink_waits_for_its_turn_to_connect():
    lock = asyncio.Semaphore(1)
    strip = FakeStrip()
    async with lock:
        task = asyncio.create_task(blink_unconfigured(ADDR, client_factory=strip.factory, connect_lock=lock, interval=0.0))
        await asyncio.sleep(0.03)
        assert strip.attempts == []
    await task
    assert len(strip.data) == 6


# ------------------------------------------------------------- color stream


async def streaming_led(strip, store, **kw):
    """A connected strip that is on and in a stream, with an empty write log."""
    led = make(strip, store, **kw)
    led.start()
    await led.set_power(True)
    await wait_until(lambda: led.idle)
    led.begin_stream()
    strip.writes.clear()
    return led


async def test_stream_is_rate_limited_and_ends_with_the_latest_color(store):
    strip = FakeStrip()
    led = await streaming_led(strip, store)
    started = time.monotonic()
    n = 0
    while time.monotonic() - started < 1.0:
        led.stream_color((n % 256, 1, 2))
        n += 1
        await asyncio.sleep(0.001)
    last = ((n - 1) % 256, 1, 2)
    await wait_until(lambda: strip.data[-1] == bledom.color(*last))
    times = [t for t, _ in strip.writes]
    rate = (len(times) - 1) / (times[-1] - times[0])
    assert rate <= 30.5
    # Not a lower limit for the rate: every stall of a busy PC lowers it (a CI
    # runner once gave 27.6). The usual pause ignores stalls, and still shows a
    # sleep that is too coarse: asyncio.sleep would make it about 46 ms.
    assert statistics.median(b - a for a, b in zip(times, times[1:])) < 0.040
    await led.stop()


async def test_streamed_colors_are_not_remembered_or_reported(store):
    strip = FakeStrip()
    led = await streaming_led(strip, store)
    store.update(color=(255, 140, 60))
    led.changes.clear()
    led.stream_color((0, 0, 255))
    await wait_until(lambda: strip.data == [bledom.color(0, 0, 255)])
    assert store.color == (255, 140, 60)
    assert led.snapshot()["color"] == [255, 140, 60]
    assert led.changes == []
    assert led.stream_sent == 1
    await led.stop()


async def test_power_goes_before_a_streamed_color_and_off_stops_the_stream(store):
    strip = FakeStrip()
    led = await streaming_led(strip, store)
    off = asyncio.create_task(led.set_power(False))
    await asyncio.sleep(0)
    led.stream_color((1, 2, 3))
    await off
    led.stream_color((4, 5, 6))
    await asyncio.sleep(0.05)
    assert strip.data == [bledom.power(False)]
    await led.stop()


async def test_power_on_shows_the_streamed_color_not_the_remembered_one(store):
    store.update(color=(255, 0, 0), brightness=40)
    strip = FakeStrip()
    led = await streaming_led(strip, store)
    led.stream_color((0, 0, 255))
    await led.set_power(False)
    strip.writes.clear()
    await led.set_power(True)
    await wait_until(lambda: len(strip.data) == 3)
    assert strip.data[0] == bledom.power(True)
    assert set(strip.data[1:]) == {bledom.color(0, 0, 255), bledom.brightness(40)}
    await led.stop()


async def test_brightness_commands_do_not_starve_the_stream(store):
    strip = FakeStrip()
    led = await streaming_led(strip, store, stream_interval=0.001)
    tasks = []
    for level in range(20):
        tasks.append(asyncio.create_task(led.set_brightness(level)))
        led.stream_color((level, 0, 0))
        await asyncio.sleep(0.005)
    await asyncio.gather(*tasks)
    assert sum(d[2] == 0x05 for d in strip.data) >= 5  # streamed colors
    assert bledom.brightness(19) in strip.data
    await led.stop()


async def test_reconnect_sends_only_the_latest_streamed_color(store):
    strip = FakeStrip()
    led = await streaming_led(strip, store, stable_after=0)
    strip.default_connect = OSError("gone")
    strip.unplug()
    await wait_until(lambda: led.connection != "connected")
    for n in range(5):
        led.stream_color((n, 0, 0))
    strip.default_connect = True
    await wait_until(lambda: strip.data)
    await asyncio.sleep(0.05)
    assert strip.data == [bledom.color(4, 0, 0)]
    await led.stop()


async def test_color_command_during_a_stream_waits_for_its_end(store):
    strip = FakeStrip()
    led = await streaming_led(strip, store)
    led.changes.clear()
    await led.set_color(255, 0, 0)
    assert led.changes[-1]["color"] == [255, 0, 0]
    await asyncio.sleep(0.02)
    assert strip.data == []
    led.stream_color((0, 0, 255))
    led.end_stream(restore_color=True)
    await wait_until(lambda: strip.data and led.idle)
    assert strip.data == [bledom.color(255, 0, 0)]  # the waiting streamed color is dropped
    await led.stop()


async def test_end_of_stream_without_a_remembered_color_sends_nothing(store):
    strip = FakeStrip()
    led = await streaming_led(strip, store)
    led.end_stream(restore_color=True)
    await asyncio.sleep(0.02)
    assert strip.data == []
    await led.stop()


async def test_cancelled_power_off_is_still_sent_after_reconnecting(store):
    # Sleep: the wait for "off" is cut short, but the strip must not stay lit.
    strip = FakeStrip()
    led = make(strip, store)
    led.start()
    await led.set_power(True)
    strip.default_connect = OSError("gone")
    strip.unplug()
    await wait_until(lambda: led.connection != "connected")
    task = asyncio.create_task(led.set_power(False))
    await wait_until(lambda: led.has_pending("power"))
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    strip.default_connect = True
    await wait_until(lambda: strip.data[-1] == bledom.power(False))
    await led.stop()
