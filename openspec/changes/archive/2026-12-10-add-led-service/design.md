# Design

## Context

Motivation is in `proposal.md`, requirements are in `specs/`. What matters for the approach:

- The current code (`main.py`, `turn_on/`, `turn_off/`) connects to the strip for every command via `BleakClient(...)` inside `async with`. `sync_night_light.log` shows a single power-on taking 5–25 seconds, almost all of it spent connecting.
- Commands known to work on this strip: `7E 04 04 01 00 00 FF 00 EF` (on) and `7E 04 04 00 00 00 FF 00 EF` (off), written without response (`response=False`) to characteristic `0000fff3-...`.
- The Night Light state is read from the binary `Data` value under `HKCU\...\CloudStore\...\bluelightreductionstate`; "on" is detected when byte 23 equals `0x10` or `0x13` (found experimentally).
- The service will run as a child process of Electron, but must also work fully on its own from a terminal so it can be verified before the UI exists.
- Windows 10/11 only; the repo `.venv` runs Python 3.13.

## Goals / Non-Goals

**Goals:**
- A modular structure where pure logic (command encoding, protocol parsing, registry value parsing, rate limiting) can be unit-tested without the strip and without Windows APIs.
- All Windows API calls isolated in two modules (Night Light and system events), so a Windows change is fixed in one place.

**Non-Goals:**
- Persisting app settings between runs (theme, autostart, sync on/off, etc.). Electron will own those and pass them to the service at startup. The only exception is the last strip color and brightness (Decision 9).
- Packaging into an `.exe` (PyInstaller). That belongs to the installer change; here we only avoid anything that would block it (no writes to paths relative to `__file__`).
- Supporting controllers other than ELK-BLEDOM.

## Decisions

### 1. Package structure

```
service/
  __main__.py      # arguments, logging, startup
  app.py           # Service: owns components, dispatches commands, emits events
  protocol.py      # parsing/building JSON lines, error codes
  bledom.py        # pure functions: state -> command bytes
  led.py           # LedConnection: connect, reconnect, send queue, state
  discovery.py     # BLE scan and strip detection
  night_light.py   # registry value parsing + change watcher
  power_events.py  # hidden window for shutdown and sleep messages
  state_store.py   # last color/brightness in state.json (Decision 9)
tests/
```

One `asyncio` loop on the main thread. Helper threads: stdin reader, the hidden window's message loop, and the registry watcher (waiting on Windows events blocks). Threads talk to the loop only through `loop.call_soon_threadsafe` / `asyncio.run_coroutine_threadsafe`.

*Alternative:* several processes (a separate one for Night Light, etc.). Rejected: there must be exactly one connection to the strip, and coordinating processes is harder than threads.

### 2. Protocol: JSON lines over stdin/stdout

- Request: `{"id": 1, "cmd": "set_color", "params": {"r": 255, "g": 0, "b": 0}}`
- Response: `{"id": 1, "ok": true, "result": {...}}` or `{"id": 1, "ok": false, "error": {"code": "invalid_params", "message": "..."}}`
- Event: `{"event": "state", "data": {...}}`; also `ready` (with `protocol: 1`). Logs are not sent as events; they go to stderr and the log file.
- v1 commands: `get_state`, `power` (`{"on": bool}`), `set_color` (`{"r", "g", "b"}`), `set_brightness` (`{"level": 0-100}`), `scan` (`{"seconds": n}`), `set_device` (`{"address": str|null}`), `set_night_light_sync` (`{"enabled": bool}`), `shutdown`.
- When the `id` of a malformed request cannot be recovered, the response carries `"id": null`.
- stdout is written through a single function under a lock, with `flush()` after every line.

*Why not HTTP/WebSocket on localhost:* it needs a port that can be taken or blocked, and any program on the PC could control the strip. With stdin/stdout only the process that started the service can talk to it, and if Electron crashes, stdin closes and the service exits on its own.

