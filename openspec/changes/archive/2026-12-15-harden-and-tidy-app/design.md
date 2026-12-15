# Design

## Context

- Both windows load the same page. In development that page comes from the Vite server (`ELECTRON_RENDERER_URL`). In the built app it is `out/renderer/index.html`, loaded over `file://`. `loadView` in `app/src/main/index.ts` already denies `window.open`, but nothing handles `will-navigate`.
- `registerIpc` (`app/src/main/ipc.ts`) checks every argument, but not where a call comes from. Its handlers receive the Electron event; the tests pass `{}`.
- electron-builder 26 supports `electronFuses` in `electron-builder.yml`. It flips the fuses after packing and, with integrity validation on, writes the asar hash into the exe on Windows (supported since Electron 30; the app uses 45).
- Python packages: `requirements.txt` and `requirements-dev.txt` use `>=`. The working `.venv` (Python 3.13) has known-good versions. CI and releases install from these files.
- Renderer: five copies of the `role="switch"` button, three copies of the `busy` + `try/catch/finally` pattern, two copies of the tab controls stack (`App.tsx`, `Popup.tsx`), and `flagsOp` logic in both `NightLightRow.tsx` and `main/index.ts`.

## Goals / Non-Goals

**Goals:**
- Defense in depth for the Electron windows and the packaged exe, without changing what the user sees.
- Builds that can be repeated from a tag.
- One definition per constant, helper and repeated UI piece. One component per file, except tiny private parts that only one component uses.

**Non-Goals:**
- Moving the page from `file://` to a custom protocol. The `grantFileProtocolExtraPrivileges` fuse stays at its default, because the built page loads ES modules over `file://`.
- Code signing, auto-update, or hashes in the Python requirements (`--require-hashes`). Exact versions are enough for now.
- Changing the service code, the protocol, styles or texts.

## Decisions

### Navigation lock in `loadView`
Add `will-navigate` and `will-redirect` handlers that call `event.preventDefault()` unless the target is the page's own URL. A reload in development counts as the page's own URL. A dropped file also triggers `will-navigate` and gets blocked.
*Alternative:* the `web-contents-created` hook on `app`. It covers every webContents, but this app creates its two windows in one place, so `loadView` is the clearer spot.

### Trusted sender = main frame of our page
A pure function `isAppUrl(url, appUrl)` in `app/src/main/appUrl.ts`:
- development: same origin as `ELECTRON_RENDERER_URL`;
- built app: a `file://` URL whose path equals the renderer's `index.html`, query ignored.

`registerIpc` takes a required `trustedSender(event): boolean`. A call that fails it gets `{ ok: false, error: { code: 'forbidden' } }`, and the handler does not run. The real check also requires `event.senderFrame` to be a main frame (`parent === null`). The tests pass `() => true`, and one test checks the refusal.
*Alternative:* checking `event.sender` against our two `BrowserWindow`s. That does not catch a window that has navigated elsewhere, while checking the URL catches both cases.

The error code `forbidden` is new in the shared `ErrorCode` type and in the uk/en messages. It never comes from the service.

### Fuses in `electron-builder.yml`
```yaml
electronFuses:
  runAsNode: false
  enableNodeOptionsEnvironmentVariable: false
  enableNodeCliInspectArguments: false
  onlyLoadAppFromAsar: true
  enableEmbeddedAsarIntegrityValidation: true
  enableCookieEncryption: true
```
`runAsNode: false` is safe: the service is spawned as its own exe, and the app uses no `process.fork` or `utilityProcess`. Cookie encryption costs nothing, because the app keeps no cookies.

### Pinned Python versions as flat lists
`requirements.txt` lists the runtime packages and their dependencies at `==` versions taken from the working `.venv`. `requirements-dev.txt` starts with `-r requirements.txt` and adds the test and build tools. The files stay hand-readable and need no extra tool. A short comment at the top of each file explains how to update.
*Alternative:* pip-tools (`pip-compile`) with hashes. Better, but it adds a tool and a step that the author would need to learn. This can come later.

### Actions by SHA
Every `uses:` takes the full commit SHA of the tag in use today, with `# vN` after it. The SHAs are read with `gh api repos/<owner>/<action>/git/ref/tags/<tag>`. An annotated tag is followed to its commit.

### Shared helpers and constants
- `app/src/shared/strips.ts`: `findStrip(s, address)`, `findGroup(s, id)` and `flagsOp(tab, flags)`, used by the main process, `tabView` and `StripsSection`.
- `app/src/shared/api.ts`: `DEFAULT_SCAN_SECONDS` and `MAX_SCAN_SECONDS`. `ipc.ts` imports them, and `AddStripDialog` uses the default.
- `app/src/main/windowConfig.ts`: `MAIN_WINDOW_SIZE` and `WINDOW_BACKGROUND` (`{ light, dark }`, with comments on both sides that they mirror `--bg` in `styles.css`).
- `IDENTIFY_TIMEOUT_MS` and `SCAN_TIMEOUT_MARGIN_MS` are named constants in `ipc.ts`, next to their only use. They are not window settings, so they stay out of `windowConfig.ts`.
- The 60-second resume timer in `index.ts` uses the existing `SESSION_END_RESTART_DELAY_MS`: it is the same "the shutdown was cancelled" wait.
- `tabView` builds a `Map` from the service state once per `tabViews` call. `useControls` memoizes the views on `state`, `strips` and `t`.

### Renderer components
- `components/Switch.tsx`: `Switch` (the `role="switch"` button, with `checked: boolean | 'mixed'`, `label`, `disabled`, `busy`, `onToggle`).
- `components/SwitchCard.tsx`: a card with a title, an optional hint and a `Switch`. Used by `PowerToggle`, `NightLightRow` and `AutostartToggle`.
- `lib/useBusyAction.ts`: `const [busy, run] = useBusyAction(onError)`. `run(fn)` sets busy, awaits `fn`, reports errors and clears busy. Used by the three toggles, `PowerSwitch` and the blink button.
- `components/TabControls.tsx`: Power, Color, Brightness and Night Light for one view, with an `order` prop (`'window'` or `'popup'`), so `App` and `Popup` render the same component.
- File splits:
  - `StripsSection.tsx` becomes `StripRow.tsx`, `GroupRow.tsx` and `FlagBoxes.tsx`;
  - `Confirm` moves from `InlineEdit.tsx` to `Confirm.tsx`;
  - `TabList` moves from `Popup.tsx` to `components/PopupTabList.tsx`;
  - `SignalBars` moves to `SignalBars.tsx`;
  - `sortDevices` and `signalBars` move to `lib/devices.ts`.
- The existing tests keep passing. They look elements up by role and label, so the markup stays the same.

## Risks / Trade-offs

- [The asar integrity check refuses to start the app if electron-builder writes a wrong hash] → Build and run the installer in a scratch folder before merging (task 7). If it fails, drop just `enableEmbeddedAsarIntegrityValidation` and record why.
- [The URL check refuses a real call (a query string, a hash route, different letter case of the drive)] → Compare the parsed path without the query, case-insensitively on Windows, and cover it with unit tests.
- [Pinned packages fall behind on security fixes] → Updating becomes a deliberate PR. The walkthrough explains how to do it.
- [`npm audit fix` updates electron-builder's dependencies inside its major version] → The `npm run dist` check in task 7 covers it.

## Migration Plan

No data migration. The installed app gets the changes through the next release. Rollback is reinstalling the previous installer, since settings do not change.
