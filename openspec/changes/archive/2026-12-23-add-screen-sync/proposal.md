# Proposal

## Why

The strip can already follow a fast-changing color (part 1, the `color-stream` capability), but nothing produces one. This change adds what the user sees: a switch that makes the strip follow the color of the screen during films and games.

## What Changes

- A "screen color" switch for each strip or joined group, in the main window and in the tray. One target at a time.
- The app captures one whole monitor, works out one color from it and streams that color to the service.
- Two modes: smooth, for video (the default), and fast, for games.
- A slider for the tone of white, because LED strips differ in how bluish their white is.
- With several monitors, the user picks which one to follow. The mode and the monitor are remembered; the switch itself is not, so sync is off after every start of the app.
- While sync is on, brightness still works as the upper limit, and the color picker of the synced strip is disabled with an explanation.
- A capture prototype comes first and measures processor, graphics card and memory use. Agreed limits: 3% of the processor in the smooth mode, 5% in the fast mode.

## Capabilities

### New Capabilities

- `screen-sync`: following the color of a monitor: switching it on and off, choosing the color, modes, monitor choice, resource limits and what ends it.

### Modified Capabilities

- `control-window`: the color control is disabled for the synced strip or group.
- `tray`: the panel and the menu get the switch, and the tooltip says that sync is on.

## Out of scope

- Different colors along one strip (the controller accepts only one), and different screen sides for different strips.
- Capturing a single window, a live preview of the picture, sound-driven colors.
- Resuming sync by itself after sleep, a service restart or an app restart.

## Impact

- `app/`: a hidden capture window with its own page and preload, a pure color module, a sync controller in the main process, protocol types for the stream commands, settings, IPC, UI texts in both languages.
- `docs/app/walkthrough.md`, `README.md`, `openspec/config.yaml`.
- No changes in `service/` and no new dependencies.
- The capture code will have to be rewritten if the app moves to Tauri; the color module and the UI will not.
