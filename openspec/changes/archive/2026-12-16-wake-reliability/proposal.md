# Proposal

## Why

After the PC wakes from sleep, the strip sometimes stays off even though the app shows it connected and on, and commands then reach it with a delay of seconds for a while. The service log of 2026-12-14 shows the pattern: the connection attempt that started just before sleep finished only after waking ("connected in 4816.6 s"), every command was logged as sent within milliseconds, yet the strip lagged or ignored them; reconnecting by hand returned the same link ("connected in 0.0 s"). The BLEDOM controller never acknowledges writes, so the service cannot see this on its own, and today's log has no information about the Bluetooth link to confirm the cause.

## What Changes

- Log the BLE connection parameters (interval, latency, supervision timeout) after every connection and whenever Windows changes them, so the next bad wake can be diagnosed from the log.
- On wake, cancel a connection attempt that started before sleep and start a fresh one, instead of waiting for the stale attempt to finish.
- After every connection, ask Windows for throughput-optimized connection parameters (short interval) so commands reach the strip without queueing delay. Failure to apply them is logged and otherwise ignored.
- When the service turns a strip on after waking, send "power on" a second time a few seconds after the first successful write, so a write lost on a still-settling link does not leave the strip dark. Manual commands are not repeated.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `led-control`: the persistent connection requests throughput-optimized parameters and logs the connection parameters.
- `power-events`: restoring after sleep starts a fresh connection (abandoning an attempt from before sleep) and repeats the wake-up "power on" once.

## Impact

- `service/led.py`: cancellable connection attempt on resume, a hook after connecting for parameters and logging, repeat of the wake power-on.
- `service/app.py`: `on_resume` uses the new fresh-connect call and the repeated power-on.
- New small module for the WinRT connection-parameter calls (reached through bleak's backend, a private attribute, guarded so a bleak update degrades to "not available" instead of failing).
- Tests in `tests/test_led.py` and `tests/test_app.py`; `docs/service/walkthrough.md`.
- No protocol, app (Electron) or settings changes. Requires Windows 11 for the parameter request; on Windows 10 the request is skipped and logged.
