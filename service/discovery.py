"""Scanning for nearby BLE devices (replaces find_mac.py)."""

import logging

from bleak import BleakScanner

log = logging.getLogger(__name__)

# Same name hints as the legacy find_mac.py.
STRIP_HINTS = ("elk", "bledom", "triones", "led")
DEFAULT_SECONDS = 5
MAX_SECONDS = 30


def looks_like_strip(name: str | None) -> bool:
    return bool(name) and any(hint in name.lower() for hint in STRIP_HINTS)


def rank(devices: list[dict]) -> list[dict]:
    """Likely strips first, then the strongest signal (closest device) first."""
    return sorted(devices, key=lambda d: (not d["likely_strip"], -(d["rssi"] if d["rssi"] is not None else -999)))


async def scan(seconds: float = DEFAULT_SECONDS, discover=BleakScanner.discover) -> list[dict]:
    log.info("Шукаю BLE-пристрої (%s с)...", seconds)
    # return_adv=True also gives us AdvertisementData, which is where bleak
    # keeps the signal strength (RSSI) nowadays.
    found = await discover(timeout=seconds, return_adv=True)
    devices = []
    for device, adv in found.values():
        # Some controllers pad their name with spaces ("ELK-BLEDDM       ").
        name = (device.name or adv.local_name or "").strip() or None
        devices.append(
            {"address": device.address, "name": name, "rssi": adv.rssi, "likely_strip": looks_like_strip(name)}
        )
    log.info("Знайдено пристроїв: %d", len(devices))
    return rank(devices)
