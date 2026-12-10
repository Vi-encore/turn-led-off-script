"""Remembers the last color and brightness across restarts (state.json).

Why a file in the service and not a setting in Electron: Night Light sync and
waking from sleep turn the strip on without any UI involved, and the service
must also work on its own from a terminal.
"""

import asyncio
import json
import logging
import os
import tempfile
import time
from pathlib import Path

log = logging.getLogger(__name__)


class StateStore:
    def __init__(self, path: Path, min_interval: float = 1.0):
        self.path = Path(path)
        self.min_interval = min_interval
        self.color: tuple[int, int, int] | None = None
        self.brightness: int | None = None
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

        color = data.get("color") if isinstance(data, dict) else None
        if isinstance(color, list) and len(color) == 3 and all(_is_byte(c) for c in color):
            self.color = tuple(color)
        brightness = data.get("brightness") if isinstance(data, dict) else None
        if _is_int(brightness) and 0 <= brightness <= 100:
            self.brightness = brightness

    def update(self, *, color=None, brightness=None) -> None:
        """Record a new value and schedule a save (at most once per min_interval).

        Throttled because dragging a slider produces up to 20 values per second
        and there is no point rewriting the file that often; only the final
        value matters.
        """
        if color is not None:
            self.color = tuple(color)
        if brightness is not None:
            self.brightness = brightness
        if self._save_task is None or self._save_task.done():
            self._save_task = asyncio.get_running_loop().create_task(self._save_later())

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
        if self.color is None and self.brightness is None:
            return
        data = {"color": list(self.color) if self.color else None, "brightness": self.brightness}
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
        except OSError as e:
            log.warning("Не вдалося зберегти %s: %s", self.path, e)


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_byte(value) -> bool:
    return _is_int(value) and 0 <= value <= 255
