# Proposal

## Why

Today the strip is controlled by three separate scripts that reconnect to the strip for every command (the logs show 5 to 25 seconds per command) and are launched through `.bat` files. Turning the strip off together with the PC only works through a separate "shutdown" shortcut, because a Task Scheduler task fires after Bluetooth is already down. The upcoming Electron app needs one long-running core that holds the connection to the strip, executes commands instantly and reacts to Windows events on its own. This change builds that core as a standalone Python service that can be run and tested before any UI exists.

## What Changes

- New Python package `service/`: a single process started with `python -m service` that runs until it is stopped or its stdin is closed.
- A persistent BLE connection to the strip with automatic reconnection, instead of connecting for every command.
- Control commands: power on, power off, set color (RGB), set brightness (0–100). Rapid commands (for example, dragging a slider) are coalesced so the controller is not flooded.
- The last color and brightness are remembered (also across restarts) and re-applied every time the strip is turned on, including by Night Light sync.
- Scanning for BLE devices that look like LED strips (replaces `find_mac.py` as a service command).
- Windows Night Light sync that can be toggled by a command; changes are detected through registry change notifications instead of polling every 4 seconds (polling remains as a fallback).
- Turning the strip off when Windows shuts down, restarts or goes to sleep, through a hidden window that receives system messages before Bluetooth is stopped.
- A JSON-lines protocol over stdin/stdout (requests, responses, events) that becomes the contract with Electron.
- One service log file instead of a separate log per script.
- `requirements.txt` rewritten in UTF-8 with a minimal dependency list (today it is UTF-16 and contains many unrelated packages).
- The legacy scripts (`main.py`, `turn_on/`, `turn_off/`, `red_light_check/`, `find_mac.py`) are **not removed** in this change: they keep working until the app replaces them.

Out of scope for this change: the Electron/React UI, tray, autostart, persisting settings in the app, multiple strips at once, screen sync, installer.

## Capabilities

### New Capabilities
- `led-control`: connection to a single ELK-BLEDOM strip and power, color and brightness commands, including reconnection and command rate limiting.
- `device-discovery`: scanning nearby BLE devices and flagging the ones that look like LED strips.
- `night-light-sync`: watching the Windows Night Light state and turning the strip on/off when it changes.
- `power-events`: turning the strip off on PC shutdown, restart and sleep.
- `service-protocol`: the message format between the service and a client (Electron or a terminal) and the process lifecycle.

### Modified Capabilities
<!-- No specs exist yet, so there are no modified capabilities. -->

## Impact

- **Code**: new `service/` directory and tests in `tests/`. Existing scripts are unchanged.
- **Dependencies**: `bleak`, `python-dotenv`, `pywin32` (hidden window and registry notifications); `pytest` for tests.
- **Configuration**: the MAC address still comes from `.env` or a command-line argument for now; storing devices arrives with the discovery / multiple strips change.
- **System**: the service holds the Bluetooth connection to the strip, so the phone app may not be able to connect while it runs.
