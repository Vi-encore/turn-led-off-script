import pytest
from bleak.backends.device import BLEDevice
from bleak.exc import BleakDeviceNotFoundError

from service.direct_client import DirectFirstClient

ADDR = "12:34:56:78:9A:BC"


class FakeBleak:
    """Records how it was created; direct connects can be made to fail."""

    instances: list["FakeBleak"] = []
    unknown_to_windows = False

    def __init__(self, target, *, disconnected_callback=None, timeout=None):
        self.target = target
        self.callback = disconnected_callback
        self.timeout = timeout
        self.connected = False
        self.writes = []
        FakeBleak.instances.append(self)

    async def connect(self):
        # The direct attempt uses a bare BLEDevice (no name); a scanned one has a name.
        if isinstance(self.target, BLEDevice) and self.target.name is None and FakeBleak.unknown_to_windows:
            raise BleakDeviceNotFoundError(ADDR, "not found")
        self.connected = True

    async def write_gatt_char(self, uuid, data, response=False):
        self.writes.append(data)


class FakeScanner:
    found = True
    calls: list[tuple[str, float]] = []

    @classmethod
    async def find_device_by_address(cls, address, timeout):
        cls.calls.append((address, timeout))
        return BLEDevice(address, "ELK-BLEDDM", {}) if cls.found else None


def make(callback=None):
    FakeBleak.instances = []
    FakeScanner.calls = []
    FakeScanner.found = True
    return DirectFirstClient(ADDR, disconnected_callback=callback, timeout=7, client_class=FakeBleak, scanner=FakeScanner)


async def test_connects_directly_without_scanning():
    FakeBleak.unknown_to_windows = False
    client = make()
    await client.connect()
    assert len(FakeBleak.instances) == 1
    inner = FakeBleak.instances[0]
    assert isinstance(inner.target, BLEDevice) and inner.target.address == ADDR
    assert inner.timeout == 7 and inner.connected


async def test_falls_back_to_scanning_for_an_unknown_device():
    FakeBleak.unknown_to_windows = True
    client = make()
    await client.connect()
    # Scan as its own step, then connect to the device the scan found.
    assert FakeScanner.calls == [(ADDR, 7)]
    assert len(FakeBleak.instances) == 2
    assert FakeBleak.instances[1].target.name == "ELK-BLEDDM"
    assert FakeBleak.instances[1].connected


async def test_scan_that_hears_nothing_reports_not_found():
    FakeBleak.unknown_to_windows = True
    client = make()
    FakeScanner.found = False
    with pytest.raises(BleakDeviceNotFoundError):
        await client.connect()
    assert len(FakeBleak.instances) == 1


async def test_forwards_calls_to_the_connected_client():
    FakeBleak.unknown_to_windows = True
    client = make()
    await client.connect()
    await client.write_gatt_char("uuid", b"\x7e")
    assert FakeBleak.instances[1].writes == [b"\x7e"]


async def test_disconnect_callback_receives_the_wrapper():
    FakeBleak.unknown_to_windows = False
    seen = []
    client = make(seen.append)
    await client.connect()
    FakeBleak.instances[0].callback(FakeBleak.instances[0])
    assert seen == [client]
