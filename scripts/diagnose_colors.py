"""Interactive check of why some color commands are ignored (follow-up to try_commands.py).

Run:  .venv\\Scripts\\python scripts\\diagnose_colors.py
Each step waits for Enter, so note what the strip shows before moving on.

Hypotheses it separates:
  * the same frame sent twice: if only the second one works, writes are being dropped
  * channel order: red that shows up as another color means R/G/B are swapped
  * frame variant: some BLEDOM batches expect 0x00 instead of 0x07/0x10 in the color frame
"""

import asyncio
import os
import sys
from pathlib import Path

from bleak import BleakClient
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from service import bledom  # noqa: E402

VARIANT_A = lambda r, g, b: bytes([0x7E, 0x00, 0x05, 0x03, r, g, b, 0x00, 0xEF])  # noqa: E731

STEPS = [
    ("увімкнути", bledom.power(True)),
    ("білий (стандартний кадр)", bledom.color(255, 255, 255)),
    ("ЧЕРВОНИЙ, стандартний кадр, 1-й раз", bledom.color(255, 0, 0)),
    ("ЧЕРВОНИЙ, стандартний кадр, 2-й раз (той самий)", bledom.color(255, 0, 0)),
    ("білий (скидання)", bledom.color(255, 255, 255)),
    ("СИНІЙ, стандартний кадр, 1-й раз", bledom.color(0, 0, 255)),
    ("СИНІЙ, стандартний кадр, 2-й раз (той самий)", bledom.color(0, 0, 255)),
    ("білий (скидання)", bledom.color(255, 255, 255)),
    ("ЧЕРВОНИЙ, варіант A", VARIANT_A(255, 0, 0)),
    ("СИНІЙ, варіант A", VARIANT_A(0, 0, 255)),
    ("ЗЕЛЕНИЙ, варіант A", VARIANT_A(0, 255, 0)),
]


async def main() -> None:
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
    address = sys.argv[1] if len(sys.argv) > 1 else os.getenv("MAC_ADDRESS")
    if not address:
        sys.exit("Вкажи адресу аргументом або в .env (MAC_ADDRESS)")

    print(f"Підключаюся до {address}...")
    async with BleakClient(address, timeout=20.0) as client:
        print("Підключено. Після кожного кроку запиши, що показує стрічка, і натисни Enter.\n")
        for number, (label, data) in enumerate(STEPS, 1):
            await client.write_gatt_char(bledom.CHARACTERISTIC_UUID, data, response=False)
            # input() blocks, so run it in a thread to keep the connection alive meanwhile
            await asyncio.to_thread(input, f"{number:2}. {label:48} {data.hex(' ').upper()}  -> Enter")
    print("\nГотово. Надішли список: номер кроку - що показала стрічка.")


if __name__ == "__main__":
    asyncio.run(main())
