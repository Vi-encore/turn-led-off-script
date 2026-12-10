# Design

## Context

- The service (`service/`, archived change `add-led-service`) speaks JSON lines over stdin/stdout, protocol v1.
  - **Commands:** `get_state`, `power`, `set_color`, `set_brightness`, `scan`, `set_device`, `set_night_light_sync`, `shutdown`.
  - **Events:** `ready` `{protocol}` and `state` `{address, connection, power, color, brightness, night_light: {active, sync}}`.
- The service is run as `python -m service` from the repo root, using the repo's `.venv` (Python 3.13). It ends on stdin EOF and handles PC shutdown and sleep itself, through its own hidden window.
- It does not persist the strip address or the sync flag. The address comes from `--address` or `.env`, and sync always starts enabled.
- It coalesces rapid color/brightness requests (latest value wins, at most one write every 50 ms). So the UI may send freely while the user drags.
- Node 24 / npm 11 are installed. The author knows JS and React.

## Goals / Non-Goals

**Goals:**
- A dev-runnable app (`npm run dev` in `app/`) that fully replaces the terminal for everyday control.
- A main-process service client that is unit-testable without Python or Bluetooth.
- A structure that tray, autostart and theming can be added to without rework.

**Non-Goals:**
- Packaging or bundling Python. The dev setup uses the repo `.venv`, and packaging is its own change.
- Making the service the owner of app settings.
- Polished visual design. The layout is minimal and clean, and the theming system comes later.

## Decisions

### 1. Separate `app/` package next to the Python code
The Electron app gets its own `package.json` under `app/`, keeping Node tooling out of the Python root. The app finds the repo root as `app/..` in development.
*Alternative:* `package.json` at the repo root. It mixes two toolchains in one folder, and `pytest`/`node_modules` scanning gets noisy.

### 2. electron-vite + React + TypeScript
`electron-vite` builds the three Electron targets (main, preload, renderer) with one config and gives hot reload for the renderer. TypeScript is used because one protocol is shared by three processes: a single `shared/protocol.ts` with the message and state types lets the compiler catch a wrong command name or param shape in any of them. The code stays close to plain JS (no advanced type tricks), so it remains readable for a JS developer.
*Alternatives:* Electron Forge with the Vite plugin, which adds more ceremony for packaging we don't need yet. Plain JS, which loses the shared contract checks across processes.

### 3. The main process owns the service
`child_process.spawn(python, ['-m', 'service', ...args], {cwd: repoRoot, stdio: 'pipe', windowsHide: true})`.
- It uses `python.exe`, not `pythonw.exe`, because pythonw has no stdio and the service would go standalone.
- The interpreter is `<repo>/.venv/Scripts/python.exe`, which the `LED_SERVICE_PYTHON` environment variable can override.
- The renderer never sees the process. A child process must live where Node is available, and the main process lives as long as the app does, while windows (and later the tray popup) come and go.
*Alternative:* `utilityProcess`. It only runs Node scripts, not Python.

### 4. ServiceClient and Supervisor split
- **`LineDecoder`** splits the stdout byte stream into lines, handling partial chunks and UTF-8.
- **`ServiceClient`** handles one process lifetime:
  - waits for `ready` and checks the protocol version;
  - keeps a `pending` map of `id` → `{resolve, reject, timer}`;
  - emits `state` events;
  - on exit, rejects everything pending.
- **`Supervisor`** handles many lifetimes:
  - spawns a client and restarts it with backoff 1→2→4…→30 s, resetting after 60 s of uptime;
  - exposes a single `status` (`starting | ready | restarting | failed | stopped`) plus the last error;
  - on `stop()`, sends `shutdown`, waits 3 s, then kills.
- Both take a `spawn` function and a clock as parameters. Tests then drive them with a fake process built from `PassThrough` streams and Vitest fake timers.

### 5. Narrow, typed IPC through a sandboxed preload
- **Window settings:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a strict CSP in `index.html`.
- **Preload:** it exposes `window.led` with one function per operation (`getState`, `setPower`, `setColor`, `setBrightness`, `scan`, `setDevice`, `setNightLightSync`) and subscriptions (`onState`, `onServiceStatus`) that return an unsubscribe function.
- **Main side:** each operation is its own `ipcMain.handle('led:<op>')` that validates its arguments before building the protocol request.
- **Why not a generic "send any command" channel:** the renderer can then never send `shutdown` or a malformed request, even from a bug or injected content.
- **Errors:** they cross IPC as `{code, message}`. Electron strips custom error classes, so the preload rethrows them as plain `Error` objects with a `code` property.

