"""One-off check of the BLEDOM color/brightness bytes on the real strip (task 2.2).

Run:  .venv\\Scripts\\python scripts\\try_commands.py [AA:BB:CC:DD:EE:FF]
(stop the service and the legacy main.py first: the strip accepts only one
connection). Watch the strip and compare with what the script prints.
"""

import asyncio
import os
import sys
from pathlib import Path

from bleak import BleakClient
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from service import bledom  # noqa: E402

STEPS = [
    ("увімкнути", bledom.power(True)),
    ("червоний", bledom.color(255, 0, 0)),
    ("зелений", bledom.color(0, 255, 0)),
    ("синій", bledom.color(0, 0, 255)),
    ("білий", bledom.color(255, 255, 255)),
    ("яскравість 100", bledom.brightness(100)),
    ("яскравість 20", bledom.brightness(20)),
    ("яскравість 100", bledom.brightness(100)),
]


async def main() -> None:
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
    address = sys.argv[1] if len(sys.argv) > 1 else os.getenv("MAC_ADDRESS")
    if not address:
        sys.exit("Вкажи адресу аргументом або в .env (MAC_ADDRESS)")

    print(f"Підключаюся до {address}...")
    async with BleakClient(address, timeout=20.0) as client:
        for label, data in STEPS:
            print(f"{label:16} {data.hex(' ').upper()}")
            await client.write_gatt_char(bledom.CHARACTERISTIC_UUID, data, response=False)
            await asyncio.sleep(2)
    print("Готово. Якщо колір чи яскравість не збіглися з підписами, формат у service/bledom.py треба виправити.")


if __name__ == "__main__":
    asyncio.run(main())
