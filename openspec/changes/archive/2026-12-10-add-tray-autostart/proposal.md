# Proposal

## Why

Today the app lives only as long as its window: closing the window quits the app and stops the service, so Night Light sync and switching the strip off at PC shutdown stop working. The user also has to start the app by hand after every reboot. A tray icon with a quick-control panel and an optional start with Windows let the app run in the background all the time, with the strip one click away.

## What Changes

- A light-bulb tray icon that shows the strip at a glance: the bulb filled with the strip's color when it is on, only its outline when it is off, a faded outline when there is no connection. Its tooltip says the same in words.
- Left click on the icon opens a small panel next to the tray with quick controls: status, power, color, brightness, Night Light sync and a button to open the main window. The panel hides when it loses focus, on Escape, or on a second click.
- Right click opens a menu: open the window, turn the strip on/off, Night Light sync on/off, start with Windows on/off, quit.
- The window's close button hides the window to the tray; the service keeps running. The first time, a notification explains that the app is still in the tray. Quitting is done from the tray menu.
- A "Start with Windows" switch in the main window (off by default). When Windows starts the app, it goes straight to the tray without opening the window.
- The tray menu, tooltip and panel follow the language setting, and change at once when it changes.
- Out of scope: packaging/installer (autostart from a development checkout runs the last build, see design), theme and accent color, several strips.

## Capabilities

### New Capabilities

- `tray`: the tray icon, its panel and menu, hiding to the tray instead of closing, quitting, and starting with Windows.

### Modified Capabilities

- `led-control`: "Automatic reconnection" — quick retries right after start, before the first connection.
- `service-host`: "Clean stop" — the app now quits from the tray menu, not by closing the window; closing the window leaves the service running.

## Impact

- `app/src/main/`: new tray, popup window, icon drawing and autostart modules; `index.ts` window lifecycle (close-to-tray, `--hidden`, second instance); `ipc.ts` new channels; `settings.ts` (`trayHintShown`).
- `app/src/shared/api.ts` and preload: autostart, "open main window" and a language-changed event.
- `app/src/renderer/`: a popup view of the same bundle reusing the existing controls, a "Start with Windows" switch, the language provider listens for changes.
- Docs: README (no more "keep the window open" caveat), `docs/app/walkthrough.md`.
