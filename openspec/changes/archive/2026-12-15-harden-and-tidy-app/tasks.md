# Tasks

## 1. Window navigation and IPC sender

- [x] 1.1 Add `app/src/main/appUrl.ts` with `isAppUrl(url, appUrl)`: the dev server's origin, or the renderer `index.html` file URL, ignoring the query and the letter case of the Windows path. Unit tests cover the dev URL, the built URL with a query, another file, another origin and `about:blank` (`npm test`).
- [x] 1.2 In `loadView`, block `will-navigate` and `will-redirect` to anything that is not the app URL. Test: in the isolated built app (7.2), `location.href = 'https://example.com'` over CDP leaves the window on `index.html` with `window.led` intact, and the log says "blocked navigation".
- [x] 1.3 `registerIpc` takes `trustedSender(event)`, refuses untrusted calls with the new `forbidden` error code, and adds that code to `ErrorCode` and the uk/en messages. `index.ts` passes a check for a main frame on the app URL. `ipc.test.ts` passes `() => true` and has a test for the refusal (`npm test`).

## 2. Hardened executable

- [x] 2.1 Add `electronFuses` to `app/electron-builder.yml` as in design.md, with comments. Verify with `npx @electron/fuses read --app "app/dist/win-unpacked/LED Strip.exe"` after the build in 7.2.

## 3. Pinned build inputs

- [x] 3.1 Pin `requirements.txt` (runtime and its dependencies) and `requirements-dev.txt` (`-r requirements.txt` plus the tools) to `==` versions from the working `.venv`, with an update note. Verify in a fresh scratch venv: `pip install -r requirements-dev.txt`, then `pytest`.
- [x] 3.2 Pin every `uses:` in `ci.yml` and `release.yml` to its full commit SHA, with a `# vN` comment. Verify: no `@v` refs remain (`grep`), and the workflow YAML still parses.
- [x] 3.3 Run `npm audit fix` in `app/`. Verify that `npm audit` reports no high-severity findings and that `npm test` still passes.

## 4. Shared constants and helpers

- [x] 4.1 Add `findStrip`, `findGroup` and `flagsOp` to `shared/strips.ts`, with tests. Use them in `tabView.ts`, `StripsSection`/rows, `NightLightRow` and `setOnlyTabNightLight` in `main/index.ts` (`npm test`, `npm run typecheck`).
- [x] 4.2 Move `DEFAULT_SCAN_SECONDS` and `MAX_SCAN_SECONDS` to `shared/api.ts`. `AddStripDialog` scans with the default (`npm test`).
- [x] 4.3 Add `main/windowConfig.ts` (main window size, background colors) and named identify and scan timeouts in `ipc.ts`. Use them in `index.ts` and `ipc.ts`, and use `SESSION_END_RESTART_DELAY_MS` for the resume timer (`npm run typecheck`).
- [x] 4.4 `tabViews`: one `Map` of the service state per call, one pass per group. `useControls`: memoize the views (`npm test`).

## 5. Reusable renderer components

- [x] 5.1 Add `lib/useBusyAction.ts` with a test (busy while running, error reported, busy cleared).
- [x] 5.2 Add `components/Switch.tsx` and `components/SwitchCard.tsx`. Use them in `PowerToggle`/`PowerSwitch`, `NightLightRow`, `AutostartToggle` and the strip and group rows. Existing tests pass unchanged (`npm test`).
- [x] 5.3 Add `components/TabControls.tsx` and use it in `App.tsx` and `Popup.tsx` with their current order (`App.test.tsx`, `Popup.test.tsx`, `Tabs.test.tsx` pass).
- [x] 5.4 Split the files:
  - `StripsSection` into `StripRow`, `GroupRow` and `FlagBoxes`;
  - `Confirm.tsx` out of `InlineEdit.tsx`;
  - `PopupTabList.tsx` out of `Popup.tsx`;
  - `SignalBars.tsx` out of `AddStripDialog.tsx`;
  - `lib/devices.ts` for `sortDevices` and `signalBars`, with test imports updated.

  Verify with `npm test` and `npm run typecheck`.

## 6. Docs

- [x] 6.1 `docs/app/walkthrough.md`: why the navigation lock, the sender check and each fuse; why the versions are pinned and how to update them; the new shared components and hooks. Also update `README.md` if its setup steps mention the requirements.

## 7. Verification

- [x] 7.1 Run `.venv\Scripts\python -m pytest`, `npm test`, `npm run typecheck` and `openspec validate --specs --strict`. All pass.
- [x] 7.2 Run `npm run dist`, then run `app/dist/win-unpacked/LED Strip.exe` (the files the installer packs) with a scratch `LOCALAPPDATA`, a scratch `--user-data-dir` and a fake released strip. Check that the app starts and the window works over CDP, that IPC calls from the real page succeed, that `--inspect` opens no port, that `ELECTRON_RUN_AS_NODE=1` does not run Node, and that a repacked `app.asar` stops the app. The installer itself is not run: NSIS installs into the real `%LOCALAPPDATA%\Programs`, over the author's app. Do not touch the author's installed app or startup task.
- [x] 7.3 Search the new commits for the real strip address before any push.

## Workflow follow-up

- PR → CI green → merge (only when the author asks).
- Archive the change and sync the specs.
