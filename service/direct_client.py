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

The fallback scans first and connects second, as two steps with their own
log lines and timings, instead of handing bleak the address string (which
does both inside one timeout). Testing after reboots showed both kinds of
failure: a scan that hears nothing, and a scan that finds the strip quickly
followed by a connection that hangs. The log now tells them apart.

It also tunes and reports the Bluetooth link (Windows 11). The connection
interval decides how often the PC and the strip exchange packets: with a
long one, a burst of color changes queues up inside Windows and reaches the
strip seconds late. bleak does not expose the link, so these methods reach
the WinRT BluetoothLEDevice through bleak's private attributes, guarded so
that a bleak update turns them into "not available" instead of a crash.
"""

import logging
import time
from typing import Any, Callable

from bleak import BleakClient, BleakScanner
from bleak.backends.device import BLEDevice
from bleak.exc import BleakDeviceNotFoundError

log = logging.getLogger(__name__)


def _fast_parameters() -> Any:
    # Imported lazily so tests can run without touching WinRT.
    from winrt.windows.devices.bluetooth import BluetoothLEPreferredConnectionParameters

    return BluetoothLEPreferredConnectionParameters.throughput_optimized


_REQUEST_SUCCESS = 1  # BluetoothLEPreferredConnectionParametersRequestStatus.SUCCESS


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
        scanner: Any = BleakScanner,
    ):
        self.address = address
        self._callback = disconnected_callback
        self._timeout = timeout
        self._client_class = client_class
        self._scanner = scanner
        self._inner = self._make(BLEDevice(address, None, None))
        # Windows keeps a preferred-parameters request only while this object
        # is alive, so it is held for the whole connection.
        self._fast_request: Any = None
        self._link_device: Any = None
        self._link_token: Any = None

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
            started = time.monotonic()
            # Returns as soon as the strip's advertisement is heard.
            device = await self._scanner.find_device_by_address(self.address, timeout=self._timeout)
            if device is None:
                raise BleakDeviceNotFoundError(self.address, f"Device with address {self.address} was not found.")
            log.info("Стрічку знайдено сканером за %.1f с, підключаюся", time.monotonic() - started)
            self._inner = self._make(device)
            await self._inner.connect()

    async def disconnect(self) -> None:
        # Before bleak disconnects: it disposes the device we unsubscribe from.
        self._release_link()
        await self._inner.disconnect()

    # ------------------------------------------------------------ the link

    def _device(self) -> Any:
        """The WinRT BluetoothLEDevice under bleak, or None."""
        try:
            return self._inner._backend._requester
        except AttributeError:
            return None

    def link_parameters(self) -> dict | None:
        """Interval (ms), latency (connection events) and supervision timeout (ms)."""
        device = self._device()
        if device is None:
            return None
        try:
            p = device.get_connection_parameters()
        except Exception as e:  # noqa: BLE001 - Windows 10 has no such method
            log.debug("get_connection_parameters: %s", e)
            return None
        # Bluetooth units: the interval counts 1.25 ms steps, the timeout 10 ms.
        return {
            "interval_ms": p.connection_interval * 1.25,
            "latency": p.connection_latency,
            "timeout_ms": p.link_timeout * 10,
        }

    def request_fast_link(self) -> bool | None:
        """Ask Windows for a short connection interval.

        True if Windows agreed, False if it refused, None if the request is
        not available at all (no WinRT device under bleak, or Windows 10).
        """
        device = self._device()
        if device is None:
            return None
        try:
            request = device.request_preferred_connection_parameters(_fast_parameters())
        except Exception as e:  # noqa: BLE001 - Windows 10 has no such method
            log.debug("request_preferred_connection_parameters: %s", e)
            return None
        self._close_request()
        self._fast_request = request
        return request.status == _REQUEST_SUCCESS

    def watch_link(self, callback: Callable[[dict], None]) -> None:
        """Call callback(parameters) whenever Windows changes them.

        Runs on a WinRT thread; the callback must be thread-safe (logging is).
        """
        device = self._device()
        if device is None:
            return

        def changed(_sender: Any, _args: Any) -> None:
            params = self.link_parameters()
            if params is not None:
                callback(params)

        try:
            self._link_token = device.add_connection_parameters_changed(changed)
            self._link_device = device
        except Exception as e:  # noqa: BLE001
            log.debug("add_connection_parameters_changed: %s", e)

    def _release_link(self) -> None:
        if self._link_token is not None:
            try:
                self._link_device.remove_connection_parameters_changed(self._link_token)
            except Exception as e:  # noqa: BLE001 - letting go anyway
                log.debug("remove_connection_parameters_changed: %s", e)
        self._link_token = self._link_device = None
        self._close_request()

    def _close_request(self) -> None:
        if self._fast_request is not None:
            try:
                self._fast_request.close()
            except Exception as e:  # noqa: BLE001
                log.debug("close preferred-parameters request: %s", e)
        self._fast_request = None

    def __getattr__(self, name: str) -> Any:
        # Only called for attributes not found on the wrapper itself.
        return getattr(self._inner, name)
