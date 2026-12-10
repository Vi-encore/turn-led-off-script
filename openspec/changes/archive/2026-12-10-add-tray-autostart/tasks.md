# Tasks

## 1. Pure building blocks

- [x] 1.1 `trayIcon.ts`: icon look from service status + state, light-bulb drawing (outline, glass filled with the strip color when on), PNG encoding; verify with unit tests (look for each state, pixels in the glass, on the outline and the base, valid PNG) and an enlarged preview at 16/24/32 px on dark and light taskbars
- [x] 1.2 `popupPosition.ts`; verify with unit tests (taskbar bottom/top/left/right, clamping at screen edges)
- [x] 1.3 `trayText.ts` + `buildTrayMenu` + tooltip text; verify with unit tests (items, checked/disabled states, both languages)

## 2. Main process

- [x] 2.1 Settings `trayHintShown`; verify settings tests
- [x] 2.2 Autostart module (`--hidden` args, dev vs packaged path) and IPC `getAutostart` / `setAutostart`; verify with unit tests on a fake `app`
- [x] 2.6 Move autostart to a Task Scheduler logon task (found in hardware testing: the Run list starts ~40 s after the desktop), migrate the old Run entry, say in the window that the app is not in Windows' Startup apps; verify with unit tests on a fake schtasks, and on this PC that the task is created, read back, migrated and deleted
- [x] 2.3 IPC `showMainWindow` and the `app:language` broadcast on `setLanguage`; verify IPC tests
- [x] 2.4 Tray controller (icon, tooltip, menu rebuilt on state/language/autostart change, left click toggles the panel with the blur guard) and popup window; verify the app starts with the tray and no errors in app.log (clicks on the icon are checked in 4.3)
- [x] 2.5 Window lifecycle in `index.ts`: close-to-tray with first-time notification, quit only from the tray, `--hidden` start, second instance shows the window; verify by running the app and checking no process is left after quit

- [x] 2.7 Service: retry after ~1 s until the first connection (at most 2 minutes), scan and connect as two logged steps with timings (found in reboot tests: backoff pauses and a hanging connect after a successful scan added time); verify with pytest and with a fake address on the real Bluetooth stack

## 3. Window and panel

- [x] 3.1 Language provider listens to `app:language`; verify with a component test
- [x] 3.2 Popup view (`?view=popup`) reusing the controls, compact styles, "open window" button, Escape hides; verify with component tests
- [x] 3.3 "Start with Windows" switch in the main window; verify with a component test

## 4. Docs and checks

- [x] 4.1 Update README (tray, autostart, dev-checkout note, remove the "keep the window open" caveat) and `docs/app/walkthrough.md`; verify links
- [x] 4.2 Isolated run (fake address, own user-data folder): app starts with no errors, the close button hides the window and shows the hint once, a second launch shows the hidden window, the panel view fits 320×500, quit from the main process leaves no process
- [x] 4.3 With the user, on the real strip: left click opens the panel next to the icon, it hides on a click elsewhere, Escape and a second icon click; panel controls work; icon color and tooltip follow the strip; every tray menu item works; switching the language changes the menu; autostart after sign-in starts hidden and connects