### 6. Settings stored by the app
`settings.json` in `app.getPath('userData')` holds `{address: string|null, nightLightSync: boolean}`. It is written atomically (temp file + rename) and read once at startup.
- **Startup flags:** `--address` when an address is set, and the new `--no-night-light-sync` when sync is off.
- **Runtime changes:** a change from the window sends `set_device` / `set_night_light_sync` and saves the settings, so the next start, or a restart after a crash, uses the same values.
- **Remembered address:** the app passes it explicitly, which overrides `.env`. With no remembered address the app passes nothing, so `.env` still works for the existing setup.
*Alternative:* the service persists these in `state.json`. That is also reasonable, but it would make the service the owner of user settings, and later app-only settings (theme, autostart) would live elsewhere anyway. One settings owner is simpler.

### 7. Live color/brightness while dragging
The renderer keeps a local "dragging value" and sends it through a trailing throttle (about 60 ms, always sending the final value). It ignores incoming `state` values for that control until 500 ms after the drag ends, so the picker does not jump back to an older value still in flight. The service already coalesces, so a few extra requests are harmless.
*Alternative:* sending only on release. It is simpler, but the spec asks for live feedback.

### 8. One app instance
`app.requestSingleInstanceLock()`: a second launch focuses the existing window and exits. Two instances would mean two services fighting over the strip's single BLE connection.

### 9. Quitting and PC shutdown
- **Quitting:** on `before-quit` the app prevents the default, awaits `supervisor.stop()`, then calls `app.exit()`.
- **PC shutdown:** it comes in two steps, and the app reacts to both.
  1. `query-session-end` (WM_QUERYENDSESSION): the service gets it first, because it raised its shutdown priority, and switches the strip off. Windows may terminate it right after. Hardware testing showed exactly that: the service was gone before Electron's `session-end` arrived, and the supervisor tried to restart it in the middle of the shutdown. So on `query-session-end` the app pauses restarts and cancels a scheduled one. If no `session-end` follows within 60 s (the shutdown was cancelled), restarts resume and a dead service is started again.
  2. `session-end` (WM_ENDSESSION): the app closes the service's stdin and skips the 3 s kill. If the service is still alive, its `close()` waits for the in-flight power-off.
  3. **The second hardware test showed both events can come too late.** A service started by Electron is a console program (with a hidden console), and Windows terminates console programs with `CTRL_SHUTDOWN_EVENT` about 15 ms after `WM_QUERYENDSESSION`, while Electron had not yet logged `query-session-end`. So there are two more safeguards:
     - the service registers a console control handler that switches the strip off before returning;
     - the supervisor recognizes the exit codes Windows uses for such terminations (0x40010004, 0xC000013A) and waits 60 s before restarting, instead of restarting at once.

### 10. Connect without scanning (found in hardware testing)
bleak on Windows normally scans for the strip's advertisement and then connects. On this PC's Realtek Wi-Fi/Bluetooth combo adapter, the scan hears few or no advertisements while Bluetooth headphones are connected. The service then logged "Device ... was not found" for minutes, even though a direct connection by address worked.
- **Measured:** with headphones connected and paused, a scan missed the strip, while a direct connect took 3-12 s. While audio is *playing*, even a direct connect times out. That is a radio coexistence limit of the adapter, which software cannot fix. An existing connection survives audio playback.
- **Change:** the service now passes bleak a `BLEDevice` built from the address, which skips the scan (`service/direct_client.py`). When Windows has never seen that address, bleak raises `BleakDeviceNotFoundError`, and the client falls back to the usual scan-and-connect.
- This touches the service, not only the app. It is a connection detail behind the existing led-control requirements, so no spec change is needed.

### 11. Logging
The main process writes its own log lines, and forwards the service's stderr, to `%LOCALAPPDATA%\LedStrip\logs\app.log` (rotated at 1 MB, 2 old files), and also to the console in dev. No logging dependency: a ~40-line helper is enough.

### 12. Testing approach
- **Vitest (Node environment) for the main-process modules:** LineDecoder, ServiceClient, Supervisor (backoff, reset, stop/kill), settings store, IPC argument validation.
- **Integration test:** it spawns the real service from `.venv` with a fake address and `--no-power-events --data-dir <tmp>`, and checks `ready` → `get_state` → `shutdown`. It is skipped when `.venv` is missing.
- **Vitest + jsdom + Testing Library for the renderer:** status label mapping, disabled controls when not connected, the throttle and drag-hold logic.
- **pytest** for the new service flag.
- **Manual checks** on hardware for live dragging and PC shutdown.

## Risks / Trade-offs

- [The window closes and everything stops: no sync and no switch-off at PC shutdown] → documented in the proposal. The tray change is the next one, and until then the README says to keep the app minimized.
- [Electron quits before the service gets `WM_QUERYENDSESSION`] → Windows sends the query to all apps before ending sessions, and the service has higher shutdown priority. This is verified on hardware in tasks. If the check fails, the fix belongs in the app: on `session-end`, ask the service to switch the strip off before quitting.
- [The `.venv` path is hard-wired for dev] → the `LED_SERVICE_PYTHON` override, and a clear "service failed: python not found at …" status in the window.
- [Electron strips error details across IPC] → errors are serialized as `{code, message}` (Decision 5).
- [A crash loop that floods the log] → the backoff caps restarts at once every 30 s.