*Why not `asyncio.connect_read_pipe` for stdin:* on Windows it is unreliable with both consoles and redirected pipes, while a thread reading `sys.stdin.buffer` behaves the same in both cases.

### 3. BLEDOM command bytes

`bledom.py` contains only pure functions:
- power: the proven commands from Context;
- color: `7E 07 05 03 RR GG BB 10 EF`;
- brightness: `7E 04 01 BR 01 FF FF 00 EF`, where `BR` = 0–100.

The color and brightness formats come from common descriptions of the ELK-BLEDOM protocol. Controller batches differ slightly, so the first implementation task verifies them on the actual strip; any mismatch is fixed in this module only.

### 4. Persistent connection and send queue

`LedConnection` runs a background task that:
1. connects (`BleakClient` with `disconnected_callback`), and on failure waits 2 → 4 → 8 … up to 60 seconds;
2. after a disconnect, goes back to step 1;
3. notifies `app` of every connection state change.

Sending uses "latest value per kind": for each kind (power, color, brightness) only the latest desired value is kept, and a separate writer task sends them at most once every 50 ms. Dragging a slider therefore never builds a backlog of hundreds of commands, and the final value is never lost. Power takes priority over color and brightness.

A client request completes once its value has actually been written to the characteristic; if no connection is established within 15 seconds, it fails with `not_connected`.

*Alternative:* a plain FIFO queue. Rejected: when dragging a slider quickly, the strip would lag seconds behind.

### 5. Night Light: registry notifications instead of polling

`night_light.py` has two parts:
- `parse_night_light(data: bytes) -> bool` — a pure function that ports the existing byte-23 check unchanged and is tested against real value snapshots;
- a watcher thread: `RegNotifyChangeKeyValue` (via `pywin32`) with an event and `WaitForSingleObject` with a 30 s timeout. After each signal or timeout the value is re-read, and if the state changed, `app` receives an event. If subscribing to the key fails, the watcher falls back to polling every 4 seconds, as today.

The "act only on transitions" logic (as in `main.py`) lives in `app`, not in the watcher, so turning sync off does not stop Night Light state updates for the UI.

Startup is the one exception to "transitions only", and it only ever turns the strip **on**. Reason: the service now turns the strip off on every PC shutdown, so without this a PC started in the evening would leave the strip dark until the next evening. Never turning it *off* at startup keeps a strip switched on with the remote untouched. The startup power-on (and the one after waking from sleep) waits up to 120 s instead of the usual 15 s, because Bluetooth is often slow right after Windows boots.

### 6. PC shutdown and sleep: hidden window

Why it fails today: Task Scheduler starts the task from an event log entry, when services (including Bluetooth) are already stopping. Windows asks applications that own windows earlier, with the `WM_QUERYENDSESSION` message, before services are stopped.

`power_events.py`, on its own thread:
- creates a **regular** invisible top-level window (not message-only: `HWND_MESSAGE` windows do not receive `WM_QUERYENDSESSION` or `WM_POWERBROADCAST`);
- calls `SetProcessShutdownParameters(0x3FF, 0)` so Windows notifies the service as early as possible among regular applications, in particular before Electron;
- on `WM_QUERYENDSESSION`: calls `ShutdownBlockReasonCreate(hwnd, "Вимикаю LED-стрічку…")`, asks the loop via `run_coroutine_threadsafe` to turn the strip off with a 4 s timeout, waits for the result, calls `ShutdownBlockReasonDestroy` and returns `TRUE` (allows the shutdown). Shutdown is never cancelled, only briefly delayed;
- on `WM_POWERBROADCAST` / `PBT_APMSUSPEND`: the same power-off with a 2 s timeout;
- on `PBT_APMRESUMEAUTOMATIC`: tells `app` to reconnect and re-check Night Light. The power-on after waking waits up to 120 s, like the one at startup: on the real PC Bluetooth needed ~20 s after waking, and the regular 15 s timeout withdrew the request just before the strip connected. A connection attempt already in progress at wake-up is kept rather than restarted.

