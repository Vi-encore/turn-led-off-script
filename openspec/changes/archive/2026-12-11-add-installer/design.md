# Design

## Context

- The app runs as `electron.exe app` from the checkout. `index.ts` computes `repoRoot` from `app.getAppPath()` and starts `.venv\Scripts\python.exe -m service` with `cwd` = repo root (`serviceProcess.ts`). A missing interpreter throws, and the supervisor treats that like a crash (restarting, with the message as the reason).
- `package.json` has `name: led-strip-app` and no `productName`. Electron derives `app.getName()`, and from it the `userData` folder (`%APPDATA%\led-strip-app`: settings.json, settings.v1.json) and the single-instance lock, from `productName` if present, else `name`.
- Logs go to `%LOCALAPPDATA%\LedStrip\logs` (app and service); the service keeps state.json in `%LOCALAPPDATA%\LedStrip`. Neither depends on the app's name or install location.
- Autostart (`autostart.ts`) writes a Task Scheduler task `LED Strip autostart (<user>)`. `launchTarget` already distinguishes packaged (`<exe> --hidden`) from development (`electron.exe <app folder> --hidden`), but nothing ever rewrites an existing task.
- The service entry is `service/__main__.py` with package-relative imports and a `main()`; it talks over stdin/stdout and uses bleak (WinRT backend), pywin32 and python-dotenv.
- The repo `.gitignore` (Python template) ignores `build/`, `dist/` and `*.spec`.

## Goals / Non-Goals

**Goals:**
- One command, `npm run dist` in `app/`, builds the service executable and the installer.
- The installed app and the development version share settings, state and logs, and exclude each other.
- The development workflow is unchanged.

**Non-Goals:**
- Code signing, auto-update, GitHub Releases, CI builds.
- A per-machine (all users) installation or a portable build.
- Packaging the diagnostics in `scripts/`.

## Decisions

