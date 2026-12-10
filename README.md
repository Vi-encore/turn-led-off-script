# Windows BLE LED Strip Automator

This repository contains Python scripts for controlling a Bluetooth Low Energy (BLE) LED strip, commonly based on the ELK-BLEDOM controller. The project can synchronize the LED strip with the Windows Night Light state and turn it off automatically when needed.

## Project Structure

The repository is organized around the files that already exist in this workspace:

- `main.py`: Main background loop that checks the Windows Night Light state and triggers the LED actions.
- `red_light_check/red_light_on_check.py`: Reads the Windows Registry to detect whether Night Light is enabled.
- `turn_on/turn_on_led.py`: Connects to the BLE strip and sends the command that turns it on.
- `turn_off/turn_off_led.py`: Connects to the BLE strip and sends the command that turns it off.
- `find_mac.py`: Helper script for finding the strip MAC address.

Each script writes its own log file next to the script, for example `turn_on/led_turn_on.log`, `turn_off/led_turn_off.log`, and `sync_night_light.log` in the project root.

## Prerequisites

- Windows 10 or 11.
- Python 3.7 or newer.
- A Bluetooth adapter and a compatible BLE LED strip.

## 🛠 Setup & Installation

1. **Clone the repository:**

   ```bash
   git clone https://github.com/Vi-encore/turn-led-off-script.git
   cd your-repo-name
   ```

2. **Install the required dependencies:** The scripts use the `bleak` library for Bluetooth communication and `python-dotenv` for environment variables. Install them globally (recommended for Windows background tasks) or in a virtual environment:

   ```bash
   pip install bleak python-dotenv
   ```

3. **Configure Environment Variables:** For security, the MAC Address is not hardcoded.
   - Copy the `.env.example` file and rename it to `.env`.
   - Open the new `.env` file and add your LED strip's MAC address:
   ```
   MAC_ADDRESS=XX:XX:XX:XX:XX:XX
   ```

## ⚙️ How to Use (Background Automation)

Currently, the project is designed to run silently in the background using Windows features.

### 📝 Quick Tip: How to create a `.bat` file

If you haven't created a batch file before, follow these steps:

1. Open Notepad on your PC.
2. Paste the provided code snippets below for the specific task.
3. Click **File → Save As...**
4. Change "Save as type" to **All Files (.\*)** (This is crucial, otherwise it saves as a `.txt` file).
5. Name your file ending with `.bat` (e.g., `start_sync.bat`).
6. Save it in the root folder of this project.

### 1. Night Light Synchronization

To run the monitoring script automatically on startup without a console window, create a `.bat` file (e.g., `sync_night_light.bat`) in the root directory containing:

```bat
@echo off
start "" /B pythonw "C:\path\to\your\project\main.py"
```

Place a shortcut to this `.bat` file in your Windows Startup folder (`Win + R` → `shell:startup`).

### 2. Smart Turn-Off on PC Shutdown

Windows typically kills Bluetooth services too quickly during a standard shutdown, preventing automated scripts from running successfully. The most reliable method is to create a custom "Shutdown" button that turns off the LED before telling Windows to shut down.:

1. **Create the Script**: Create a `.bat` file (e.g., `shutdown_pc.bat`) containing the following code. Make sure to update the path to match your project directory:

```bat
@echo off
chcp 65001 >nul
echo Turning off LED strip...
cd /d "C:\path\to\your\project\turn_off"
python turn_off_led.py

echo Shutting down PC...
shutdown /s /t 0
```

2. **Create a Shortcut**: Right-click the `shutdown_pc.bat` file → Send to → **Desktop** (create shortcut).

3. **Change the Icon (Optional)**: Right-click the new shortcut on your desktop → **Properties** → **Change Icon...** → select the standard red Windows shutdown icon for a native look.

4. **Pin to Start Menu (Optional)**: To pin this shortcut to your **Start Menu**, open the shortcut's **Properties**. In the Target field, add `cmd.exe /c` at the very beginning (e.g., `cmd.exe /c "C:\path\to\shutdown_pc.bat"`). Click **OK**, then right-click the shortcut and select **Pin to Start**.

Now, simply use this shortcut whenever you want to turn off your PC and the LED strip simultaneously!

## 🧩 LED Service (new, branch `feat/electron-app`)

The `service/` package replaces the separate scripts with one long-running process. It keeps the Bluetooth connection open (commands take milliseconds instead of 5–25 s), syncs with Night Light, remembers the last color and brightness, and turns the strip off on PC shutdown and sleep. The upcoming Electron app will talk to it over stdin/stdout.

> **Before testing:** stop the legacy `main.py` (remove `sync_night_light.bat` from the Startup folder and end the `pythonw.exe` process). The strip accepts only one connection at a time.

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

## 🔮 Future Roadmap (Electron App)

Currently, the scripts run strictly as automated background tasks. However, this repository will soon be upgraded!

I plan to utilize a `bledom` library for controlling BLEDOM controllers so I can change brightness, link it to time of the day, mood, music or whatever I want😁

I plan to build a **Desktop GUI Application** using **Electron.js**. The future Electron app will serve as a control panel for manual color picking, brightness adjustments, and toggling. It will utilize Node.js `child_process` to seamlessly call these existing Python scripts, combining the reliability of Python's `bleak` on Windows with a modern JavaScript UI. Stay tuned!
