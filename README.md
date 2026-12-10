# Windows BLE LED Strip Automator

This repository contains Python scripts for controlling a Bluetooth Low Energy (BLE) LED strip, commonly based on the ELK-BLEDOM controller. The project can synchronize the LED strip with the Windows Night Light state and turn it off automatically when needed.

## What it does

- A Python service (`service/`) keeps one Bluetooth connection to the strip open, follows Windows Night Light, remembers the last color and brightness, and turns the strip off when the PC shuts down or sleeps.
- An Electron + React app (`app/`) starts the service and gives it a window and a tray icon in Ukrainian or English.
- `scripts/` holds hardware diagnostics (see [Diagnostics](#-diagnostics)).

The first version of this project was a set of separate scripts (`main.py`, `turn_on/`, `turn_off/`, `red_light_check/`, `find_mac.py`) started from `.bat` files. The service and the app replace them; they are still on the `main` branch history.

## Prerequisites

- Windows 10 or 11.
- Python 3.13 (the version it is tested with), Node.js 22+ and npm.
- A Bluetooth adapter and a compatible BLE LED strip (ELK-BLEDOM controller).

## Setup

1. Clone the repository:

   ```bash
   git clone https://github.com/Vi-encore/turn-led-off-script.git
   cd turn-led-off-script
   ```

2. Create the virtual environment for the service:

   ```bash
   python -m venv .venv
   .venv\Scripts\pip install -r requirements.txt -r requirements-dev.txt
   ```

3. Optional: copy `.env.example` to `.env` and put your strip's address there (`MAC_ADDRESS=XX:XX:XX:XX:XX:XX`). The app can also find the strip itself and remembers the one you pick.

## 🧩 LED Service (new, branch `feat/electron-app`)

The `service/` package is one long-running process. It keeps the Bluetooth connection open (commands take milliseconds instead of 5–25 s), syncs with Night Light, remembers the last color and brightness, and turns the strip off on PC shutdown and sleep. The Electron app talks to it over stdin/stdout.

### Install and test

```bash
.venv\Scripts\pip install -r requirements.txt -r requirements-dev.txt
.venv\Scripts\python -m pytest
```

### Run

```bash
.venv\Scripts\python -m service
```

The address comes from `MAC_ADDRESS` in `.env`, or pass `--address AA:BB:CC:DD:EE:FF`. The service prints JSON lines; type requests one per line and press Enter:

```json
{"id": 1, "cmd": "get_state"}
{"id": 2, "cmd": "power", "params": {"on": true}}
{"id": 3, "cmd": "set_color", "params": {"r": 255, "g": 140, "b": 60}}
{"id": 4, "cmd": "set_brightness", "params": {"level": 60}}
{"id": 5, "cmd": "scan", "params": {"seconds": 5}}
{"id": 6, "cmd": "set_night_light_sync", "params": {"enabled": false}}
{"id": 7, "cmd": "set_device", "params": {"address": "AA:BB:CC:DD:EE:FF"}}
{"id": 8, "cmd": "shutdown"}
```

Night Light sync starts enabled; pass `--no-night-light-sync` to start with it disabled (the Electron app does this when sync is turned off, so the strip is not switched on at startup).

Closing stdin (Ctrl+Z, then Enter) also stops the service. To run it in the background without a console (and without Electron), use `.venv\Scripts\pythonw -m service`; with no stdin it keeps running until the PC shuts down.

| What | Where |
| --- | --- |
| Log | `%LOCALAPPDATA%\LedStrip\logs\service.log` (override with `--log-dir`) |
| Remembered color/brightness | `%LOCALAPPDATA%\LedStrip\state.json` (override with `--data-dir`) |
| How and why it works | [docs/service/walkthrough.md](docs/service/walkthrough.md) |

## 🖥 Electron App (new, branch `feat/electron-app`)

A desktop app for the strip: a window with connection status, power, color, brightness, Night Light sync and choosing the strip, plus a tray icon with a quick panel. The window is in Ukrainian or English: by default it follows the Windows display language (Ukrainian if it comes before English in the list, otherwise English), and the language can be changed at the bottom of the window. The app starts the LED service itself, so **do not run `pythonw -m service` at the same time**: the strip accepts only one Bluetooth connection.

### Prerequisites

- Node.js 22+ and npm
- The repo `.venv` with the service installed (see [LED Service](#-led-service-new-branch-feat-electron-app) above)

### Run in development

```bash
cd app
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app with hot reload for the window |
| `npm test` | Runs all app tests (includes one test that starts the real Python service with a fake address) |
| `npm run typecheck` | TypeScript check |
| `npm run build` / `npm start` | Builds into `app/out` / runs the built app |

The app runs `.venv\Scripts\python.exe -m service` from the repo root. To use another interpreter, set `LED_SERVICE_PYTHON` to its full path.

| What | Where |
| --- | --- |
| App settings (chosen strip, sync on/off, language, tray hint shown) | `%APPDATA%\led-strip-app\settings.json` |
| App log | `%LOCALAPPDATA%\LedStrip\logs\app.log` |
| How and why it works | [docs/app/walkthrough.md](docs/app/walkthrough.md) |

**Troubleshooting: the strip does not connect ("not found" in the log).**
- Some laptop/PC adapters (Realtek Wi-Fi/Bluetooth combos) cannot open a new BLE connection while Bluetooth headphones are *playing* audio. Pause the audio for a few seconds and the service connects on its next attempt. An existing connection keeps working while audio plays.
- Make sure the phone app is not connected to the strip: it accepts one connection at a time.

**Tray.** The app lives in the notification area:
- The icon is a light bulb: filled with the strip's color when it is on, only the outline when it is off, a faded outline without a connection.
- Left click opens a small panel with power, brightness, color and Night Light sync. It hides when you click elsewhere or press Escape.
- Right click opens a menu: open the window, turn the strip on/off, Night Light sync, start with Windows, quit.
- The window's close button only hides the window; the service keeps running. Quit from the tray menu.

**Start with Windows.** Off by default; turn it on with the switch in the window or in the tray menu. The app then starts right at sign-in, straight into the tray, without a window.
- It is started by a **Task Scheduler** task (`LED Strip autostart (<user>)`), not by Windows' list of startup apps: that list is started about 40 s after sign-in on purpose. Because of this, **the app is not shown in Settings → Apps → Startup**. Turn it off with the app's switch, or disable the task in Task Scheduler.
- In this development checkout the task runs `electron.exe app --hidden`, which uses the last **build** in `app/out`: run `npm run build` after pulling changes, or autostart will run old code. A packaged app (later) will not need this.
- After a reboot, finding the strip can take up to a minute while Bluetooth reconnects your other devices.

## 🔧 Diagnostics

Run these with the app closed: the strip accepts only one connection at a time.

| Script | What it checks |
| --- | --- |
| `scripts/direct_connect_check.py` | Whether Windows can connect to the strip by address without scanning |
| `scripts/try_commands.py [address]` | Power, color and brightness commands one by one, so you can see which the strip accepts |
| `scripts/diagnose_colors.py` | Why some color commands are ignored |

Run them as `.venv\Scripts\python scripts\<name>.py`.

## 🔮 Next

- Several strips (one strip stays the default).
- A packaged `.exe` with an installer.
- Screen-color sync for video and games; theme and accent color.
