# Proposal

## Why

The app only runs from the development checkout: the tray app is `electron.exe app` on the last `npm run build`, and it starts the service with the repo's `.venv` Python. Autostart therefore depends on the repo folder, on Python being installed, and on remembering to rebuild after every change. A per-user Windows installer makes the app a normal program that works on its own, also on a PC without Python, Node.js or the repo.

## What Changes

- A build command produces one installer, `LED Strip Setup <version>.exe`. It installs for the current user, without administrator rights, adds a Start menu shortcut and can be uninstalled from Windows Settings → Apps.
- The installed app contains the LED service as its own executable. Python, the repo and `.venv` are not needed on the PC.
- The app is shown as "LED Strip" (window title, Start menu, Apps list, taskbar). Internally it keeps its current identity, so the settings in `%APPDATA%\led-strip-app`, the logs in `%LOCALAPPDATA%\LedStrip` and the remembered colors carry over from the development version, and the installed app and the development version never run at the same time.
- The app gets its own icon (the tray light bulb) for the exe, the installer, the shortcut and the window.
- Start with Windows: when the installed app starts and the startup task points at another copy of the app (the development checkout), it points the task at itself. The development version never takes the task over from an installed copy.
- Uninstalling removes the startup task, so Windows does not try to start a missing program. Settings, remembered colors and logs stay, so a reinstall picks up where it left off.
- Not in this change: code signing (Windows SmartScreen warns on the first run; the README explains how to continue), automatic updates and publishing on GitHub Releases.
- Development mode (`npm run dev`, `npm run build`, `npm test`) keeps working as now with the repo `.venv`.

## Capabilities

### New Capabilities
- `installation`: building the installer, installing and uninstalling for the current user, what the installed app contains and needs, the app's name and icon, and how an installed copy and the development version coexist.

### Modified Capabilities
- `service-host`: the installed app starts its bundled service executable instead of Python from the repo.
- `tray`: "Start with Windows" points the startup task at the installed copy instead of the development checkout.

## Impact

- `app/`: electron-builder configuration and a `dist` script; the main process chooses between the bundled service and `.venv` Python (`serviceProcess.ts`, `index.ts`); autostart re-points the task (`autostart.ts`); an icon file generated from the tray drawing (`trayIcon.ts`); `productName` "LED Strip".
- `service/`: a PyInstaller spec that builds `service.exe` (one folder); the service already keeps its data in `%LOCALAPPDATA%` and needs no changes in behavior.
- New build dependencies: `electron-builder` (npm, dev only) and `pyinstaller` (`requirements-dev.txt`).
- Docs: README (install, SmartScreen, uninstall, building the installer) and a new walkthrough section on packaging.
- Size: the installer is about 120 MB and the installed app about 335 MB, mostly Chromium inside Electron; Chromium's translations are limited to the app's two languages.
