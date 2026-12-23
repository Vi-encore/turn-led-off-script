# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `LedConnection` has one writer task per strip with a "latest value per kind" slot for power, color and brightness, and a fixed 50 ms pause after every write. That pause, not the strip, sets today's 20 commands per second.
- After every connection the service logs a 15 ms interval on the author's PC, so the link itself leaves room for more than 30 writes per second. The controller never acknowledges writes, so neither the service nor Windows can tell whether it keeps up.
- `_write` for a color saves it, logs it and calls `on_change`, which sends the full state.
- The controller accepts one color for the whole strip. Different colors along one strip are not possible with this hardware.

## Goals / Non-Goals

**Goals:**

- Know the real update rate and lag of the strip before the rest is built on them.
- Keep power-off at shutdown as fast during a stream as without one.

**Non-Goals:**

- Smoothing, dimming of dark scenes, choosing the color, skipping nearly equal colors: these are the client's job (part 2).
- A separate color per screen side for several strips. Part 2 should compute a color for a screen region (the whole screen for now), so this can be added later.
- Any UI or change in `app/`.

## Decisions

### Measure first, with the screen as the reference

`scripts/measure_stream.py` shows a small window and sends the strip the same color at the same moment. The base color switches between red and blue once a second; between the switches the script keeps writing slightly different shades at the tested rate (10, 20, 30, 40, 60 per second, about 6 s each, long enough for a queue to show). A slow-motion phone video with the window and the strip in the frame shows the lag of every switch.

- A constant lag means the strip keeps up. A lag that grows during a run means writes are queued somewhere. A missing switch means writes are dropped.
- The script also prints the achieved rate and how long write calls take, but these only show what Windows accepted, so the video decides.
- A slow fade at each rate follows, to judge smoothness by eye.
- One switch per second, not fast alternation, because rapid flashing is unpleasant and can be dangerous for photosensitive people.
- The author releases the strip with its connection switch in the app, so the app does not have to be closed.

Alternative: count successful writes only. Rejected, because the controller acknowledges nothing.

### 30 colors per second as the limit

Part 2 plans to capture 10–15 frames per second for video and about 30 for games, so a higher limit would have no use. If the measurement shows the strip cannot follow 30, the limit in the code and in the `color-stream` spec becomes the highest rate that keeps a constant lag. Below 15, stop and discuss the feature with the author before building the stream.

Result of 2026-12-23, without and with Bluetooth audio: the strip kept up at every rate up to 60 per second, usually within one or two video frames of the monitor, with no missed switches. The limit stays 30. The figures are in `docs/service/walkthrough.md`, section 4.6.

### A session in the service, not a flag on `set_color`

`stream_start` / `stream_color` / `stream_stop` give the service a clear moment to take over a strip and to give it back. With only a "do not remember" flag on `set_color`, the client would have to restore the state itself and could not do so after a crash.

The session (`service/stream.py`) holds the target and, per strip, the power state to return to. `LedConnection` only knows whether it is streaming and the latest streamed color.

### `stream_color` is an ordinary request

It has an `id` and gets a short `null` response at once. A message without an `id` would save about 30 tiny lines per second but break the rule that every request gets exactly one response, which the client's code relies on.

### A fourth slot in the writer: `stream`

Power goes first; color and brightness commands take turns with the stream, so dragging the brightness slider does not freeze it. The slot holds only the latest value, so late colors are skipped. After a streamed color the writer pauses so that writes start at least 1/30 s apart; other commands keep the 50 ms pause. This pause cannot be a plain `asyncio.sleep`: on Windows a 33 ms one measured about 46 ms, which gives 22 colors per second. It uses `time.sleep` in a thread, as the measurement script does. Shutdown therefore waits for at most one such pause.

While streaming, a `color` command updates the memory and the state without a write, and power-on queues the latest streamed color instead of the remembered one.

### Only colors, no brightness

Dimming is done by scaling R, G, B. One write per frame is enough, the user's brightness stays the upper limit, and there is no brightness to restore.

### The power state to return to

Recorded when a strip enters the stream and updated by Night Light changes (for strips with Night Light checked) and power commands. The alternative, setting the power from the current Night Light state at the end, would turn off a strip the user had switched on by hand during the day.

### Ending before the service exits

`Service.close()` ends the stream and waits briefly (up to 1 s) for connected strips to get their color back. Without this, closing the app would leave the strip on the last screen color, because the service otherwise exits without touching the strip. If the service process is killed, this cannot run; the remembered color is still correct and is applied at the next power-on.

## Risks / Trade-offs

- [The strip follows fewer than 30 colors per second] → The measurement comes first, and the limit is set from it.
- [Bluetooth audio shares the adapter and may slow the writes down] → Measured with headphones playing: no difference at 30 per second. Skipping old colors keeps the lag from growing in the service's own queue.
- [A streamed color is lost and the next one never comes because the picture is still] → Rare on a good link; part 2 can resend the current color about once a second.
- [The client hangs but stays alive, so the strip keeps the last color] → No timeout in the service, because a still picture sends nothing either. Part 2 stops the stream when its capture window fails.
- [The strip cannot be seen as "off" before the stream if its power state is unknown] → It stays on, matching the rule of never turning a strip off by surprise.
