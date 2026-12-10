# Design

## Context

The main process owns one window and the service supervisor; `window-all-closed` quits the app. The window's React code is one bundle with reusable controls (power, color, brightness, Night Light) that talk to `window.led`. Language is resolved in the main process (`resolveLanguage`), and the window asks for it once at start.

## Goals / Non-Goals

**Goals:**
- The app runs without any visible window, for days.
- The tray panel reuses the window's controls instead of a second implementation.
- Everything that decides something (icon look, panel position, menu contents) is a pure function with unit tests; Electron glue stays thin.

**Non-Goals:**
- An installer. Autostart is wired so it keeps working once the app is packaged.
- Moving the panel with the taskbar while it is open, multiple monitors with different DPI beyond what Electron's `screen` module reports.

## Decisions

### 1. The panel is a second window of the same bundle

The panel is a frameless `BrowserWindow` (no taskbar button, always on top, not resizable) that loads the same `index.html` with `?view=popup`. `main.tsx` renders either the full window or the panel; the panel reuses `PowerToggle`, `ColorControl`, `BrightnessControl`, `NightLightRow`, `StatusHeader`. It uses the same preload and the same security settings, and receives the same `state` / `serviceStatus` broadcasts, so it is always in sync.

It is created on the first click and then kept hidden between uses, so later clicks open it instantly.

Alternative: a native context menu only. It cannot hold a color picker or a slider. Alternative: a separate small React bundle. It would duplicate the controls.

### 2. Panel position: next to the icon, inside the work area

`popupPosition(trayBounds, workArea, size)` centers the panel horizontally on the icon and clamps it into the work area of the display the icon is on. If the icon is in the lower half of the screen (taskbar at the bottom, the usual case) the panel sits above it at the bottom of the work area; otherwise below it at the top. A taskbar on the left or right is covered by the clamping.

### 3. Hiding: blur, Escape, second click

The panel hides on `blur`. A click on the tray icon while the panel is open first blurs it (hide), then delivers `click` (show again), so it would never close. The fix: remember when the panel was hidden by blur and ignore a `click` that arrives within 300 ms. Escape in the panel calls `window.led.hidePopup()`. Not `window.close()`: when a page closes its own window, Electron destroys the window and the `close` event cannot cancel it (found while testing).

### 4. The icon is drawn in code

`drawIcon(size, look, ink)` draws a light bulb at 16, 24 and 32 px (100 %, 150 %, 200 % display scaling) and encodes each as PNG with a small encoder (`zlib` deflate + CRC), then builds one `nativeImage` with all three sizes. Looks:
- on: the bulb's outline with the glass filled in the strip color, shown at full strength so a dim color is still visible (the user asked for a bulb with the color inside);
- off: the outline only;
- no connection / service not ready: the outline at low opacity.

The bulb is described with signed distance functions (a circle smoothly joined to a narrowing neck, plus a base), and each pixel is sampled 4×4 times for smooth edges.

The icon is redrawn only when the look changes (on/off/color/connection), not for every brightness event.

Alternative: static `.ico` files. They cannot show the current color, and the repository has no image tooling.

### 5. Texts in the main process

The tray menu, tooltip and the first-close notification are built in the main process, which cannot import the renderer's React dictionaries cleanly. A small typed dictionary `trayText.ts` (`Record<Language, TrayText>`) holds those few strings, keyed by the language resolved in the main process.

When the language changes (`setLanguage`), the main process broadcasts `app:language` with the new `LanguageInfo` to every window and rebuilds the tray menu and tooltip. `I18nProvider` subscribes to it, so an open panel switches too. This is the event deferred in the language change.

### 6. Menu built from state, rebuilt on change

`buildTrayMenu(text, view, actions)` returns plain `MenuItemConstructorOptions[]` from the current state (connected, power, sync, autostart). The tray gets a new menu whenever any of those change. Building the menu only on right-click would be the alternative, but Electron's Windows tray shows `setContextMenu`'s menu itself, so it must be current beforehand.

### 7. Close to tray, quit from the tray

- The main window's `close` event is cancelled (`preventDefault`) and the window hidden, unless the app is quitting.
- The first time, `tray.displayBalloon` explains that the app keeps running; `trayHintShown` in `settings.json` remembers it.
- `window-all-closed` no longer quits.
- "Quit" in the menu calls `app.quit()`, which runs the existing `before-quit` path (stop the service, then exit). Session end keeps its own path.
- Second instance: show, restore and focus the main window.
- The main window is always created, also when the app starts hidden: Windows' session-ending messages (`query-session-end`, `session-end`) arrive through a window, and the shutdown handling depends on them.

### 8. Start with Windows: a Task Scheduler logon task

First implemented with `app.setLoginItemSettings` (the "Run" registry list). Hardware testing showed Windows starts that list about 40 s after the desktop appears (OneDrive and the app started in the same second), on purpose, to make sign-in feel faster. Being in the list *is* that delay, and the order in it does not matter.

So the switch creates a Task Scheduler task with a logon trigger for the current user, which fires right at sign-in:

- `InteractiveToken` + `LeastPrivilege`: runs on the user's desktop as the user; creating it needs no admin rights (checked with `schtasks` on the target PC).
- Priority 5 (normal) instead of the task default 7 (below normal); no battery restrictions; no 3-day time limit.
- The task is defined as XML (`taskXml`) and registered with `schtasks /Create /XML`; `/Query /XML` reads it back, `/Delete` removes it. Task Scheduler is the source of truth: the user can disable or delete the task there. Reading costs a process start (~0.1 s), so the value is cached and re-read when the window asks (`getAutostart`, on every window focus).
- The task starts the app with `--hidden`; then the main window is not shown at start, only the tray.
- **Not listed in Windows' Startup apps settings.** That page lists the Run registry list and the Startup folder, not tasks. The switch's hint in the window says so (the user asked for that note in the window, not in the tray).
- **Migration:** if the app finds its old Run-list entry at start, it removes it and creates the task, so the app never starts twice at sign-in.

In a development checkout the task runs `electron.exe <app folder> --hidden`, which uses the last `npm run build` output from `app/out`. This is documented; once the app is packaged, the path becomes the app's own exe with no code change (`launchTarget`).

The Bluetooth part of the startup time (finding the strip again after a reboot, ~45 s measured while the adapter reconnects keyboard, mouse and headphones) is not changed by this.

### 9. New IPC

- `app:get-autostart` / `app:set-autostart(enabled)` → `boolean` (what Task Scheduler reports after the change).
- `app:show-main-window` → for the panel's button.
- `app:hide-popup` → Escape in the panel (see decision 3).
- `app:language` event → `LanguageInfo`.

## Risks / Trade-offs

- [Windows may hide new tray icons in the overflow area] → the first-close notification tells the user where the app went; pinning the icon is the user's choice.
- [Autostart from a dev checkout runs stale code if the user forgets to build] → documented in README; the packaged app will not have this.
- [The panel's blur/click race differs between Windows versions] → the 300 ms guard is generous; checked by hand.
- [A second renderer costs memory] → the panel is created on first use only.
