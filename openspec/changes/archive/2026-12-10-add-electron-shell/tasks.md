# Tasks

## 1. Service startup flag

- [x] 1.1 Add `--no-night-light-sync` to `service/__main__.py` and pass it as `sync_enabled=False`; verify with a pytest that parses the flag and with a test showing that a service started with sync disabled while Night Light is active sends no power command at start
- [x] 1.2 Document the flag in README's LED Service section and in `docs/service/walkthrough.md`; verify `python -m service --help` lists it
- [x] 1.3 Connect to the strip by address without scanning first, falling back to scan-and-connect for a device Windows has never seen (found in hardware testing: with Bluetooth headphones connected, the Realtek adapter's scan misses the strip); verify with `tests/test_direct_client.py` and by the service connecting in seconds with headphones connected
- [x] 1.4 Handle the console shutdown signal in the service (`SetConsoleCtrlHandler`: switch the strip off before returning), since a service started by Electron is a console program that Windows terminates ~15 ms after WM_QUERYENDSESSION; verify the service still starts and stops cleanly, and on a real PC restart

## 2. App scaffold

- [x] 2.1 Create `app/` with electron-vite + React + TypeScript (main, preload, renderer, `shared/`), plus Vitest; verify `npm install`, `npm run typecheck` and `npm test` (empty suite) succeed
- [x] 2.2 Configure the window securely (contextIsolation, sandbox, no nodeIntegration, CSP) and single-instance lock; verify `npm run dev` opens an empty window, and a second `npm run dev` focuses it instead of opening another
- [x] 2.3 Add `app/` build output and `node_modules` to `.gitignore`; verify `git status` shows no generated files after a build

## 3. Protocol types and line decoding

- [x] 3.1 Write `shared/protocol.ts` (requests, responses, events, `LedState`, error codes) matching the service; verify by typecheck and by a test comparing a real `state` sample from the service
- [x] 3.2 Implement `LineDecoder` (chunk splitting, CRLF, UTF-8 split across chunks, invalid JSON reported, not thrown); verify with unit tests

## 4. Service client and supervisor

- [x] 4.1 Implement `ServiceClient` (ready handshake + version check, id matching, per-request timeouts, state events, reject pending on exit); verify with unit tests on a fake process (out-of-order responses, timeout then late response ignored, garbage line, unsupported protocol)
- [x] 4.2 Implement `Supervisor` (spawn args from settings, status changes, backoff 1→30 s with reset after 60 s uptime, stop = shutdown → wait 3 s → kill, skip kill during session end); verify with fake-timer unit tests
- [x] 4.3 Implement the settings store (`settings.json` in userData, defaults, atomic write, broken file → defaults); verify with unit tests in a temp dir
- [x] 4.4 Add the integration test spawning the real service from `.venv` (fake address, `--no-power-events`, temp data dir): ready → get_state → shutdown, and the process exits; verify it passes locally and is skipped without `.venv`
- [x] 4.5 Implement the app log (`%LOCALAPPDATA%\LedStrip\logs\app.log`, 1 MB rotation, service stderr forwarded); verify with a unit test for rotation and by seeing service lines in the file after `npm run dev`
- [x] 4.6 Pause service restarts on `query-session-end` and resume them if the session does not end within 60 s; verify with Supervisor unit tests (no restart after pause, scheduled restart cancelled, resume restarts a dead service)
- [x] 4.7 Treat exit codes 0x40010004 / 0xC000013A (terminated by Windows) as a likely session end: restart only after 60 s and do not count it as a crash; verify with Supervisor unit tests

## 5. IPC bridge

- [x] 5.1 Register `ipcMain.handle('led:<op>')` handlers with argument validation, persisting address/sync on change, and broadcast `state`/service status to windows; verify with unit tests for validation and settings updates
- [x] 5.2 Write the preload exposing typed `window.led` (operations, `onState`/`onServiceStatus` with unsubscribe, errors rethrown with `code`); verify in dev tools that `window.led` exists and `require`/`process` are undefined

## 6. Main window UI

- [x] 6.1 Build state handling in the renderer (initial `getState`, subscriptions, status derivation); verify with tests for each status label
- [x] 6.2 Build the status header and power toggle, disabled when not connected; verify with component tests and on hardware
- [x] 6.3 Build color picker and brightness slider with throttled live sending and drag-hold; verify with unit tests for the throttle/hold logic and by dragging on hardware
- [x] 6.4 Build the Night Light row (active indicator + sync toggle) and the device section (scan, list with likely strips first, choose, nothing-found state); verify with component tests and a real scan
- [x] 6.5 Add auto-dismissing error messages for failed commands; verify with a component test that a `not_connected` failure shows a message and the toggle returns to the real state
- [x] 6.6 Apply a minimal clean layout (system font, spacing, follows OS light/dark via `prefers-color-scheme` only); verify visually in both OS themes

## 7. Documentation

- [x] 7.1 Write `docs/app/walkthrough.md` explaining the app's structure and why each Electron API/pattern was chosen (process model, preload/contextBridge, IPC handlers, supervisor, settings, throttling); verify every section links to the file it describes
- [x] 7.2 Add an "Electron app" section to README (prerequisites, `npm install`, `npm run dev`, `npm test`, `LED_SERVICE_PYTHON`, the window-must-stay-open caveat); verify the steps work from a clean clone of `app/`

## 8. End-to-end checks on hardware

- [x] 8.1 With the app running: power, color, brightness and sync all work, and state changes made by Night Light appear in the window; verify by hand
- [x] 8.2 Kill the service process from Task Manager; verify the window shows restarting and recovers by itself
- [x] 8.3 Close the app; verify no python service process remains in Task Manager
- [x] 8.4 Shut down the PC with the app running; verify the strip turns off before power-off, the service log shows the shutdown entries, and app.log shows no restart attempt after "pausing service restarts"

## Workflow follow-up

- Archive the change after the hardware checks pass.
- Next change: tray icon with close-to-tray and autostart, which removes the "window must stay open" caveat.
