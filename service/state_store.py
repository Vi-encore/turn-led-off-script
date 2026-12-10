"""Remembers the last color and brightness of every strip across restarts (state.json).

Why a file in the service and not a setting in Electron: Night Light sync and
waking from sleep turn the strips on without any UI involved, and the service
must also work on its own from a terminal.

File format:

    {"strips": {"AA:BB:CC:DD:EE:FF": {"color": [255, 140, 60], "brightness": 60}}}

The first version kept one strip at the top level ({"color": ..., "brightness": ...})
without an address. Such a file is given to the first strip that asks for its
memory, which is the first configured strip, and rewritten in the new format.
"""

import asyncio
import json
import logging
import os
import tempfile
import time
from pathlib import Path

log = logging.getLogger(__name__)


class StripMemory:
    """What one strip remembers. LedConnection only sees this small interface."""

    def __init__(self, owner: "StateStore", address: str, color=None, brightness=None):
        self._owner = owner
        self.address = address
        self.color: tuple[int, int, int] | None = color
        self.brightness: int | None = brightness

    def update(self, *, color=None, brightness=None) -> None:
        if color is not None:
            self.color = tuple(color)
        if brightness is not None:
            self.brightness = brightness
        self._owner.schedule_save()

    async def flush(self) -> None:
        await self._owner.flush()


class StateStore:
    def __init__(self, path: Path, min_interval: float = 1.0):
        self.path = Path(path)
        self.min_interval = min_interval
        self._strips: dict[str, StripMemory] = {}
        self._legacy: tuple | None = None  # (color, brightness) from the old format
        self._dirty = False
        self._last_save = 0.0
        self._save_task: asyncio.Task | None = None

    def load(self) -> None:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return  # first run: nothing remembered yet, not worth a warning
        except (OSError, ValueError) as e:
            log.warning("Не вдалося прочитати %s, починаю з чистого стану: %s", self.path, e)
            return
        if not isinstance(data, dict):
            log.warning("Неочікуваний вміст %s, починаю з чистого стану", self.path)
            return

        strips = data.get("strips")
        if isinstance(strips, dict):
            for address, entry in strips.items():
                if isinstance(address, str) and isinstance(entry, dict):
                    color, brightness = _parse_entry(entry)
                    self._strips[address.upper()] = StripMemory(self, address.upper(), color, brightness)
            return

        color, brightness = _parse_entry(data)
        if color is not None or brightness is not None:
            self._legacy = (color, brightness)

    def strip(self, address: str) -> StripMemory:
        """The memory of one strip, created empty if it has none yet."""
        address = address.upper()
        memory = self._strips.get(address)
        if memory is None:
            memory = StripMemory(self, address)
            if self._legacy is not None:
                memory.color, memory.brightness = self._legacy
                self._legacy = None
                log.info("Запам'ятований колір зі старого формату віддано стрічці %s", address)
                self._dirty = True
            self._strips[address] = memory
        return memory

    def forget(self, address: str) -> None:
        if self._strips.pop(address.upper(), None) is not None:
            self.schedule_save()

    def schedule_save(self) -> None:
        """Save soon, at most once per min_interval.

        Throttled because dragging a slider produces up to 20 values per second
        and there is no point rewriting the file that often; only the final
        value matters.
        """
        self._dirty = True
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return  # no loop (tests, shutdown): the next flush writes it
        if self._save_task is None or self._save_task.done():
            self._save_task = loop.create_task(self._save_later())

    async def flush(self) -> None:
        if self._save_task is not None and not self._save_task.done():
            self._save_task.cancel()
            try:
                await self._save_task
            except asyncio.CancelledError:
                pass
        self._write()

    async def _save_later(self) -> None:
        wait = self._last_save + self.min_interval - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)
        self._write()

    def _write(self) -> None:
        if not self._dirty:
            return
        data = {
            "strips": {
                address: {"color": list(m.color) if m.color else None, "brightness": m.brightness}
                for address, m in self._strips.items()
                if m.color is not None or m.brightness is not None
            }
        }
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            # Atomic write: write a temp file next to the target, then rename
            # over it. If the PC loses power mid-write, the old file survives
            # intact instead of being left half-written.
            fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=".state-", suffix=".tmp")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f)
            os.replace(tmp, self.path)
            self._last_save = time.monotonic()
            self._dirty = False
        except OSError as e:
            log.warning("Не вдалося зберегти %s: %s", self.path, e)


def _parse_entry(entry: dict):
    color = entry.get("color")
    color = tuple(color) if isinstance(color, list) and len(color) == 3 and all(_is_byte(c) for c in color) else None
    brightness = entry.get("brightness")
    brightness = brightness if _is_int(brightness) and 0 <= brightness <= 100 else None
    return color, brightness


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_byte(value) -> bool:
    return _is_int(value) and 0 <= value <= 255
