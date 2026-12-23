# Proposal

## Why

Screen-color sync needs the strip to follow a color that changes many times a second. The service's `set_color` is made for a person picking a color: it is limited to 20 commands per second, saves every value as the remembered color, writes a log line and sends a full `state` event each time. How fast the BLEDOM controller really is has never been measured, and that number decides how smooth the video mode and how responsive the later game mode can be.

This is part 1 of screen-color sync: the measurement and the service side. Part 2 (screen capture, color math, UI) is a separate change.

## What Changes

- A diagnostic script that measures, on the real strip, how many color changes per second it follows and how far it lags behind the screen.
- A color stream in the service: start it for one strip or one joined group, send colors, stop it. Only one stream runs at a time.
- Streamed colors are temporary: they are not remembered, not logged one by one and cause no `state` events. When the stream ends, the strip gets its own color and power state back.
- The stream wins over Night Light. A Night Light change during the stream is applied when the stream ends.
- Brightness stays the user's: the stream sends only colors, so the brightness setting is the upper limit and can be changed while streaming.
- PC shutdown and sleep, and the service exiting, end the stream.

## Capabilities

### New Capabilities

- `color-stream`: following a fast-changing color on one strip or group, and returning to the strip's own state afterwards.

### Modified Capabilities

- `led-control`: the 20 commands per second limit, the remembered color and the reported color no longer cover streamed colors.
- `night-light-sync`: a Night Light change is held for strips that are in a stream.
- `service-protocol`: stream commands, the `no_stream` error code, the stream in the state, and ending the stream before the service exits.

## Impact

- `scripts/measure_stream.py` (new); needs the author, the real strip and preferably a phone with slow-motion video.
- `service/led.py`, `service/app.py`, `service/protocol.py`, a new `service/stream.py`, and tests.
- `docs/service/walkthrough.md`, `README.md` (diagnostics table), `openspec/config.yaml` (outdated "Next" line).
- The protocol stays at version 2: the additions do not change existing messages. No changes in `app/`, no new dependencies and no release of its own; users see the feature with part 2.
