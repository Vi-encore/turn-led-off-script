# Windows BLE LED Strip Automator

A Windows app for Bluetooth Low Energy (BLE) LED strips based on the ELK-BLEDOM controller: one strip or several, alone or in groups. It can synchronize the strips with the Windows Night Light state and turn them off automatically when the PC shuts down or sleeps.

## What it does

- A Python service (`service/`) keeps a Bluetooth connection open to every strip, follows Windows Night Light, remembers the last color and brightness of each, and turns the strips off when the PC shuts down or sleeps.
- An Electron + React app (`app/`) starts the service and gives it a window and a tray icon in Ukrainian or English.
- `scripts/` holds hardware diagnostics (see [Diagnostics](#-diagnostics)).

The first version of this project was a set of separate scripts (`main.py`, `turn_on/`, `turn_off/`, `red_light_check/`, `find_mac.py`) started from `.bat` files. The service and the app replace them; they are kept on the [`legacy`](https://github.com/Vi-encore/turn-led-off-script/tree/legacy) branch.

## Download

To just use the app, download `LED-Strip-Setup-<version>.exe` from the [latest release](https://github.com/Vi-encore/turn-led-off-script/releases/latest) and see [Install](#install). The rest of this README is for development.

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

## 🧩 LED Service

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

## 🖥 Electron App

A desktop app for the strips: a window with connection status, power, color, brightness and Night Light sync, a "My strips" section to add strips and make groups, plus a tray icon with a quick panel. The window is in Ukrainian or English: by default it follows the Windows display language (Ukrainian if it comes before English in the list, otherwise English), and the language can be changed at the bottom of the window. In the "Appearance" card below it you pick the theme (system default, light or dark) and the accent color (as in Windows, one of 8 colors, or your own); both apply to the window and the tray panel at once. The app starts the LED service itself, so **do not run `pythonw -m service` at the same time**: the strip accepts only one Bluetooth connection.

### Install

1. Download `LED-Strip-Setup-<version>.exe` from the [latest release](https://github.com/Vi-encore/turn-led-off-script/releases/latest), or build `LED Strip Setup <version>.exe` yourself with `npm run dist` (see below).
2. Run it. The installer is not signed, so Windows SmartScreen may say "Windows protected your PC": choose **More info**, then **Run anyway**.
3. It installs for your Windows user only, without administrator rights, into `%LOCALAPPDATA%\Programs\LED Strip`, and adds "LED Strip" to the Start menu. Python, Node.js and this repo are not needed on that PC.

- **Coming from the development version:** quit it from the tray first. The installed app uses the same settings, so your strips and groups are there. Start it once from the Start menu: if "start with Windows" was on, the startup task now starts the installed app.
- **Updating:** run a newer installer over the installed one. Settings and the startup task stay.
- **Uninstalling:** Settings → Apps → Installed apps → LED Strip → Uninstall. This closes the app and removes the startup task. Settings (`%APPDATA%\led-strip-app`), remembered colors and logs (`%LOCALAPPDATA%\LedStrip`) stay, so a reinstall continues where you left off; delete those folders by hand to remove everything.
- **Only one copy runs at a time.** Starting the installed app while the development version runs (or the other way round) shows the running one's window.

### Prerequisites (development)

- Node.js 22+ and npm
- The repo `.venv` with the service installed (see [LED Service](#-led-service) above)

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
| `npm run dist` | Builds the installer `app/dist/LED Strip Setup <version>.exe` (the service into `dist/led-service` with PyInstaller, the app, then electron-builder); needs `pip install -r requirements-dev.txt` in `.venv` |
| `npm run icon` | Redraws `app/resources/icon.ico` from the tray bulb (committed; only after changing the drawing) |

In development the app runs `.venv\Scripts\python.exe -m service` from the repo root. To use another interpreter, set `LED_SERVICE_PYTHON` to its full path. The installed app runs its bundled `led-service.exe` instead.

| What | Where |
| --- | --- |
| App settings (strips, groups, their checkboxes, language, theme, accent color, screen color mode, monitor and white tone, tray hint shown) | `%APPDATA%\led-strip-app\settings.json` (the first version's file is kept once as `settings.v1.json`) |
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

**Screen color.** The strip follows the color of what is on the screen, for films and games.
- **Switch:** "Screen color" on a tab in the window, in the tray panel, and in the tray menu when there is a single tab. One strip or one joined group follows the screen at a time; switching it on for another one moves it there.
- **Modes:** "Video" turns sudden changes into short fades; "Game" reacts faster. "White tone" makes the light cooler or warmer: open a white page and move it until the light behind the monitor looks white too. With several monitors you also pick which one to follow. These show while screen color is on, and are remembered.
- Brightness works as usual and is the upper limit. The strip's own color, and whether it was on, come back when screen color is switched off. It wins over Night Light, whose changes apply afterwards.
- It ends by itself when you turn the strip off, lock the PC (Windows stops every screen capture then), put it to sleep or restart the app, and does not come back by itself.
- **Protected video** (such as Netflix in some browsers) reaches the app as a black picture, so the strip only glows dimly. Windows does this on purpose.
- If a **game** in exclusive full screen gives no picture, switch it to borderless full screen.
- The picture is only used to work out one color. It is never saved or sent.

**Tray.** The app lives in the notification area:
- The icon is a light bulb: filled when a strip is on (with its color, or white when lit strips have different colors), only the outline when all are off, a faded outline when no strip is connected. An amber dot means some strip cannot be reached; the tooltip names it.
- Left click opens a small panel. With one strip (or one group): power, brightness, color, screen color and Night Light sync. With more: a row for each tab with its power switch, which opens to brightness, color and screen color. It hides when you click elsewhere or press Escape.
- Right click opens a menu: open the window, turn all strips on/off, screen color and Night Light sync (only with a single tab), start with Windows, quit.
- The window's close button only hides the window; the service keeps running. Quit from the tray menu.

**Start with Windows.** Off by default; turn it on with the switch in the window or in the tray menu. The app then starts right at sign-in, straight into the tray, without a window.
- It is started by a **Task Scheduler** task (`LED Strip autostart (<user>)`), not by Windows' list of startup apps: that list is started about 40 s after sign-in on purpose. Because of this, **the app is not shown in Settings → Apps → Startup**. Turn it off with the app's switch, or disable the task in Task Scheduler.
- The installed app's task runs `LED Strip.exe --hidden`. When the app is installed, the development version keeps the task pointed at it.
- Without an installed app, in a development checkout the task runs `electron.exe app --hidden`, which uses the last **build** in `app/out`: run `npm run build` after pulling changes, or autostart will run old code.
- After a reboot, finding the strip can take up to a minute while Bluetooth reconnects your other devices.
- After sleep, the service drops the old Bluetooth link and connects afresh. When it turns a strip back on for Night Light, it sends "on" once more 5 s later, in case the first command was lost. The service log records the link parameters (`Параметри з'єднання …`) after every connection, which helps if a strip still reacts slowly after waking.

## ✅ Continuous integration

Every pull request to `main` (and every push to `main`) runs the **CI** workflow ([.github/workflows/ci.yml](.github/workflows/ci.yml)) on GitHub's Windows runners:

| Check | What it runs |
| --- | --- |
| `CI / service` | `pip install -r requirements.txt -r requirements-dev.txt`, then `python -m pytest` |
| `CI / app` | `npm ci`, `npm run typecheck` and `npm test` in `app/`. The real-service test runs with the runner's Python (`LED_SERVICE_PYTHON`) and a fake strip, so no Bluetooth is needed |

- **Results:** in the PR's checks box. A green check means both passed. For a red one, click *Details*: the failed step (`pytest`, `typecheck` or `test`) is marked, and its log names the failing test.
- **Rerun:** on the run's page, *Re-run failed jobs*. A new push to the PR cancels the older run by itself.
- **Both checks are required:** the "Protect main" ruleset blocks merging until they pass, and the branch must be up to date with `main` (use *Update branch* on the PR if it is behind).
- **Docs-only pull requests skip them:** when a PR changes only files under `openspec/` or `docs/`, or `.md` files (an archive PR, a README fix), both checks show as *Skipped*, which counts as passed. Any other file, including a workflow, runs them in full; pushes to `main` and releases always do.
- There is no automated AI review: GitHub Models, which it was planned on, was retired. Review big changes locally with `/code-review`. How an automated one could be added is in [docs/app/walkthrough.md](docs/app/walkthrough.md#ai-review-not-automated).

## 🚀 Releases

Releases are built by the **Release** workflow ([.github/workflows/release.yml](.github/workflows/release.yml)) on GitHub's Windows runners:

1. Bump `version` in `app/package.json` by PR (`npm version X.Y.Z --no-git-tag-version` in `app/`), and merge it.
2. Tag the merged `main` and push the tag: `git tag vX.Y.Z origin/main`, then `git push origin vX.Y.Z`.
3. The workflow checks that the tag is on `main` and matches the version, runs the CI checks, builds the installer, checks it for the real strip address (repository secret `REAL_STRIP_MAC`) and private files, and creates a **draft** release with `LED-Strip-Setup-X.Y.Z.exe` and generated notes.
4. Review the draft on the Releases page and publish it.

Running the workflow by hand (Actions → Release → *Run workflow*) is a dry run: it builds and checks, keeps the installer as a run artifact for 7 days, and publishes nothing. Details: [docs/app/walkthrough.md](docs/app/walkthrough.md#12-release-workflow).

## 🔧 Diagnostics

Run these with the strip's connection switched off in the app, or with the app closed: the strip accepts only one connection at a time.

| Script | What it checks |
| --- | --- |
| `scripts/direct_connect_check.py` | Whether Windows can connect to the strip by address without scanning |
| `scripts/try_commands.py [address]` | Power, color and brightness commands one by one, so you can see which the strip accepts |
| `scripts/diagnose_colors.py` | Why some color commands are ignored |
| `scripts/measure_stream.py [address]` | How many color changes per second the strip follows and how far it lags behind the screen (film the window and the strip together; `--dry-run` works without Bluetooth) |

Run them as `.venv\Scripts\python scripts\<name>.py`.

`scripts/measure_capture` does not touch the strip: it captures the monitor the way screen sync will and prints the processor, graphics card and memory use. Run it as `app\node_modules\.bin\electron scripts\measure_capture\main.js --mode=smooth --pattern` (the options are described at the top of the file).

## 🔮 Next

- After the planned features: move the desktop app from Electron to Tauri (Rust, Windows' built-in WebView2) to make it much smaller (~10 MB instead of ~335 MB installed). The React window would stay; the main process (tray, panel, autostart, service supervision) would be rewritten in Rust.