With the connection already open, the "off" command is written in milliseconds, so 4 seconds leaves a large margin.

*Alternatives:* (a) return `FALSE` from `WM_QUERYENDSESSION` and call `shutdown` after turning the strip off — shows the user the "apps are preventing shutdown" screen and breaks restart; (b) a Windows service — requires admin rights and has no access to the user's HKCU. Both rejected.

### 7. Logging and configuration

- Log: `RotatingFileHandler` (1 MB × 3 files) at `%LOCALAPPDATA%\LedStrip\logs\service.log` plus stderr. The directory can be overridden with `--log-dir`. Not next to the script, because the packaged `.exe` will not be able to write there. Log messages stay in Ukrainian, like the existing scripts.
- Strip address: `--address XX:XX:...`, otherwise `MAC_ADDRESS` from `.env` at the repo root (as today), otherwise no device.

### 8. Dependencies

`bleak`, `python-dotenv`, `pywin32`; for development `pytest`, `pytest-asyncio`. The root `requirements.txt` is rewritten in UTF-8 with this list. `pywin32` over hand-written `ctypes` because window and registry code becomes half as long and much more readable, and PyInstaller supports it.

### 9. Remembering the last color and brightness

After each color or brightness value is actually written to the strip, `LedConnection` saves `{"color": [r, g, b], "brightness": n}` to `%LOCALAPPDATA%\LedStrip\state.json` (next to the logs, same `--log-dir`-style override via `--data-dir`). The file is written atomically (write to a temp file, then `os.replace`) and at most once per second, so dragging a slider does not hammer the disk. The file is loaded at startup.

On every power-on (client command, Night Light, wake from sleep) the writer sends power, then the remembered color, then brightness. If nothing is remembered, only power is sent.

*Why in the service and not in Electron:* Night Light sync and wake-from-sleep turn the strip on without any UI involved, and the service also runs on its own from a terminal. Keeping this one piece of state next to the code that writes to the strip avoids a round-trip through Electron.

*Why re-send on power-on even though the controller often remembers its color:* the controller loses it when unplugged, and the phone app may have changed it; re-sending is cheap and makes the result predictable.

## Risks / Trade-offs

- [Night Light parsing relies on an undocumented format and may break after a Windows update] → all logic is in one pure function with tests; an unreadable value logs a warning instead of crashing.
- [Color/brightness formats may differ on this controller] → verified on the strip (task 2.2): the formats are correct. During the first run, two of four color commands were ignored (the strip kept the previous color); a rerun worked fully. Cause unknown (possibly the controller right after connecting). Watched during the hardware checks via the "Надіслано ..." log lines; `scripts/diagnose_colors.py` narrows it down if it recurs.
- [Electron, quitting during PC shutdown, closes stdin before the service manages to turn the strip off] → the service is notified earlier thanks to `SetProcessShutdownParameters`; additionally, if a power-off is in progress when stdin closes, the service exits only after it finishes (at most 4 s). Final verification happens in the Electron change.
- [On laptops with Modern Standby sleep works differently and `PBT_APMSUSPEND` may arrive late] → the target is a desktop; on other PCs power-off on sleep is best effort, while power-off on shutdown is required.
- [The service occupies the strip, so the phone app cannot connect] → known behavior; releasing the strip is possible later via `set_device` with `null`.
- [Shutdown delayed by up to 5 s if the strip is unreachable] → bounded by a timeout; shutdown is never cancelled.

## Migration Plan

1. While the service is being developed and tested, the legacy autostart (`sync_night_light.bat` in the Startup folder) must be disabled temporarily, otherwise the old and new processes will fight over the single BLE connection.
2. The legacy scripts stay in the repo unchanged; the `shutdown_pc.bat` shortcut keeps working as a fallback.
3. Rollback: stop the service and put the shortcut back into the Startup folder.
4. The legacy scripts are removed in a separate change once the Electron app fully replaces them.
5. To start from the color the strip uses today, set it once with `set_color` / `set_brightness` after the service is running; from then on it is remembered.
