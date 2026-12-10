# Tasks

## 1. Service executable

- [x] 1.1 `packaging/service_entry.py` and `packaging/build_service.py` (PyInstaller one-folder `led-service.exe`, bleak WinRT and `winrt` submodules collected, output `dist/led-service`, work files `build/pyinstaller`); add `pyinstaller` to `requirements-dev.txt`; verify by building and running `dist/led-service/led-service.exe --no-power-events --data-dir <scratch> --log-dir <scratch>` from a folder outside the repo with Python removed from PATH: `ready` with protocol 2, `configure` with a released fake strip, `scan` returns devices, `shutdown` exits with code 0
- [x] 1.2 Check the built service against the real strip with the user's app closed (the strip takes one connection): `configure` with the real address connects, `power`/`set_color` act, `identify` blinks; note start-up time to `ready` in the walkthrough

## 2. App: identity, service choice, autostart

- [x] 2.1 Pin `userData` to `%APPDATA%\led-strip-app` before the single-instance lock unless `--user-data-dir` is given, set the AppUserModelId `com.vi-encore.led-strip`; verify with a unit test of the path helper (pinned by default, command line wins)
- [x] 2.2 `resolveService` in `serviceProcess.ts` (packaged: `resources\led-service\led-service.exe`, cwd its folder; development: as today), readable "Service not found at …" error; no `.env` reader in the packaged app; verify with unit tests for both cases and the missing program
- [x] 2.3 Autostart: `adopt()` re-points an existing task to the packaged exe keeping enabled/disabled, called only when packaged and not started with `--user-data-dir`; development `set(true)` keeps a task that points at an existing installed `LED Strip.exe`; verify with unit tests on the fake `schtasks` (task from the checkout adopted, task already pointing here untouched, disabled task stays disabled, dev does not steal)
- [x] 2.4 Update `docs/app/walkthrough.md` (pinned identity, service choice, adoption of the startup task); verify links

## 3. Icon and installer

- [x] 3.1 Icon script (`npm run icon`): render the bulb with `drawIcon` at 16–256 px with a fixed warm fill and dark outline into `app/resources/icon.ico` (PNG entries), commit the file, use it as the window icon; verify with a unit test that the ICO header lists all sizes and each entry decodes, and by looking at the 256 px image
- [x] 3.2 electron-builder configuration (appId, productName "LED Strip", NSIS per-user, Start menu shortcut, `artifactName`, `buildResources: resources`, `extraResources` for `dist/led-service`) and `npm run dist`; `app/dist` ignored; verify that `npm run dist` produces `LED Strip Setup 0.1.0.exe` and that the unpacked app contains `resources/led-service/led-service.exe`
- [x] 3.3 `resources/installer.nsh` `customUnInstall`: stop `led-service.exe`, delete the startup task for `%USERNAME%`; verify by reading the generated NSIS script and in the install test (4.2)
- [x] 3.4 Unpacked smoke test without installing: run `app/dist/win-unpacked/LED Strip.exe` with a scratch `--user-data-dir`, scratch `LOCALAPPDATA` and released fake strips: service starts from resources, window and tray work, the startup task is not touched (autostart off in the scratch run), no process left after quit

## 4. Documentation and the real install

- [x] 4.1 README: installing (SmartScreen "More info" → "Run anyway"), what stays after uninstalling, building the installer (`npm run dist`), development vs installed copy; verify the commands by running them
- [x] 4.2 With the user: quit the development app, install, start from the Start menu: strips, groups and settings are the same, the startup task points at the installed exe, taskbar shows "LED Strip" with the bulb; starting the dev version shows the installed window instead; sign out and in: the installed app starts in the tray; uninstall removes the task and keeps settings; reinstall restores the strips

## Workflow follow-up

- Archive the change once the user has checked the installed app on the real strip.
