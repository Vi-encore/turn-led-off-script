# Windows BLE LED Strip Automator

A Windows app for Bluetooth Low Energy (BLE) LED strips based on the ELK-BLEDOM controller: one strip or several, alone or in groups. It can synchronize the strips with the Windows Night Light state and turn them off automatically when the PC shuts down or sleeps.

## What it does

- A Python service (`service/`) keeps a Bluetooth connection open to every strip, follows Windows Night Light, remembers the last color and brightness of each, and turns the strips off when the PC shuts down or sleeps.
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

3. Optional: copy `.env.example` to `.env` and put your strip's address there (`MAC_ADDRESS=XX:XX:XX:XX:XX:XX`). Only the service run on its own uses it; in the app you add strips with "Add strip".

## 🧩 LED Service (new, branch `feat/electron-app`)

The `service/` package is one long-running process. It keeps a Bluetooth connection open to every strip (commands take milliseconds instead of 5–25 s), syncs them with Night Light, remembers the last color and brightness of each, and turns them off on PC shutdown and sleep. The Electron app talks to it over stdin/stdout.

### Install and test

```bash
.venv\Scripts\pip install -r requirements.txt -r requirements-dev.txt
.venv\Scripts\python -m pytest
```

### Run

```bash
.venv\Scripts\python -m service
```

The address comes from `MAC_ADDRESS` in `.env`, or pass `--address AA:BB:CC:DD:EE:FF`. The service prints JSON lines; type requests one per line and press Enter. When nobody sends `configure` within 2 seconds, it controls that one strip with Night Light sync and "turn off with the PC" on:

```json
{"id": 1, "cmd": "get_state"}
{"id": 2, "cmd": "power", "params": {"on": true, "target": {"strip": "AA:BB:CC:DD:EE:FF"}}}
{"id": 3, "cmd": "set_color", "params": {"r": 255, "g": 140, "b": 60, "target": {"strip": "AA:BB:CC:DD:EE:FF"}}}
{"id": 4, "cmd": "set_brightness", "params": {"level": 60, "target": {"strip": "AA:BB:CC:DD:EE:FF"}}}
{"id": 5, "cmd": "identify", "params": {"address": "AA:BB:CC:DD:EE:FF"}}
{"id": 6, "cmd": "scan", "params": {"seconds": 5}}
{"id": 7, "cmd": "shutdown"}
```

Several strips and groups are set with `configure` (the Electron app sends it); see [protocol version 2](docs/service/walkthrough.md#protocol-version-2-strips-groups-and-targets) for its format and the `group` and `all` targets.

Closing stdin (Ctrl+Z, then Enter) also stops the service. To run it in the background without a console (and without Electron), use `.venv\Scripts\pythonw -m service`; with no stdin it keeps running until the PC shuts down.

| What | Where |
| --- | --- |
| Log | `%LOCALAPPDATA%\LedStrip\logs\service.log` (override with `--log-dir`) |
| Remembered color/brightness of every strip | `%LOCALAPPDATA%\LedStrip\state.json` (override with `--data-dir`) |
| How and why it works | [docs/service/walkthrough.md](docs/service/walkthrough.md) |

## 🖥 Electron App (new, branch `feat/electron-app`)

A desktop app for the strips: a window with connection status, power, color, brightness and Night Light sync, a "My strips" section to add strips and make groups, plus a tray icon with a quick panel. The window is in Ukrainian or English: by default it follows the Windows display language (Ukrainian if it comes before English in the list, otherwise English), and the language can be changed at the bottom of the window. The app starts the LED service itself, so **do not run `pythonw -m service` at the same time**: the strip accepts only one Bluetooth connection.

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
| App settings (strips, groups, their checkboxes, language, tray hint shown) | `%APPDATA%\led-strip-app\settings.json` (the first version's file is kept once as `settings.v1.json`) |
| App log | `%LOCALAPPDATA%\LedStrip\logs\app.log` |
| How and why it works | [docs/app/walkthrough.md](docs/app/walkthrough.md) |

**Troubleshooting: the strip does not connect ("not found" in the log).**
- Some laptop/PC adapters (Realtek Wi-Fi/Bluetooth combos) cannot open a new BLE connection while Bluetooth headphones are *playing* audio. Pause the audio for a few seconds and the service connects on its next attempt. An existing connection keeps working while audio plays.
- Make sure the phone app is not connected to the strip: it accepts one connection at a time.

**Several strips and groups.**
- **Add a strip:** "My strips" → "Add strip". The dialog scans for 5 s and shows new devices with their signal strength; "Blink" makes one blink, so you can tell two strips with the same name apart. Give it a name (empty means "Strip N") and, optionally, a group.
- **Tabs:** with one strip the window looks as before. With more, there is a tab for each joined group and each separate strip.
- **Groups:** "New group", then pick the group in a strip's selector. A joined group is switched on and off together, and a color or brightness set on it goes to all its strips; inside the group tab each strip can still get its own color ("mixed" then). "Split" makes every strip its own tab again without changing it; "Join" brings them back. Deleting a group keeps its strips, each with the group's checkboxes.
- **Night Light** and **Turn off with the PC** are checkboxes per group (or per separate strip). New strips start with Night Light off and "turn off with the PC" on.
- **Connection switch:** switching a strip (or a group) off releases its Bluetooth connection, so the phone app can connect to it. Night Light and turning off with the PC do not act on it then. The switch is remembered across restarts.
- Windows adapters hold only a handful of BLE connections at once (often 5–7, fewer with Bluetooth headphones); a strip that cannot connect shows "no connection" and keeps retrying.

**Tray.** The app lives in the notification area:
- The icon is a light bulb: filled when a strip is on (with its color, or white when lit strips have different colors), only the outline when all are off, a faded outline when no strip is connected. An amber dot means some strip cannot be reached; the tooltip names it.
- Left click opens a small panel. With one strip (or one group): power, brightness, color and Night Light sync. With more: a row for each tab with its power switch, which opens to brightness and color. It hides when you click elsewhere or press Escape.
- Right click opens a menu: open the window, turn all strips on/off, Night Light sync (only with a single tab), start with Windows, quit.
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

- A packaged `.exe` with an installer.
- Screen-color sync for video and games; theme and accent color.
