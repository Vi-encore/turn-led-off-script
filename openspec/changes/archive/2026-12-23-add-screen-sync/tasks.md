# Tasks

## 1. Capture prototype

- [x] 1.1 Add `scripts/measure_capture` (a standalone Electron script run with the app's Electron): captures the primary monitor in a hidden window at a given rate, reads small frames in both ways named in design.md, and prints the achieved rate and the processor time and memory of its process tree. Add it to the diagnostics table in `README.md`. Verify: it runs for both modes and leaves no process behind.
- [x] 1.2 Measure both modes on a playing video and on a still desktop, and answer the questions listed in design.md. Verify: a table in `docs/app/walkthrough.md` with processor, graphics card and memory figures and the chosen way of reading pixels.
- [x] 1.3 Compare with the limits (3% smooth, 5% fast). If a mode is over even after lowering its rate and size, or a yellow border appears, stop and discuss it with the author. Verify: the table in design.md has the final rates.

## 2. Color math

- [x] 2.1 Add `app/src/shared/screenColor.ts`: the color of a region of a pixel buffer, and time-based smoothing. Verify: tests for every scenario of "Color of the screen", a region smaller than the frame, and smoothing that gives the same result for 15 and 30 steps per second.

## 3. Sync in the main process

- [x] 3.1 Add the stream commands, `no_stream` and `stream` in the state to `app/src/shared/protocol.ts`, and `screenSync` to the settings. Verify: tests for the defaults, broken values and a settings file of version 0.2.2; the test with the real service gets `no_stream` for a color without a stream.
- [x] 3.2 Add `ScreenSync` (`app/src/main/screenSync.ts`) as described in design.md. Verify: tests with fakes for the start order, stopping and moving during the start, everything listed in "What ends the sync", at most one color request in flight with the newest one next, and an error when the capture fails.
- [x] 3.3 Add the capture window: `capture.html`, its page and preload, the monitor choice, repeating the color once a second, and the message checks. Verify: tests for the message checks and the choice of the monitor; in the built app the capture page has no `window.led`, and each preload is a single file.
- [x] 3.4 Connect it in `index.ts`: IPC operations with argument checks, a broadcast of the sync state, power-off ending the sync, log entries for start and end. Verify: tests in `ipc.test.ts`, including a refused foreign sender.

## 4. Interface

- [x] 4.1 Show the author a rendered preview of the card in both themes (off, on, with several monitors) and agree on the look and the Ukrainian and English texts. Verify: the author's choice.
- [x] 4.2 Add the card to `TabControls`, with the mode and the monitor only in the main window, and disable the color control of a synced tab. Verify: component tests for on, off, moving to another tab, one and two monitors, and the disabled color picker with its note.
- [x] 4.3 Add the switch to the expanded rows of the tray panel, the checkbox to the tray menu and the text to the tooltip. Verify: tests in `trayMenu.test.ts` and `Popup.test.tsx`.

## 5. Checks and documents

- [x] 5.1 Document the feature: `docs/app/walkthrough.md` (why a hidden window, why a separate preload, how the color is chosen), `README.md` (usage, protected video, borderless full screen), `CLAUDE.md` if the layout changed, and `openspec/config.yaml`. Verify: they match the shipped behavior.
- [x] 5.2 Run all checks. Verify: pytest, `npm run typecheck`, `npm test` and `openspec validate add-screen-sync --strict` pass.
- [x] 5.3 Build with `npm run dist` and run `win-unpacked` with scratch folders and a fake strip: the switch is disabled without a connection, no capture process exists while sync is off, and the author's startup task is unchanged. Verify: the results are listed in the PR.
- [ ] 5.4 The author installs the build and tries it on the real strip: a film, a game, a paused picture, quick on and off, locking the session, switching the monitor off, sleep during a sync, quitting during a sync. Tune the numbers of both modes. Verify: the author confirms each point, and the final numbers are in design.md. State on 2026-12-23: the author confirmed the colors in the smooth mode; the other points were not confirmed yet when the change was archived.

## Workflow follow-up

- `/code-review` locally, PR to `main`, then archive the change in its own PR.
- Release 0.3.0 when the author says so.
