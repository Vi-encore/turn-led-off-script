"""Measure how many color changes per second the strip follows, and its lag.

Run:  .venv\\Scripts\\python scripts\\measure_stream.py [AA:BB:CC:DD:EE:FF]
Try it without Bluetooth first:  ... scripts\\measure_stream.py --dry-run

First switch the strip's connection off in the app (or close the app): the
strip accepts only one connection. Then film the window and the strip in one
frame, in slow motion if the phone can.

The controller never acknowledges writes, so a program cannot tell whether
the strip keeps up. The window is the reference instead: it shows every color
at the moment it is sent. Once a second the color switches between red and
blue; between the switches slightly different shades keep the link busy at the
tested rate. For any switch, read the clock in the video frame where the
window changes and in the frame where the strip changes. The difference is the
lag:

* the same at the start and the end of a run: the strip keeps up;
* growing during a run: commands are queued somewhere;
* a switch the strip never shows: commands are dropped.

Only one switch per second on purpose: fast flashing is unpleasant and can be
dangerous for photosensitive people. The second part is a slow fade at each
rate, to judge smoothness by eye.
"""

import argparse
import asyncio
import colorsys
import os
import sys
import threading
import time
import tkinter as tk
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from service import bledom  # noqa: E402
from service.direct_client import DirectFirstClient  # noqa: E402

RATES = [10, 20, 30, 40, 60]
GREEN = (0, 255, 0)
SHADES = 24
FADE_CYCLE = 8.0  # seconds for the whole color circle
FADE_SECONDS = 4.0  # how long each rate is shown


class Stopped(Exception):
    """The window was closed."""


class DryRunClient:
    """Stands in for the strip: accepts everything, sends nothing."""

    async def connect(self) -> None:
        pass

    async def disconnect(self) -> None:
        pass

    def request_fast_link(self) -> bool:
        return True

    def link_parameters(self) -> None:
        return None

    async def write_gatt_char(self, uuid, data, response=None) -> None:
        pass


async def precise_sleep(seconds: float) -> None:
    # asyncio.sleep on Windows is only accurate to about 16 ms, a whole step
    # at 60 per second. time.sleep uses a high-resolution timer, so it runs in
    # a thread and the event loop stays free.
    if seconds > 0:
        await asyncio.to_thread(time.sleep, seconds)


class Window:
    """The reference window, in a thread of its own.

    tkinter turns its thread into a Windows GUI thread (a "single-threaded
    apartment"), where bleak's Bluetooth callbacks never arrive and connecting
    fails or hangs. So tkinter lives here, asyncio and bleak in the main
    thread, and the two share only the wanted color and text.
    """

    def __init__(self) -> None:
        self.closed = False
        self._wanted = ((0, 0, 0), "Підключаюся…")
        self._thread = threading.Thread(target=self._run, name="window", daemon=True)
        self._thread.start()

    def show(self, rgb: tuple[int, int, int], text: str) -> None:
        if self.closed:
            raise Stopped
        self._wanted = (rgb, text)

    def close(self) -> None:
        self.closed = True
        self._thread.join(2)

    async def wait_closed(self) -> None:
        while not self.closed:
            await asyncio.sleep(0.1)

    def _run(self) -> None:
        # The widgets stay local: tkinter objects must also be deleted in the
        # thread that made them.
        def on_close(_event=None) -> None:
            self.closed = True

        try:
            root = tk.Tk()
            root.title("LED: вимірювання")
            root.geometry("640x420")
            root.attributes("-topmost", True)
            root.protocol("WM_DELETE_WINDOW", on_close)
            root.bind("<Escape>", on_close)
            label = tk.Label(root, fg="white", font=("Segoe UI", 24))
            clock = tk.Label(root, fg="white", font=("Consolas", 72, "bold"))
            label.pack(pady=(40, 0))
            clock.pack(expand=True)

            started = time.perf_counter()
            shown = None
            while not self.closed:
                wanted = self._wanted
                if wanted != shown:
                    rgb, text = shown = wanted
                    background = "#%02x%02x%02x" % rgb
                    for widget in (root, label, clock):
                        widget.configure(bg=background)
                    label.configure(text=text)
                clock.configure(text=f"{(time.perf_counter() - started) * 1000:07.0f}")
                root.update()
                time.sleep(0.004)  # a new color appears within about 5 ms
            root.destroy()
        finally:
            self.closed = True


