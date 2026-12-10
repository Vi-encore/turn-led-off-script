"""Check whether the strip connects by address alone, without a BLE scan.

Some Bluetooth adapters (e.g. Realtek Wi-Fi/BT combos) see no advertisements
while Bluetooth audio is connected, so bleak's usual scan-then-connect fails
with "Device ... was not found". Passing a BLEDevice skips that scan.

Run with the app and service closed:  .venv\\Scripts\\python scripts\\direct_connect_check.py
"""

import asyncio
import sys
import time

from bleak import BleakClient
from bleak.backends.device import BLEDevice

ADDRESS = sys.argv[1] if len(sys.argv) > 1 else "12:34:56:78:9A:BC"
WRITE_CHAR = "0000fff3-0000-1000-8000-00805f9b34fb"


async def main() -> None:
    device = BLEDevice(ADDRESS, None, None)
    for attempt in range(1, 4):
        started = time.monotonic()
        try:
            async with BleakClient(device, timeout=20) as client:
                took = time.monotonic() - started
                found = client.services.get_characteristic(WRITE_CHAR) is not None
                print(f"attempt {attempt}: connected in {took:.1f} s, write characteristic found: {found}")
                return
        except Exception as e:  # noqa: BLE001
            print(f"attempt {attempt}: failed after {time.monotonic() - started:.1f} s: {type(e).__name__}: {e}")
    print("could not connect without scanning")


asyncio.run(main())