### 1. Service: PyInstaller, one folder, named `led-service.exe`
- **One folder** (`--onedir`) rather than one file: a one-file exe unpacks itself into a temp folder on every start, which costs seconds right at sign-in, when the strip should come on quickly. One-folder builds are also flagged less by antivirus heuristics.
- **Console subsystem** (not `--windowed`): the service needs real stdin/stdout pipes. The app already spawns it with `windowsHide`, so no console appears.
- **Unique name** `led-service.exe`, so the uninstaller can stop exactly this process by name without touching anything else called `service.exe`.
- **Entry script** `packaging/service_entry.py` imports `service.__main__.main` and calls it, because PyInstaller needs a script, not a package with relative imports.
- **Build script, not a `.spec` file**: `packaging/build_service.py` calls `PyInstaller.__main__.run([...])` with the options (name, onedir, `--collect-submodules` for bleak's WinRT backend and the `winrt` packages, output to `dist/led-service`, work files in `build/pyinstaller`). A `.spec` file would be ignored by the repo's `*.spec` rule; a script is also easier to read. The outputs stay in the ignored `build/` and `dist/`.
- Alternative considered: Nuitka (compiles to C, faster start) → much longer builds and a C compiler on the PC; not worth it before start-up time is measured to be a problem.

### 2. Installer: electron-builder with NSIS, per user
- `electron-builder` (dev dependency) with `nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: false, createStartMenuShortcut: true, shortcutName: "LED Strip" }`, `appId: "com.vi-encore.led-strip"`, `productName: "LED Strip"` set **in the builder configuration only**, `artifactName: "LED Strip Setup ${version}.exe"`.
- `extraResources` copies `../dist/led-service` to `resources/led-service`, so the service lives at `process.resourcesPath\led-service\led-service.exe`, outside `app.asar` (an exe cannot run from inside an asar archive).
- `directories.buildResources: "resources"` (not the default `build/`, which the repo ignores); the icon is `app/resources/icon.ico`, committed.
- `npm run dist` = build the service (`../.venv/Scripts/python.exe ../packaging/build_service.py`), `electron-vite build`, `electron-builder --win nsis`. Output in `app/dist/` (ignored).
- Alternative considered: Squirrel.Windows (Electron Forge default) → installs silently into `%LOCALAPPDATA%\<name>` with version folders and a stub exe, harder to point a scheduled task at a stable path; NSIS gives a fixed exe path.

### 3. One identity for both versions: pin `userData`
- Before anything uses it (top of `index.ts`, before `requestSingleInstanceLock`), call `app.setPath('userData', join(app.getPath('appData'), 'led-strip-app'))`. The settings folder and the single-instance lock are then the same whatever `productName` electron-builder writes into the packaged `package.json`.
- An explicit `--user-data-dir` on the command line wins over the pin. Isolated test runs (scratch settings, fake strips) depend on it, and they must never share the lock or settings with the user's running app.
- `app.setAppUserModelId('com.vi-encore.led-strip')` in both versions, matching the shortcut, so the taskbar shows the name and icon from the Start menu shortcut and notifications are attributed to "LED Strip".
- The window icon is set from the same `icon.ico` (`BrowserWindow` `icon`), so the development version shows it too.
- Alternative considered: keep the name in `app.setName()` → also renames things Electron derives from the name (crash dumps, default log path); pinning just `userData` is narrower.

### 4. Choosing the service program
- `serviceProcess.ts` gets `resolveService({ isPackaged, resourcesPath, repoRoot, env })` returning `{ command, args, cwd }`:
  - packaged: `resources\led-service\led-service.exe`, no extra args, `cwd` = its folder;
  - development: as today (`LED_SERVICE_PYTHON` or `.venv` python, `-m service`, `cwd` = repo root).
- A missing program throws the same readable error ("Service not found at …"), so the window shows it as the restart reason.
- In the packaged app the first-format migration gets no `.env` reader (there is no repo); `readEnvAddress` stays for development.

### 5. Autostart: re-point only from the installed app
- At start, the packaged app calls `autostart.adopt()`, except when started with `--user-data-dir` (a test run must not take over the user's real startup task): if the task exists and its `<Command>` is not this exe, re-create it with this exe's target, keeping its enabled/disabled state. Development never calls `adopt()`.
- `set(true)` in development keeps an existing task's command when it points at an installed `LED Strip.exe` that exists, only enabling it, so turning the switch on in the dev window does not steal the entry.
- The command is read from the task XML that `refresh()` already queries.

### 6. Uninstall
- `resources/installer.nsh` with `customUnInstall`: `taskkill /IM led-service.exe /F` (the app itself is closed by electron-builder's running-app check) and `schtasks /Delete /TN "LED Strip autostart ($USERNAME)" /F`, with the user name from `%USERNAME%`, matching `taskName()`.
- `deleteAppDataOnUninstall: false` (the default): settings in `%APPDATA%\led-strip-app` and data in `%LOCALAPPDATA%\LedStrip` stay.

### 7. Icon generated from the tray drawing
- A script (`npm run icon`) renders the bulb with `drawIcon` from `trayIcon.ts` at 16, 24, 32, 48, 64, 128 and 256 px, with a warm fill and a dark outline that reads on light and dark backgrounds, and writes them as PNG entries into one `.ico`. The `.ico` is committed, so builds do not depend on running the script.
- Alternative considered: a hand-drawn icon → nothing to draw it with here, and the app would no longer match the tray.

## Risks / Trade-offs

- [PyInstaller misses a WinRT module that bleak loads dynamically → the service starts but cannot scan or connect] → collect bleak's and winrt's submodules explicitly; check the built `led-service.exe` from a folder outside the repo with a PATH without Python: `ready`, `scan`, and connecting to the real strip.
- [Antivirus flags the unsigned PyInstaller exe] → one-folder build; if it happens, document adding an exclusion. Signing is out of scope.
- [SmartScreen warning on first run] → documented in the README.
- [Development version and installed copy both installed, user confused which one runs] → the single-instance lock shows the running one; the tray tooltip and window title are the same, so the README says how to tell (`npm run dev` prints to its console).
- [Uninstalling while the service is mid-write to state.json] → the state file is written atomically (temp + rename), so a kill leaves the old or new file.
- [Installer size ~100–150 MB] → accepted; Electron alone is most of it.

## Migration Plan

1. Build the installer (`npm run dist`).
2. Quit the development app from the tray, run the installer, start "LED Strip" from the Start menu once: it adopts the startup task.
3. Rollback: uninstall from Settings → Apps; in the development app turn "start with Windows" off and on to point the task back at the checkout.
