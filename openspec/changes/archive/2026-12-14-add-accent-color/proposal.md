# Proposal

## Why

The windows always follow the Windows light/dark setting and always use one hard-coded violet accent. Users cannot match the app to their desktop, or pick a light window on a dark system. The styles were built for this from the start: every themable value is a CSS variable, and the code comments already point to this change.

## What Changes

- A new "Appearance" card in the main window with two settings:
  - **Theme**: system default (as now), light or dark.
  - **Accent color**: "as in Windows" (follows the Windows accent color, including later changes), one of 8 preset colors, or any custom color picked with a color picker.
- Both settings apply at once to the main window and the tray panel, without a restart, and are remembered between launches.
- Text and marks drawn on the accent color (selected tab, primary button) stay readable whatever color is picked: they switch between light and dark ink.
- Defaults keep today's look: theme "system default", accent the current violet `#6c5ce7`.
- The tray icon does not change: its outline keeps contrasting with the taskbar and does not take the accent color. The author compared both looks and chose the neutral outline.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `control-window`: adds the theme and accent color settings in the window (choices, defaults, live apply, persistence, readable text on the accent).
- `tray`: the tray panel follows the chosen theme and accent; the tray icon outline stays neutral and keeps following the taskbar.

## Impact

- `app/src/shared/api.ts`: appearance types, `LedApi` methods and IPC channels.
- `app/src/main/settings.ts`: a new `appearance` field with sanitizing; old settings files load with the defaults.
- `app/src/main/ipc.ts`, `app/src/main/index.ts`, `app/src/preload/index.ts`: get and set the appearance, apply the theme through Electron's `nativeTheme.themeSource`, read the Windows accent with `systemPreferences`, broadcast changes to both windows.
- `app/src/renderer`: a new appearance card, applying the accent as CSS variables, uk and en texts.
- `app/src/renderer/src/styles.css`: a variable for text on the accent instead of the fixed white.
- Docs: `docs/app/walkthrough.md`, README.
- No change to the service or the protocol. No new dependencies (`react-colorful` is already used for strip colors).