class Strip:
    """Sends colors and keeps the figures of the current run."""

    def __init__(self, client, window: Window) -> None:
        self.client = client
        self.window = window
        self.write_times: list[float] = []

    async def show(self, rgb: tuple[int, int, int], text: str) -> None:
        self.window.show(rgb, text)
        started = time.perf_counter()
        await self.client.write_gatt_char(bledom.CHARACTERISTIC_UUID, bledom.color(*rgb), response=False)
        self.write_times.append(time.perf_counter() - started)

    async def run(self, rate: int, seconds: float, color_at, text: str) -> float:
        """Send color_at(elapsed, index) at the given rate; return the achieved rate."""
        self.write_times.clear()
        started = time.perf_counter()
        index = 0
        while (elapsed := time.perf_counter() - started) < seconds:
            await self.show(color_at(elapsed, index), text)
            index += 1
            # Against the start of the run, so small delays do not add up. A
            # step that is already late is skipped, not sent in a burst.
            index = max(index, int((time.perf_counter() - started) * rate))
            await precise_sleep(started + index / rate - time.perf_counter())
        return len(self.write_times) / (time.perf_counter() - started)


def switching(elapsed: float, index: int) -> tuple[int, int, int]:
    shade = index % SHADES  # makes every command different from the one before
    return (255, shade, 0) if int(elapsed) % 2 == 0 else (0, shade, 255)


def fade(elapsed: float, _index: int) -> tuple[int, int, int]:
    r, g, b = colorsys.hsv_to_rgb((elapsed / FADE_CYCLE) % 1.0, 1.0, 1.0)
    return round(r * 255), round(g * 255), round(b * 255)


async def measure(client, window: Window, rates: list[int], seconds: float) -> None:
    strip = Strip(client, window)
    await client.write_gatt_char(bledom.CHARACTERISTIC_UUID, bledom.power(True), response=False)

    print(f"\n{'частота':>8} {'досягнуто':>10} {'запис, сер.':>12} {'запис, макс.':>13}")
    for rate in rates:
        # Green separates the runs in the video and lets a queue drain.
        await strip.show(GREEN, f"далі {rate}/с")
        await precise_sleep(3)
        achieved = await strip.run(rate, seconds, switching, f"{rate}/с")
        times = strip.write_times
        print(
            f"{rate:>6}/с {achieved:>8.1f}/с {sum(times) / len(times) * 1000:>9.1f} мс {max(times) * 1000:>10.1f} мс"
        )
    await strip.show(GREEN, "далі плавні переходи")
    await precise_sleep(3)

    print("\nПлавні переходи: дивись, на якій частоті зникають сходинки.")
    for rate in rates:
        await strip.run(rate, FADE_SECONDS, fade, f"перехід, {rate}/с")
    await strip.show((255, 140, 60), "Готово")


async def main() -> None:
    parser = argparse.ArgumentParser(description="Скільки змін кольору за секунду встигає стрічка")
    parser.add_argument("address", nargs="?", help="адреса стрічки; без неї береться MAC_ADDRESS із .env")
    parser.add_argument("--dry-run", action="store_true", help="лише вікно й цифри, без Bluetooth")
    parser.add_argument("--rates", type=int, nargs="+", default=RATES, help="частоти, змін за секунду")
    parser.add_argument("--seconds", type=float, default=6.0, help="тривалість кожної частоти")
    args = parser.parse_args()
    if min(args.rates) < 1 or args.seconds <= 0:
        parser.error("частоти й тривалість мають бути більші за нуль")

    if args.dry_run:
        client = DryRunClient()
    else:
        load_dotenv(ROOT / ".env")
        address = args.address or os.getenv("MAC_ADDRESS")
        if not address:
            sys.exit("Вкажи адресу аргументом або в .env (MAC_ADDRESS)")
        client = DirectFirstClient(address, timeout=20.0)

    window = Window()
    print("Підключаюся…")
    connecting = asyncio.create_task(asyncio.wait_for(client.connect(), 45))
    closing = asyncio.create_task(window.wait_closed())
    await asyncio.wait({connecting, closing}, return_when=asyncio.FIRST_COMPLETED)
    closing.cancel()
    if not connecting.done():
        connecting.cancel()
    # gather() returns the error instead of raising it, including a cancellation.
    [error] = await asyncio.gather(connecting, return_exceptions=True)
    if error is not None:
        stopped = window.closed
        window.close()
        if stopped:
            sys.exit("Зупинено.")
        sys.exit(
            f"Не вдалося підключитися: {type(error).__name__}: {error}\n"
            "Чи вимкнено підключення стрічки в застосунку?"
        )

    try:
        # The same request the service makes, so the figures apply to it.
        fast = client.request_fast_link()
        await precise_sleep(2)  # let Windows apply it
        link = client.link_parameters()
        interval = f"{link['interval_ms']:.2f} мс" if link else "невідомо"
        print(f"Швидкий режим: {'так' if fast else 'ні'}. Інтервал: {interval}")

        await measure(client, window, args.rates, args.seconds)
        await precise_sleep(2)
        print("\nГотово. Увімкни підключення стрічки в застосунку, а тоді вимкни й увімкни її: повернеться твій колір.")
    except Stopped:
        print("\nЗупинено.")
    finally:
        await client.disconnect()
        window.close()


if __name__ == "__main__":
    asyncio.run(main())
