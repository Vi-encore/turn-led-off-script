# Proposal

## Why

The LED service works, but it can only be driven from a terminal by typing JSON lines. The app needs a real window: see whether the strip is connected, and change power, color, brightness and Night Light sync with a mouse. This change builds the Electron + React shell that owns the service process and gives it that first window. Later changes (tray, autostart, themes, screen sync) build on it.

## What Changes

- New Electron + React (Vite, TypeScript) app in `app/`, run with `npm run dev` during development.
- The Electron main process starts the Python service as a child process, waits for `ready`, matches responses to requests by `id`, forwards `state` events, restarts the service when it crashes, and stops it cleanly when the app quits.
- A preload script exposes a small, typed API to the window. The window never gets Node.js or the raw process.
- A minimal main window with:
  - connection status;
  - a power toggle;
  - a color picker;
  - a brightness slider;
  - a Night Light sync toggle;
  - a device scan with a list to pick the strip from.
- The app remembers the chosen strip address and the sync setting in its own settings file, and passes them to the service at start.
- The service gets a new startup flag, `--no-night-light-sync`, so that sync stays disabled from the very first moment when the user turned it off. Without the flag, a disabled sync would still turn the strip on at startup.
- Out of scope, for later changes: tray icon and close-to-tray, autostart, light/dark theme and accent color, packaging and installer, screen color sync, several strips at once.

## Capabilities

### New Capabilities

- `service-host`: how the desktop app runs and supervises the LED service process: start, ready handshake, request/response matching, timeouts, crash restart, clean stop, and passing startup settings.
- `control-window`: the main window and what the user can see and do in it: status, power, color, brightness, Night Light sync, scanning for and choosing the strip. Also how settings are remembered between launches.

### Modified Capabilities

- `service-protocol`: the startup configuration requirement gains a flag to start with Night Light sync disabled.

## Impact

- New code: `app/` (Electron main, preload, React renderer, tests). New npm dependencies: electron, electron-vite, vite, react, react-dom, typescript, vitest, and a small color-picker component.
- `service/__main__.py`: new `--no-night-light-sync` argument. No protocol message changes, and protocol stays at version 1.
- Behavior gap until the tray change lands: closing the window quits the app and stops the service. While the app is closed, there is no Night Light sync and no switch-off at PC shutdown. Until then, keep the window open (minimized) or run the service on its own.
- README: how to run the app in development.
