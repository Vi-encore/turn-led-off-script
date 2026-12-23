# Tasks

## 1. Measurement

- [x] 1.1 Add `scripts/measure_stream.py` as described in design.md (window as the reference, one red/blue switch per second, rates 10/20/30/40/60, then a slow fade; prints the achieved rate and write-call times; address from the argument or `.env`), and add it to the diagnostics table in `README.md`. Verify: a `--dry-run` without Bluetooth shows the window and prints the figures for every rate.
- [x] 1.2 Measure on the real strip together with the author, at a time they agree to: the strip released in the app, a slow-motion video, once without and once with Bluetooth headphones playing. Verify: a table in `docs/service/walkthrough.md` with the rate, the lag at the start and at the end of each run, and missed switches; no strip address in it.
- [x] 1.3 Set the limit from the results. If it is not 30, update the `color-stream` spec and design.md; if it is below 15, stop and discuss it with the author. Verify: the limit in the spec matches the table, and `openspec validate add-color-stream --strict` passes.

## 2. Streaming on one strip

- [x] 2.1 In `service/led.py`, add the `stream` slot to the writer with its own minimum interval: latest color only, an accurate pause (see design.md), only while the strip is on, no memory update, log entry or `on_change` per color. Verify: tests in `tests/test_led.py` for the rate limit with the last color sent, at least 28 colors per second reached when they arrive faster, power and brightness going first, nothing sent while off, the latest color after a reconnect, and unchanged memory and state.
- [x] 2.2 Make entering and leaving a stream change what commands do: a color command is remembered and reported but not sent, power-on applies the latest streamed color instead of the remembered one, and leaving drops the waiting streamed color and sends the remembered color. Verify: tests for each case, including no remembered color; the existing tests in `tests/test_led.py` pass unchanged.

## 3. Stream session and protocol

- [x] 3.1 Add `service/stream.py` (target, power state to return to per strip, counters) and the commands `stream_start`, `stream_color`, `stream_stop`, the `no_stream` error code and `stream` in the state. Verify: tests in `tests/test_app.py` for every scenario of "Stream commands", "Stream in the state", "Starting a stream", "One stream at a time" and "Ending a stream", and that streamed colors send no `state` events.
- [x] 3.2 Connect the session to Night Light, power commands and `configure`. Verify: tests for Night Light turning on and off during a stream, turning a strip off during a stream, splitting and deleting the group, a member joining and leaving, and an unrelated configuration change.
- [x] 3.3 End the stream on shutdown, sleep and service exit. Verify: tests that "power off" is sent and no streamed color follows it, a strip without "turn off with the PC" gets its color back, waking does not resume the stream, and `close()` restores the color and still finishes in time when the strip does not respond.
- [x] 3.4 Document the stream in `docs/service/walkthrough.md` (why a session, why a separate slot, why colors only, how the state is given back) and the commands in its protocol section. Verify: the sections match the shipped behavior.

## 4. Integration checks

- [x] 4.1 Update `openspec/config.yaml`: 0.2.2 is released, screen-color sync part 1 is done and part 2 is next. Verify: no mention of 0.2.0 as the next release remains.
- [x] 4.2 Run all checks. Verify: `.venv\Scripts\python -m pytest`, `npm run typecheck` and `npm test` in `app/`, and `openspec validate add-color-stream --strict` pass; a service run with `MAC_ADDRESS` set empty and scratch directories answers `stream_color` with `no_stream` and exits cleanly.
- [x] 4.3 Try the stream on the real strip with the author: start, a slow fade, stop, then closing the service during a stream. Verify: the author confirms that the strip follows the colors and gets its own color back both times.

## Workflow follow-up

- PR to `main`, then archive the change in its own PR.
- Part 2 as a new change: a capture prototype with processor, graphics card and memory measurements first (limit: 3% of the processor in the smooth mode, 5% in the game mode), then the UI.
