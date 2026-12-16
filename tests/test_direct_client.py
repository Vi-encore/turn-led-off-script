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


# ------------------------------------------------------------ link parameters


class FakeParams:
    connection_interval = 6  # 6 x 1.25 ms
    connection_latency = 0
    link_timeout = 200  # 200 x 10 ms


class FakeRequest:
    def __init__(self, status):
        self.status = status
        self.closed = False

    def close(self):
        self.closed = True


class FakeDevice:
    """Stands in for the WinRT BluetoothLEDevice under bleak."""

    def __init__(self, status=1):
        self.status = status
        self.requests = []
        self.handlers = {}

    def get_connection_parameters(self):
        return FakeParams()

    def request_preferred_connection_parameters(self, preferred):
        request = FakeRequest(self.status)
        self.requests.append((preferred, request))
        return request

    def add_connection_parameters_changed(self, handler):
        token = object()
        self.handlers[token] = handler
        return token

    def remove_connection_parameters_changed(self, token):
        del self.handlers[token]


class LinkBleak(FakeBleak):
    def __init__(self, *args, **kw):
        super().__init__(*args, **kw)
        self._backend = type("Backend", (), {})()
        self._backend._requester = FakeDevice()

    async def disconnect(self):
        self.connected = False
        self._backend._requester = None  # bleak disposes the device


@pytest.fixture
def link_client(monkeypatch):
    import service.direct_client as dc

    monkeypatch.setattr(dc, "_fast_parameters", lambda: "throughput")
    FakeBleak.unknown_to_windows = False
    return DirectFirstClient(ADDR, client_class=LinkBleak, scanner=FakeScanner)


async def test_link_parameters_are_converted_to_milliseconds(link_client):
    await link_client.connect()
    assert link_client.link_parameters() == {"interval_ms": 7.5, "latency": 0, "timeout_ms": 2000}


async def test_fast_link_request_is_kept_until_disconnect(link_client):
    await link_client.connect()
    device = link_client._inner._backend._requester
    assert link_client.request_fast_link() is True
    preferred, request = device.requests[0]
    assert preferred == "throughput" and not request.closed
    link_client.watch_link(lambda p: None)
    assert len(device.handlers) == 1
    await link_client.disconnect()
    assert request.closed and device.handlers == {}


async def test_refused_fast_link_reports_false(link_client):
    await link_client.connect()
    link_client._inner._backend._requester.status = 3  # ACCESS_DENIED
    assert link_client.request_fast_link() is False


async def test_watch_link_passes_new_parameters(link_client):
    await link_client.connect()
    seen = []
    link_client.watch_link(seen.append)
    device = link_client._inner._backend._requester
    next(iter(device.handlers.values()))(device, None)
    assert seen == [{"interval_ms": 7.5, "latency": 0, "timeout_ms": 2000}]


async def test_link_methods_without_a_winrt_device():
    client = make()  # FakeBleak has no _backend, like a changed bleak
    await client.connect()
    assert client.link_parameters() is None
    assert client.request_fast_link() is None
    client.watch_link(lambda p: None)  # no error


async def test_link_methods_when_windows_lacks_the_api(link_client):
    await link_client.connect()

    class OldDevice:  # Windows 10: no connection-parameter methods
        pass

    link_client._inner._backend._requester = OldDevice()
    assert link_client.link_parameters() is None
    assert link_client.request_fast_link() is None
