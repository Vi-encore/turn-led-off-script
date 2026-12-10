"""Connect to the strip by address, without scanning first, when possible.

By default bleak on Windows connects in two steps: scan until the strip's
advertisement shows up, then connect. Hardware testing showed that the scan
is the weak step on Wi-Fi/Bluetooth combo adapters (here: Realtek): while
Bluetooth headphones are connected, the adapter hears few or no
advertisements, so the scan fails with "Device ... was not found", even
though a direct connection succeeds.

Windows remembers every BLE device it has seen, so it can connect by
address alone. Passing bleak a BLEDevice instead of an address string skips
the scan. For an address Windows has never seen, it raises
BleakDeviceNotFoundError; then we fall back to the usual scan-then-connect,
which also teaches Windows the device for next time.
"""

import logging
from typing import Any, Callable

from bleak import BleakClient
from bleak.backends.device import BLEDevice
from bleak.exc import BleakDeviceNotFoundError

log = logging.getLogger(__name__)


class DirectFirstClient:
    """A BleakClient stand-in: direct connect first, scan-and-connect as fallback.

    It forwards everything else (write_gatt_char, is_connected, ...) to the
    real client underneath. The disconnected callback receives this wrapper,
    not the inner client, so LedConnection's `client is self._client` check
    keeps working.
    """

    def __init__(
        self,
        address: str,
        *,
        disconnected_callback: Callable[[Any], None] | None = None,
        timeout: float = 10.0,
        client_class: Callable[..., Any] = BleakClient,
    ):
        self.address = address
        self._callback = disconnected_callback
        self._timeout = timeout
        self._client_class = client_class
        self._inner = self._make(BLEDevice(address, None, None))

    def _make(self, target: Any) -> Any:
        return self._client_class(target, disconnected_callback=self._on_disconnected, timeout=self._timeout)

    def _on_disconnected(self, _inner: Any) -> None:
        if self._callback is not None:
            self._callback(self)

    async def connect(self) -> None:
        try:
            await self._inner.connect()
        except BleakDeviceNotFoundError:
            log.info("Windows ще не знає %s, шукаю стрічку сканером", self.address)
            self._inner = self._make(self.address)
            await self._inner.connect()

    def __getattr__(self, name: str) -> Any:
        # Only called for attributes not found on the wrapper itself.
        return getattr(self._inner, name)
