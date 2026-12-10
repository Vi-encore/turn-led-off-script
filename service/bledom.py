"""Byte encoding for ELK-BLEDOM LED controllers.

Everything here is a pure function: state in, 9 bytes out. No Bluetooth, no
I/O. That keeps the protocol knowledge in one place that is trivial to unit
test, and if a controller batch uses slightly different bytes, this is the
only file that changes.

Every command has the same frame: 0x7E <len> <opcode> ... 0xEF, always 9 bytes.
"""

CHARACTERISTIC_UUID = "0000fff3-0000-1000-8000-00805f9b34fb"


class CommandError(ValueError):
    """Raised when a value cannot be encoded (wrong type or out of range)."""


def _check_int(name: str, value: object, low: int, high: int) -> int:
    # bool is a subclass of int in Python, so True would silently become 1.
    # Reject it explicitly, together with floats and strings from JSON.
    if isinstance(value, bool) or not isinstance(value, int):
        raise CommandError(f"{name} must be an integer, got {value!r}")
    if not low <= value <= high:
        raise CommandError(f"{name} must be between {low} and {high}, got {value}")
    return value


def power(on: bool) -> bytes:
    # These two frames are the ones the legacy turn_on/turn_off scripts have
    # been using successfully on this exact strip.
    return bytes([0x7E, 0x04, 0x04, 0x01 if on else 0x00, 0x00, 0x00, 0xFF, 0x00, 0xEF])


def color(r: int, g: int, b: int) -> bytes:
    r = _check_int("r", r, 0, 255)
    g = _check_int("g", g, 0, 255)
    b = _check_int("b", b, 0, 255)
    return bytes([0x7E, 0x07, 0x05, 0x03, r, g, b, 0x10, 0xEF])


def brightness(level: int) -> bytes:
    level = _check_int("brightness", level, 0, 100)
    return bytes([0x7E, 0x04, 0x01, level, 0x01, 0xFF, 0xFF, 0x00, 0xEF])
