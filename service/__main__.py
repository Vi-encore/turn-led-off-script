"""Entry point: `python -m service [--address AA:BB:...] [--log-dir ...] [--data-dir ...]`."""

import argparse
import asyncio
import logging
import os
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path

from dotenv import load_dotenv

from . import protocol
from .app import Service, attach
from .led import LedConnection, blink_unconfigured
from .state_store import StateStore
from .strips import StripConfig, Strips

log = logging.getLogger("service")

# Not next to the code: once packaged into an .exe under Program Files, the
# app folder is read-only. %LOCALAPPDATA% is the standard per-user place.
DEFAULT_HOME = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "LedStrip"


def parse_args(argv=None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="python -m service", description="LED strip service")
    parser.add_argument("--address", help="MAC address of the strip (default: MAC_ADDRESS from .env)")
    parser.add_argument("--log-dir", type=Path, default=DEFAULT_HOME / "logs")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_HOME)
    parser.add_argument(
        "--standalone",
        action="store_true",
        help="keep running when stdin closes (for running without Electron, e.g. via pythonw)",
    )
    parser.add_argument("--no-power-events", action="store_true", help="do not handle shutdown/sleep")
    return parser.parse_args(argv)


def setup_logging(log_dir: Path) -> None:
    fmt = logging.Formatter("%(asctime)s - %(levelname)s - %(name)s - %(message)s")
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    try:
        log_dir.mkdir(parents=True, exist_ok=True)
        file_handler = RotatingFileHandler(log_dir / "service.log", maxBytes=1_000_000, backupCount=3, encoding="utf-8")
        file_handler.setFormatter(fmt)
        root.addHandler(file_handler)
    except OSError as e:
        print(f"Не вдалося відкрити файл журналу: {e}", file=sys.stderr)
    # Logs go to stderr, never stdout: stdout belongs to the protocol.
    if sys.stderr is not None:
        # A pipe defaults to the legacy ANSI code page on Windows, which turns
        # Ukrainian text into garbage for whoever reads it (Electron included).
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
        stream_handler = logging.StreamHandler(sys.stderr)
        stream_handler.setFormatter(fmt)
        root.addHandler(stream_handler)
    logging.getLogger("bleak").setLevel(logging.WARNING)


def resolve_address(cli_address: str | None) -> str | None:
    if cli_address:
        return cli_address.upper()
    # Legacy location of .env: the repo root, one level above this package.
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
    address = os.getenv("MAC_ADDRESS")
    return address.strip().upper() if address and address.strip() else None


async def run(args: argparse.Namespace) -> None:
    loop = asyncio.get_running_loop()

    # Grab the real stdout for the protocol, then point sys.stdout at stderr.
    # Any stray print() anywhere (ours or a library's) would otherwise corrupt
    # the JSON stream that Electron is parsing.
    writer = protocol.LineWriter(sys.stdout.buffer if sys.stdout is not None else None)
    sys.stdout = sys.stderr

    store = StateStore(args.data_dir / "state.json")
    store.load()
    address = resolve_address(args.address)
    log.info("Сервіс запускається. Стрічка з командного рядка або .env: %s", address or "не задана")

    # One Bluetooth adapter: connection attempts to different strips take turns.
    connect_lock = asyncio.Semaphore(1)

    def make_connection(strip_address, memory):
        return LedConnection(strip_address, memory, connect_lock=connect_lock)

    async def blink(strip_address):
        await blink_unconfigured(strip_address, connect_lock=connect_lock)

    # Used only when nobody sends `configure` (started from a terminal):
    # behave like the first version, Night Light and shutdown on.
    implicit = ([StripConfig(address, night_light=True, off_with_pc=True)] if address else [], [])
    service = Service(writer, Strips(store, make_connection), blink=blink, implicit_config=implicit)
    hooks = attach(service, loop)

    from .night_light import NightLightWatcher

    service.night_light = NightLightWatcher(hooks["on_night_light"])

    power_events = None
    if not args.no_power_events:
        from .power_events import PowerEvents

        power_events = PowerEvents(loop, service.power_off_for_system, service.power_off_for_system, service.on_resume)
        power_events.start()

    service.start()

    # Under pythonw there is no stdin at all; that also means standalone.
    standalone = args.standalone or sys.stdin is None
    if sys.stdin is not None:

        def on_eof() -> None:
            if standalone:
                return
            log.info("stdin закрито, клієнт завершився - зупиняю сервіс")
            loop.call_soon_threadsafe(service.request_stop)

        protocol.start_stdin_reader(hooks["on_line"], on_eof)

    try:
        await service.wait_stopped()
    finally:
        log.info("Сервіс зупиняється")
        await service.close()
        if power_events is not None:
            power_events.stop()
        log.info("Сервіс зупинено")


def main(argv=None) -> None:
    # Log lines on stderr are in Ukrainian; the app shows the last ones when
    # the service crashes. `python -m service` gets UTF-8 from the app's
    # PYTHONIOENCODING, but the packaged led-service.exe ignores PYTHON*
    # variables and would use the ANSI code page, so set it here.
    if sys.stderr is not None and hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    args = parse_args(argv)
    setup_logging(args.log_dir)
    try:
        asyncio.run(run(args))
    except KeyboardInterrupt:
        pass
    # The stdin reader thread may still be blocked in readline() (e.g. after
    # the `shutdown` command, when the client keeps stdin open). A normal
    # interpreter exit would then crash trying to lock stdin, so once our own
    # cleanup is done, exit the process directly.
    logging.shutdown()
    if sys.stderr is not None:
        sys.stderr.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
