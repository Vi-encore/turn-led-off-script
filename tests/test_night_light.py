import threading

import pytest

from service.night_light import NightLightWatcher, parse_night_light


def blob(byte23):
    data = bytearray(40)
    data[23] = byte23
    return bytes(data)


@pytest.mark.parametrize("value", [0x10, 0x13])
def test_active_values(value):
    assert parse_night_light(blob(value)) is True


@pytest.mark.parametrize("data", [blob(0x00), blob(0x15), bytes(23), b"", None])
def test_inactive_short_or_empty(data):
    assert parse_night_light(data) is False


def test_watcher_reports_only_changes():
    states = iter([False, False, True, True, False])
    seen, done = [], threading.Event()

    def read():
        try:
            return next(states)
        except StopIteration:
            done.set()
            return False

    watcher = NightLightWatcher(seen.append, read, use_notifications=False, poll_interval=0.01)
    watcher.start()  # consumes the initial False
    assert done.wait(2)
    watcher.stop()
    assert seen == [True, False]


def test_real_registry_read_does_not_crash():
    # Whatever the machine's state, reading must return a bool and never raise.
    from service.night_light import read_night_light

    assert isinstance(read_night_light(), bool)
