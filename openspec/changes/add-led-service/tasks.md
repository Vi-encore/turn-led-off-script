# Tasks

## 1. Setup

- [x] 1.1 Rewrite `requirements.txt` in UTF-8 (`bleak`, `python-dotenv`, `pywin32`) and add `requirements-dev.txt` (`pytest`, `pytest-asyncio`); verify that `.venv\Scripts\pip install -r requirements-dev.txt -r requirements.txt` succeeds
- [x] 1.2 Create the `service/` skeleton (empty modules from design.md, `__init__.py`) and `tests/`; verify that `.venv\Scripts\python -m pytest` runs (0 tests, no import errors)

## 2. BLEDOM commands

- [x] 2.1 Implement `bledom.py` (power, color, brightness, range checks) with unit tests for exact bytes and range errors; verify that `pytest tests/test_bledom.py` passes
- [x] 2.2 Write a one-off script `scripts/try_commands.py` that connects to the strip and sends red, green, blue and brightness 100 → 20 → 100 in turn; verify visually on the strip and, if the formats do not match, fix `bledom.py` together with its tests

## 3. Protocol

- [x] 3.1 Implement `protocol.py`: request line parsing, building responses, errors and events, error codes from the specs; verify with tests for a valid request, an unknown command, malformed JSON and a request without `id`
- [x] 3.2 Implement the stdin reader thread and stdout writes under a lock with `flush()`; verify with a test that concurrent writes do not interleave lines

## 4. Strip connection

- [x] 4.1 Implement the connect loop in `led.py` with a 2–60 s increasing delay and connection state events; verify with a unit test using a fake client that fails twice and then connects (delays patched)
- [x] 4.2 Implement "latest value per kind" and the writer with a 50 ms interval and power priority; verify with a test that 50 brightness values within 0.5 s produce at most 10 writes and the last write carries the last value
- [x] 4.3 Implement waiting up to 15 s for a connection per request and the `not_connected` error; verify with a test using a fake client that never connects (time patched)
- [x] 4.4 Keep the known state (power, color, brightness, connection) and emit a `state` event on every change; verify with a test over a sequence of commands
- [x] 4.5 Persist the last written color and brightness to `state.json` (atomic write, at most once per second, `--data-dir` override), load it at startup and re-apply color and brightness after every power-on; verify with tests: power-on sends power → color → brightness, power-on with nothing remembered sends only power, a corrupted file is treated as empty with a warning, and state survives a restart (temp directory)

## 5. Service and commands

- [x] 5.1 Implement `app.py` handling `get_state`, `power`, `set_color`, `set_brightness`, `set_device`, `shutdown`, and `__main__.py` with `--address`, `--log-dir`, `--data-dir` and `.env` loading; verify with dispatch tests (fake connection), including `no_device` without an address
- [x] 5.2 Set up logging (1 MB × 3 rotation, `%LOCALAPPDATA%\LedStrip\logs`, stderr) and the `ready` event with `protocol: 1`; verify by running `.venv\Scripts\python -m service` that the first line is `ready` and the log file appears
- [x] 5.3 Exit on `shutdown` and on stdin close (waiting for an in-progress strip power-off); verify from a terminal that Ctrl+Z, Enter ends the process within 3 s
- [x] 5.4 Hardware check from a terminal: manually send `power`, `set_color`, `set_brightness`, `get_state`; confirm that after the first connection commands execute in under a second, and that after unplugging and re-plugging the strip the service reconnects on its own

## 6. Device discovery

- [x] 6.1 Implement `discovery.py` and the `scan` command (5 s default, 30 s max, strip flagging, sorting, `bluetooth_unavailable` error); verify with a unit test for sorting and flagging on a fake list, and manually with `scan` near the strip

## 7. Night Light sync

- [x] 7.1 Move the byte-23 check into `parse_night_light()` with tests for "on" values (`0x10`, `0x13`), "off", a too-short value and empty data; verify that `pytest tests/test_night_light.py` passes
- [x] 7.2 Implement the watcher (`RegNotifyChangeKeyValue`, 30 s timeout, 4 s polling fallback) and the "act only on transitions" logic in `app.py` together with the `set_night_light_sync` command; verify with a transition test in `app` (fake watcher, including the initial state and disabled sync)
- [x] 7.3 PC check: toggle Night Light manually in Windows settings; the strip must change state within 5 seconds with the remembered color and brightness, and the client must receive an event with the Night Light state
- [x] 7.4 Startup behavior: turn the strip on at startup when sync is enabled and Night Light is active (120 s connection wait), never turn it off at startup; verify with tests for an evening start (power then remembered color/brightness), a daytime start and disabled sync (nothing sent), and a slow connection at boot
- [x] 7.5 PC check: with Night Light active and the strip off, start the service (`pythonw -m service`); the strip must turn on with the remembered color. Repeat during the day with the strip on from the remote: it must stay on

## 8. PC shutdown and sleep

- [x] 8.1 Implement `power_events.py`: a hidden top-level window, `SetProcessShutdownParameters(0x3FF, 0)`, handling `WM_QUERYENDSESSION` (delay reason, power-off with a 4 s timeout, return `TRUE`) and `WM_POWERBROADCAST` (sleep: power-off with a 2 s timeout; wake: reconnect and re-check Night Light); verify that the service starts without errors and the log has an entry about the window being created
- [x] 8.2 Shutdown check on the PC: start the service with `pythonw -m service`, turn the strip on, shut the PC down from Start; the strip must turn off, and after the PC is back on the log must contain entries for the shutdown signal and a successful command send. Repeat for restart
- [ ] 8.3 Sleep check on the PC: put the PC to sleep with the strip on (strip turns off), wake it in the evening with Night Light active (strip turns on) and during the day (stays off)

## 9. Documentation

- [x] 9.1 Add a service section to the README: how to run `python -m service`, JSON command examples, where the log and `state.json` live, and that the legacy autostart must be disabled during testing; verify that the README examples work when pasted into a terminal as-is

## Workflow follow-up

- After the PC checks pass, archive the change (`/opsx:archive`) so the specs move into `openspec/specs/`.
- Next change: Electron + React skeleton that starts this service.
