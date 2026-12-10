"""Test doubles shared by several test modules."""

import asyncio
import time


class FakeStrip:
    """Plays the role of the Bluetooth stack: hands out FakeClients and records writes.

    `connect_results` is a list consumed one per connection attempt: True means
    the attempt succeeds, an exception instance is raised. When the list runs
    out, `default_connect` decides.
    """

    def __init__(self, connect_results=None, default_connect=True):
        self.connect_results = list(connect_results or [])
        self.default_connect = default_connect
        self.writes: list[tuple[float, bytes]] = []
        self.attempts: list[float] = []
        self.clients: list["FakeClient"] = []

    def factory(self, address, disconnected_callback=None, timeout=None):
        client = FakeClient(self, address, disconnected_callback)
        self.clients.append(client)
        return client

    @property
    def data(self) -> list[bytes]:
        return [d for _, d in self.writes]

    def unplug(self):
        """Simulate the strip disappearing: bleak calls disconnected_callback."""
        client = self.clients[-1]
        client.connected = False
        if client.disconnected_callback:
            asyncio.get_running_loop().call_soon(client.disconnected_callback, client)


class FakeClient:
    def __init__(self, strip, address, disconnected_callback):
        self.strip = strip
        self.address = address
        self.disconnected_callback = disconnected_callback
        self.connected = False

    @property
    def is_connected(self):
        return self.connected

    async def connect(self):
        self.strip.attempts.append(time.monotonic())
        await asyncio.sleep(0)
        result = self.strip.connect_results.pop(0) if self.strip.connect_results else self.strip.default_connect
        if isinstance(result, BaseException):
            raise result
        if not result:
            await asyncio.sleep(3600)  # "hangs" until cancelled
        self.connected = True

    async def disconnect(self):
        self.connected = False

    async def write_gatt_char(self, uuid, data, response=None):
        if not self.connected:
            raise OSError("not connected")
        self.strip.writes.append((time.monotonic(), bytes(data)))


async def wait_until(predicate, timeout=2.0):
    deadline = time.monotonic() + timeout
    while not predicate():
        if time.monotonic() > deadline:
            raise AssertionError("condition not reached in time")
        await asyncio.sleep(0.005)
