"""A color stream: strips that temporarily follow a fast-changing color.

The client starts a stream for one strip or one joined group, sends colors
and stops it (screen-color sync does this). The point of a session, compared
with many `set_color` commands, is that the service knows when it takes a
strip over and when it gives it back: the strip then returns to its own color
and power state, even if the client only disappeared.

This class holds the strips of the running stream and the power state each
returns to. The Service decides when a stream starts, changes and ends; the
writing itself is in led.py.
"""

import asyncio
import time
from typing import Callable

from .led import LedConnection

# (strip, on, reason, withdraw_if_cancelled): sends a power command as a task of its own.
PowerSender = Callable[[LedConnection, bool, str, bool], asyncio.Task]


class ColorStream:
    def __init__(self, target: dict, send_power: PowerSender):
        self.target = target
        self.color: tuple[int, int, int] | None = None
        self.received = 0
        self.sent = 0  # by strips that already left; see total_sent()
        self.started = time.monotonic()
        self._send_power = send_power
        # The power state each strip returns to. None: unknown before the
        # stream, and then the strip stays on.
        self._power_after: dict[LedConnection, bool | None] = {}
        self._turning_on: dict[LedConnection, asyncio.Task] = {}

    def __contains__(self, led: LedConnection) -> bool:
        return led in self._power_after

    @property
    def leds(self) -> list[LedConnection]:
        return list(self._power_after)

    def power_after(self, led: LedConnection) -> bool | None:
        return self._power_after[led]

    def set_power_after(self, led: LedConnection, on: bool) -> None:
        """Night Light or the user decided how the strip should end up."""
        if led in self._power_after:
            self._power_after[led] = on

    def add(self, led: LedConnection, power_after: bool | None) -> None:
        self._power_after[led] = power_after
        led.begin_stream()
        if self.color is not None:
            led.stream_color(self.color)
        if led.power_ahead is not True:
            self._turning_on[led] = self._send_power(led, True, "трансляція", True)

    def send(self, color: tuple[int, int, int]) -> None:
        self.color = color
        self.received += 1
        for led in self._power_after:
            led.stream_color(color)

    def remove(self, led: LedConnection, *, restore: bool = True) -> None:
        """Give the strip back. restore=False: the caller turns it off anyway."""
        on = self._power_after.pop(led)
        turning_on = self._turning_on.pop(led, None)
        if turning_on is not None:
            turning_on.cancel()  # a strip that never connected must not turn on later
        if on is None and led.blinking:
            on = True  # it may be in a dark phase; an unknown power means "stays on"
        self.sent += led.stream_sent
        # A strip that ends up off gets no color: it is applied at the next power-on.
        led.end_stream(restore_color=restore and on is not False and led.power is True)
        if restore and (on is False or (on is True and led.power_ahead is not True)):
            self._send_power(led, on, "кінець трансляції", False)

    def total_sent(self) -> int:
        return self.sent + sum(led.stream_sent for led in self._power_after)


async def wait_written(leds: list[LedConnection], timeout: float) -> None:
    """Wait until connected strips have got everything queued for them."""

    async def written() -> None:
        await asyncio.sleep(0)  # let power commands that were just started queue up
        while any(led.connection == "connected" and not led.idle for led in leds):
            await asyncio.sleep(0.01)

    try:
        await asyncio.wait_for(written(), timeout)
    except asyncio.TimeoutError:
        pass
