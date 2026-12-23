# Electron app walkthrough

This document explains how the desktop app in `app/` is built and, above all, **why** each piece is done the way it is. Read it alongside the code: every section names the file it describes.

The plan behind it lives in `openspec/changes/add-electron-shell/` (proposal, specs, design).

---

## 1. The big picture: three processes

An Electron app is not one program. It runs several processes, each with its own job:

```
┌───────────────────────── Electron ─────────────────────────┐
│                                                            │
│  Main process (Node.js)            Renderer (Chromium)     │
│  src/main/                          src/renderer/          │
│   ├ Supervisor ── spawn ──┐          React UI              │
│   ├ IPC handlers ◄────────┼──IPC──── window.led ◄─ preload │
│   └ settings, log         │                     src/preload│
│                           ▼                                │
└───────────────────── Python service ───────────────────────┘
                     (stdin/stdout JSON lines)
```

| Process | Has access to | Our job for it |
| --- | --- | --- |
| **Main** ([src/main/index.ts](../../app/src/main/index.ts)) | All of Node.js: files, child processes | Start and supervise the service, own settings, create windows |
| **Renderer** ([src/renderer/](../../app/src/renderer/)) | Only web APIs (DOM, CSS), like a website | Draw the UI with React |
| **Preload** ([src/preload/index.ts](../../app/src/preload/index.ts)) | A tiny bridge between the two | Expose exactly the operations the UI needs |

Why not just do everything in the window? The window is a web page. If a web page could spawn processes and write files, any bug or injected script in it could do the same. Electron's security model keeps the page powerless and lets the main process do the powerful things on request.

---

## 2. Tooling: electron-vite, React, TypeScript

Files: [package.json](../../app/package.json), [electron.vite.config.mts](../../app/electron.vite.config.mts), [tsconfig.json](../../app/tsconfig.json).

- **electron-vite** builds all three targets (main, preload, renderer) from one config. In `npm run dev` it gives the window hot reload: save a `.tsx` file and the UI updates without restarting the app.
- **TypeScript.** One protocol is shared by three processes. [src/shared/protocol.ts](../../app/src/shared/protocol.ts) describes every command, its params and result, and [src/shared/api.ts](../../app/src/shared/api.ts) describes `window.led`. With these types, a typo like `set_colour` or a missing parameter is a compile error in all three places. The code otherwise stays close to plain JavaScript.
- **No `"type": "module"`** in package.json. A sandboxed preload must be CommonJS, and without `"type": "module"`, electron-vite emits CommonJS for main and preload. The configs are `.mts` files, so they are still ES modules themselves.
- **The `@shared` alias** points at `src/shared`, so imports look the same from every process.

---

## 3. Talking to the service

### 3.1 Splitting the byte stream into lines: `LineDecoder`

File: [src/main/lineDecoder.ts](../../app/src/main/lineDecoder.ts).

A pipe delivers bytes in chunks of any size. One chunk can hold half a message, or three and a half. `LineDecoder` keeps the incomplete tail in a buffer until its newline arrives.

It decodes with `StringDecoder`, not `chunk.toString()`, because a Ukrainian letter takes two bytes in UTF-8. If a chunk boundary falls between those two bytes, `toString()` would produce garbage, while `StringDecoder` holds the first byte back until the second arrives.

### 3.2 One process lifetime: `ServiceClient`

File: [src/main/serviceClient.ts](../../app/src/main/serviceClient.ts).

- **Handshake.** Commands are refused until the `ready` event arrives. If `ready` reports a protocol version other than 2, the client reports a fatal error instead of guessing.
- **Matching by `id`.** Every request gets a fresh number, and a `pending` map keeps the promise for each one. When a response arrives, its `id` finds the right promise. Order does not matter, which is essential: the service handles requests concurrently, so a slow `scan` can answer after a quick `power` sent later.
- **Timeouts.** Each request has a timer (20 s by default, and the scan time plus 10 s for scans). On timeout, the entry is removed from `pending`, so a late response finds nothing and is ignored with a log line.
- **Exit.** When the process dies, every pending promise is rejected right away instead of waiting for its timeout.
- **`ChildLike` interface.** The client does not require a real `ChildProcess`, just something with `stdin`, `stdout`, `stderr` and `on('exit')`. Tests pass a synchronous fake ([src/main/testing/fakeChild.ts](../../app/src/main/testing/fakeChild.ts)), so the protocol logic is tested in milliseconds without Python.

### 3.3 Many lifetimes: `Supervisor`

File: [src/main/supervisor.ts](../../app/src/main/supervisor.ts).

The supervisor keeps the service alive for the whole life of the app.

- **Status for the UI.** It exposes one status: `starting`, `ready`, `restarting` (with the error and the delay), `failed`, or `stopped`.
- **Restart with exponential backoff.** After a crash it waits 1 s, then 2, 4, 8, 16, and caps at 30 s. If the service crashes on every start (say, `.venv` is broken), restarting immediately would spin in a loop, filling the log and burning CPU. Once a service has run for 60 s, it counts as healthy and the delay resets to 1 s.
- **Useful errors.** The last stderr line is attached to the error. A Python crash prints its reason last (`ModuleNotFoundError: ...`), so the window can show *why* it failed.
- **Polite stop.** `stop()` sends `shutdown`, closes stdin, waits up to 3 s, and only then kills the process.
- **PC shutdown.** During a Windows shutdown, `stop({sessionEnding: true})` never kills. Windows has already told the service itself to shut down, and the service is busy switching the strip off. Killing it would leave the strip on.
- **Configure before anything else.** A new service process knows no strips. Right after every `ready` the supervisor sends `configure` with the strips and groups from the settings (`config()` is read each time, so a restart gets the latest list), and its answer is the first full state. The status turns `ready` at once, but every other request is chained after the `configure` in flight (`configuring`), so a command can never reach the service before it knows the strip.
- **Reconfigure on change.** When the user changes the strips or groups, `reconfigure()` sends `configure` again; the service applies only the difference (a new strip connects, a removed one disconnects, the others keep their connection).

### 3.4 Starting the service: `serviceProcess`

File: [src/main/serviceProcess.ts](../../app/src/main/serviceProcess.ts).

`resolveService` decides what to start; `spawnService` starts it.

- **Installed app: the bundled `led-service.exe`**, in `resources\led-service\` next to `app.asar`. It contains its own Python, so the PC needs none (see section 10). It starts from its own folder and takes no `-m service`.
- **Development: `python -m service`** with the repo's `.venv` (or `LED_SERVICE_PYTHON`), so a change in the Python code takes effect on the next start without building anything.
- **`python.exe`, not `pythonw.exe`.** pythonw has no stdin/stdout, and the service would run in standalone mode, deaf to us.
- **`cwd` is the repo root**, because `python -m service` finds the package relative to the working directory.
- **`windowsHide: true`** stops a console window from flashing up.
- **No strip arguments.** The strips arrive with `configure`; the command line only has test flags (`--data-dir`, `--no-power-events`).
- **A missing program becomes a readable error** ("Python not found at …", or "Service not found at …" in the installed app), shown as the restart reason in the window instead of a cryptic `spawn ENOENT`.
- **UTF-8 on stderr.** The service logs in Ukrainian, and the app shows its last stderr lines when it crashes. `PYTHONIOENCODING=utf-8` covers `python -m service`; the packaged exe ignores `PYTHON*` variables, so the service also switches stderr to UTF-8 itself.

---

## 4. Settings and logs

### Settings

File: [src/main/settings.ts](../../app/src/main/settings.ts).

The app owns the list of strips (address, name, group, the Night Light and "turn off with the PC" checkboxes, the connect switch), the groups (name, joined or split, their checkboxes), the window language and whether the tray hint was shown. They live in `settings.json` in Electron's `userData` folder, pinned to `%APPDATA%\led-strip-app` for the development and the installed app alike (see section 8). The strips and groups go to the service with `configure` ([`toServiceConfig`](../../app/src/shared/strips.ts)); names and the language are only the app's business.

- **One place for every change.** [src/shared/strips.ts](../../app/src/shared/strips.ts) has `applyStripsOp`, a pure function from (settings, operation) to new settings: add, rename, remove or move a strip, create, rename, split or delete a group, set checkboxes and connect switches. It never changes its input, and it holds the rules: a strip leaving a group takes the group's checkboxes with it, so its behavior does not change on its own. The window and the tray both go through it (`changeStrips` in [ipc.ts](../../app/src/main/ipc.ts)): apply, save, `reconfigure`, broadcast `led:strips`.
- **Saved even while the service is down.** A change is saved first; a service that is restarting gets it with the next `configure`.
- **Migration from the first version.** The first version kept one `address` and one `nightLightSync`. On load, such a file is copied once to `settings.v1.json` and becomes one strip without a name, with Night Light as the old sync switch said. `address: null` meant "the service takes `MAC_ADDRESS` from `.env`", so the migration reads `.env` for that case (`readEnvAddress`; development only, the installed app has no repo).
- **Validation on load.** Broken entries are dropped one by one: a strip with a bad address, a duplicate, a group reference to a group that does not exist (the strip stays, without a group).
- **Atomic write:** write a temp file, then rename it over the real one. A rename either happens completely or not at all, so a crash mid-save cannot leave half a file.
- **A broken or edited-by-hand file** is not fatal. Invalid fields fall back to defaults one by one.

### Log

File: [src/main/logger.ts](../../app/src/main/logger.ts).

`app.log` sits next to the service's log. It contains the app's own lines plus the service's stderr. Like the service, it rotates at 1 MB and keeps two old files. Writes are synchronous: there are only a few lines a minute, and nothing is lost if the app dies right after.

---

## 5. The bridge: IPC and preload

### Window security settings

File: [src/main/index.ts](../../app/src/main/index.ts), `createWindow`.

| Setting | Meaning |
| --- | --- |
| `contextIsolation: true` | The preload and the page run in separate JavaScript worlds. The page cannot touch the preload's variables or modules. |
| `nodeIntegration: false` | No `require`, no `process` in the page. |
| `sandbox: true` | The page runs in Chromium's OS-level sandbox. The preload can then only use a few Electron modules, which is all it needs. |
| CSP in [index.html](../../app/src/renderer/index.html) | The page may only load our own scripts. Injected inline scripts are refused. |
| `setWindowOpenHandler` → `deny` | No new windows: `window.open` and `target="_blank"` links do nothing. |
| `will-navigate` / `will-redirect` lock (`loadView`) | The window itself never leaves the app's page. |

**Why the navigation lock.** The preload gives `window.led` to *whatever page the window shows*. Blocking new windows is not enough: a link without `target`, a script setting `location`, or a file dropped on the window would load another page in the same window, and that page would get the LED API. `loadView` cancels every navigation whose URL is not the app's own page and logs it. "The app's page" is decided by [`isAppUrl`](../../app/src/main/appUrl.ts): in development, the Vite server's origin; in the built app, exactly `out/renderer/index.html` as a `file://` URL. The query (`?view=popup`) is ignored, and so is the letter case of the Windows path.

### IPC handlers in the main process

File: [src/main/ipc.ts](../../app/src/main/ipc.ts).

`ipcMain.handle(channel, fn)` registers a function the page can call and await, through the preload.

- **One channel per operation** (`led:set-power`, `led:set-color`, ...), not one generic "send any command" channel. The page can never send `shutdown`, `set_device` with junk, or anything we did not plan for.
- **Only our page may call.** Every handler first asks `trustedSender(event)`. The call must come from a main frame (not an iframe) whose URL passes `isAppUrl`. Anything else gets `{ok: false, error: {code: 'forbidden'}}` and the handler does not run. This is the second lock behind the navigation lock: if a foreign page ever got into a window, it still could not control the strips. The check is a function passed to `registerIpc`, so the tests pass their own and one test checks the refusal.
- **Every handler validates its arguments.** The main process is the trust boundary, so it checks even though the service checks too.
- **Handlers never throw.** They return `{ok: true, value}` or `{ok: false, error: {code, message}}`. Electron turns a thrown error into a plain string and drops our `code`, which the UI needs in order to pick a message.
- **Targets.** `setPower`, `setColor` and `setBrightness` take a target first: `{strip}`, `{group}` or (power only) `{all: true}`. `parseTarget` accepts exactly one of them.
- **Strip changes come as one operation**, `led:change-strips`, checked by `parseStripsOp` before anything is saved.

### Preload

File: [src/preload/index.ts](../../app/src/preload/index.ts). The hidden capture page has [another one](#13-screen-color).

`contextBridge.exposeInMainWorld('led', led)` copies the `led` object into the page as a frozen object. The page sees `window.led.setPower(true)` and nothing else: no `ipcRenderer`, no way to invoke other channels.

- **Failures are re-thrown as plain `{code, message}` objects, not `Error` instances.** contextBridge copies an `Error` into the page with only its message. A plain object keeps every field.
- **Subscriptions** (`onState`, `onServiceStatus`) wrap the listener, so the page never receives the raw IPC event (it carries a reference back to `ipcRenderer`). They return an unsubscribe function, which suits React's `useEffect` cleanup.
- **Pushing events to the page:** `state` events go from main to every window with `webContents.send` (`broadcast` in `index.ts`). Later, the tray popup will get them for free.

---

## 6. The window (React)

Entry: [src/renderer/src/App.tsx](../../app/src/renderer/src/App.tsx).

- **[`useLed`](../../app/src/renderer/src/lib/useLed.ts)** subscribes to events *first* and then fetches the current values. In the other order, an event arriving between the fetch and the subscription would be lost. A fetched value is used only if no event has arrived yet, since an event is always newer.
- **[`tabView`](../../app/src/renderer/src/lib/tabView.ts)** turns the service state into what the controls show for one tab, a strip on its own or a joined group: a group counts as connected while any member is, and a color or brightness that differs between members shows nothing. Until the tabs arrive, the window shows the first tab (`firstTabView`), which with one strip is that strip.
- **[`describeStatus`](../../app/src/renderer/src/lib/status.ts)** turns the service status plus the shown strip's connection into one header line, and decides whether the controls are enabled. It is a pure function, so every combination is unit-tested.
- **[`PowerToggle`](../../app/src/renderer/src/components/PowerToggle.tsx)** is deliberately *not optimistic*. It always shows the strip's real state from the service, and only marks itself busy while a request is in flight. When a command fails, nothing has to be rolled back, because it never pretended.
- **Shared building blocks.** Pieces that repeat live in one place:
  - [`Switch`](../../app/src/renderer/src/components/Switch.tsx): every on/off switch in the app (power, Night Light, autostart, a strip's or group's connection). It is a `button` with `role="switch"`, so screen readers say "on" or "off"; `checked="mixed"` is a partly-on group;
  - [`SwitchCard`](../../app/src/renderer/src/components/SwitchCard.tsx): a card with a title, an optional hint and a `Switch`;
  - [`useBusyAction`](../../app/src/renderer/src/lib/useBusyAction.ts): the state of a button that waits for the main process. It is disabled while running, shows a failure as a toast, and is enabled again afterwards. The optional key tells which of several buttons is running (which strip's "Blink");
  - [`TabControls`](../../app/src/renderer/src/components/TabControls.tsx): power, color, brightness and Night Light for one tab. The main window and the tray panel both use it; `order` puts brightness first in the panel;
  - [`findStrip`, `findGroup`, `flagsOp`](../../app/src/shared/strips.ts): lookups and the checkbox operation, shared with the main process (the tray's Night Light item uses `flagsOp` too).
- **One component per file.** A file exports one component, plus at most a small private helper only it uses. Pure functions (sorting devices, signal bars) live in `lib/`, where tests import them without React.
- **Work done once per update.** `tabViews` puts the service state into a `Map` by address once, then builds every tab from it, instead of searching the list for each strip of each tab. `useControls` keeps the result with `useMemo` until the state, the strips or the language change. `StripsSection` does the same for connections and group members.
- **Color and brightness while dragging** ([`useLiveControl`](../../app/src/renderer/src/lib/useLiveControl.ts) + [`throttle`](../../app/src/renderer/src/lib/throttle.ts)):
  - Input events fire ~60 times a second. The throttle sends at most one every 60 ms, always including the final value, so the strip follows the drag and ends exactly where it stopped.
  - The service coalesces too (latest value wins, at most one write per 50 ms), so a few extra requests do no harm.
  - During the drag, and 500 ms after it, the control shows its *own* value and ignores incoming state. Responses for older values are still arriving, and applying them would make the handle jump backwards.
- **Tabs** ([`TabBar`](../../app/src/renderer/src/components/TabBar.tsx)): with one strip the window looks as before, without tabs. Otherwise there is one tab per joined group and per separate strip (`showTabs`). The controls are keyed by the tab, so a slider drag in progress can never send to the next tab. A tab that disappears (strip removed, group split) falls back to the first one. A group's power switch shows `aria-checked="mixed"` for partial, and a group color that differs between strips says "mixed" instead of a swatch.
- **[`GroupMembers`](../../app/src/renderer/src/components/GroupMembers.tsx)** lists a group's strips; each row opens its own color and brightness, sent with target `{strip}`, so only that strip changes.
- **[`StripsSection`](../../app/src/renderer/src/components/StripsSection.tsx)** ("My strips") shows every strip ([`StripRow`](../../app/src/renderer/src/components/StripRow.tsx)) and group ([`GroupRow`](../../app/src/renderer/src/components/GroupRow.tsx)) with their switches and checkboxes ([`FlagBoxes`](../../app/src/renderer/src/components/FlagBoxes.tsx)). Each action is one `changeStrips` operation. Rename and remove/delete are inline ([`InlineEdit`](../../app/src/renderer/src/components/InlineEdit.tsx), [`Confirm`](../../app/src/renderer/src/components/Confirm.tsx)), with a confirm step for removing. At most one inline form is open in the whole section.
- **[`AddStripDialog`](../../app/src/renderer/src/components/AddStripDialog.tsx)** scans for `DEFAULT_SCAN_SECONDS` (5 s, in `shared/api.ts`), hides strips already added, sorts likely strips first and then by signal, and shows 0–4 signal bars (from about −90 to −60 dBm). "Blink" makes a device blink before it is added, which tells two strips with the same name apart.
- **Errors** are shown as short messages ([`useToasts`](../../app/src/renderer/src/lib/useToasts.ts)) that disappear after 4 s. [`errorMessage`](../../app/src/renderer/src/lib/status.ts) maps protocol codes to text in the current language.
- **Styling** ([styles.css](../../app/src/renderer/src/styles.css)) uses plain CSS with variables. Light or dark comes from `prefers-color-scheme`, and the accent from two variables; see the next part.

### Languages

The window speaks Ukrainian and English. Files: [i18n/](../../app/src/renderer/src/i18n/) in the renderer, [language.ts](../../app/src/main/language.ts) in the main process.

- **The setting** is `language` in `settings.json`: `auto` (default), `uk` or `en`.
- **Who decides.** The main process, in `resolveLanguage`. With `auto` it reads `app.getPreferredSystemLanguages()` (the Windows display-language list, in the user's order) and takes the *first* language it has a translation for, comparing only the base language (`uk-UA` → `uk`). So `en-US, uk-UA` gives English, because the user put English first, and `ru-RU, uk-UA` gives Ukrainian, because Russian is skipped. Nothing supported → English. The main process decides, not the window, because the tray menu (next change) is built in the main process and needs the same answer.
- **`auto` is resolved on every start**, not saved once. If the user switches Windows to another language and never touched the selector, the app follows.
- **Dictionaries, no library.** [messages.ts](../../app/src/renderer/src/i18n/messages.ts) is an interface listing every text; [uk.ts](../../app/src/renderer/src/i18n/uk.ts) and [en.ts](../../app/src/renderer/src/i18n/en.ts) are typed as that interface. A forgotten translation is a `tsc` error, not an empty label. Texts with a value inside are functions (`chooseLabel: (name) => ...`). For ~40 strings and no plurals, a library like i18next would add a dependency and string keys the compiler cannot check.
- **[`I18nProvider`](../../app/src/renderer/src/i18n/I18nProvider.tsx)** asks the main process (`window.led.getLanguage()`) before rendering anything, so the window never flashes in the wrong language. It sets `<html lang>` for screen readers. Components read texts with `const { t } = useI18n()`.
- **The selector** ([LanguageSelect](../../app/src/renderer/src/components/LanguageSelect.tsx)) is a native `<select>`. Language names are written in their own language (`Українська`, `English`), so someone who landed in a language they cannot read still finds theirs. `setLanguage` saves the choice and returns the new `{ setting, resolved, system }`; the provider re-renders the whole window with the other dictionary.
- **Statuses from the main process** carry codes, not sentences: "Windows terminated the service" is `reason: 'terminated_by_windows'` and the window translates it. Technical details (exit codes, Python messages) are shown as they are.

**Adding a text:** add the key to `Messages`, then `tsc` points at both dictionaries until each has it. **Adding a language:** add its code to `LANGUAGES` in [shared/api.ts](../../app/src/shared/api.ts), its name to `LANGUAGE_NAMES`, and a dictionary file; `resolveLanguage` picks it up from the system list automatically.

### Theme and accent color

Files: [shared/appearance.ts](../../app/src/shared/appearance.ts) (types and pure rules), [lib/accent.ts](../../app/src/renderer/src/lib/accent.ts) and [AppearanceCard](../../app/src/renderer/src/components/AppearanceCard.tsx) in the window, `publishAppearance` in [index.ts](../../app/src/main/index.ts).

- **The settings** are two fields in `settings.json`: `theme` (`system`, `light`, `dark`) and `accent` (`system` or a `#rrggbb` color). A preset is saved only as its hex, never as "preset 3", so the list of presets can change without breaking saved settings. Missing or broken values fall back to the defaults, `system` and today's violet `#6c5ce7`, so a file from an older version loads unchanged.
- **The theme is one line in the main process:** `nativeTheme.themeSource = theme`. Chromium then answers `prefers-color-scheme` with that mode in every window, so the existing `@media (prefers-color-scheme: dark)` block in the CSS does all the work, and `nativeTheme.shouldUseDarkColors` (used for the window background before the page paints) agrees with it. The alternative, a `data-theme` attribute on `<html>`, would need the dark values twice, once for the media query (the "system" case) and once for the attribute.
- **The Windows accent** comes from `systemPreferences.getAccentColor()`, which returns `rrggbbaa`; `parseWindowsAccent` turns it into `#rrggbb` or `null`. The main process re-reads it on the `accent-color-changed` event of `systemPreferences`, on the `updated` event of `nativeTheme`, and whenever a window is shown (in case an event is missed), and broadcasts `app:appearance` only when the result really changed. The window never asks Windows itself: like the language, the main process decides, and the window paints.
- **The window writes two CSS variables**, `--accent` and `--on-accent`, on `<html>`. Everything else is derived in the CSS (tints use `color-mix()` with `--accent`). `--on-accent` is the ink for text and marks on an accent background (selected tab, primary button, switch knob): white or near-black, whichever has the higher [WCAG contrast ratio](https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio) against the accent (`onAccentColor`). The 8 presets are chosen dark enough that white always wins, and a test checks it; a custom pale yellow gets dark text.
- **No flash of the old color.** The accent would arrive a few milliseconds after the page starts if it were fetched over IPC. So `loadView` puts the resolved accent into the page URL (`?view=main&accent=%236c5ce7`), and [main.tsx](../../app/src/renderer/src/main.tsx) paints it before React renders (`followAppearance`). Later changes come by broadcast. `ipcRenderer.sendSync` in the preload would also work, but it blocks the page and adds a synchronous channel just for this.
- **The custom picker** (`HexColorPicker` from react-colorful, already used for strip colors) previews every move in its own window at once, but calls `setAppearance` only 300 ms after the last move. Unlike a strip color, nothing outside this window needs to follow the drag live, and saving on every move would rewrite `settings.json` dozens of times a second.
- **The tray icon stays neutral.** Its outline follows the *taskbar* (`shouldUseDarkColorsForSystemIntegratedUI`), not the app theme or accent: an accent-colored outline lost contrast on a light taskbar and clashed with the strip color inside the bulb. Checked: setting `themeSource` does not change `shouldUseDarkColorsForSystemIntegratedUI`, so a light app theme on a dark taskbar keeps the light outline.

---

## 7. Tray and start with Windows

Files: [tray.ts](../../app/src/main/tray.ts) (Electron glue), [trayIcon.ts](../../app/src/main/trayIcon.ts), [popupPosition.ts](../../app/src/main/popupPosition.ts), [trayMenu.ts](../../app/src/main/trayMenu.ts), [trayText.ts](../../app/src/main/trayText.ts), [autostart.ts](../../app/src/main/autostart.ts); in the window [Popup.tsx](../../app/src/renderer/src/Popup.tsx) and [AutostartToggle](../../app/src/renderer/src/components/AutostartToggle.tsx).

The rule for this part: everything that *decides* something is a pure function with unit tests (which icon, which menu items, where the panel goes), and `TrayController` only hands the answers to Electron.

### The icon is drawn in code

The icon is a light bulb with three looks (`iconLook`), computed over all strips: **on** when any connected strip is lit (the glass filled with their color, or white when the lit strips differ), **off** (the outline only), **offline** when the service is not ready or no strip is connected (a faded outline). An amber dot in the top right corner marks a strip that cannot be reached; a strip the user disconnected on purpose does not count. `drawIcon` computes every pixel. The bulb is described with *signed distance functions*: for any point, a function returns how far it is from the shape's edge, negative inside. The glass is a circle smoothly joined (a "smooth minimum") to a neck that narrows downwards, plus a rectangle for the base. A point is on the outline when it is inside the glass but closer to its edge than the stroke width. Each pixel is sampled 4×4 times, and the share of samples that hit the shape becomes its opacity, which gives smooth edges without a graphics library. `encodePng` writes those pixels as a PNG (a signature, three chunks, each with a CRC, and the pixel rows compressed with `zlib`), and the icon gets three sizes, 16, 24 and 32 px, for 100 %, 150 % and 200 % display scaling.

- **The color is shown at full strength** (`iconColor`): the icon shows *which* color, the strip shows how bright. A dark red is still clearly red in the tray.
- **The ring's ink follows the taskbar**, not the app theme: Windows lets the taskbar be dark while apps are light. `nativeTheme.shouldUseDarkColorsForSystemIntegratedUI` tells which.
- **Redrawn only when the look changes**, not on every brightness event while a slider moves.

### The panel is the same page

The panel is a second, frameless `BrowserWindow` that loads the same `index.html` with `?view=popup`. [main.tsx](../../app/src/renderer/src/main.tsx) renders `Popup` instead of `App`. With one tab it shows the quick controls; with several it lists the tabs as rows (name, status, color, power switch) that expand into brightness, color and screen color. Both use the same components and the shared [`useControls`](../../app/src/renderer/src/lib/useControls.ts) hook, and both receive the same `state` broadcasts, so moving a slider in the panel moves it in the main window too.

- **Position** ([`popupPosition`](../../app/src/main/popupPosition.ts)): centered on the icon, against the taskbar side of the work area (the screen minus the taskbar), clamped inside it. Works for a taskbar at any edge and on a second monitor with negative coordinates.
- **Created on the first click, then kept**: later clicks only move and show it, so it opens instantly.
- **Hiding:** on `blur` (click elsewhere), on Escape, or on a second icon click. The second click is tricky: clicking the icon first blurs the panel (it hides) and only then delivers the click (it would show again). So a click within 300 ms after a blur-hide is ignored.
- **Escape uses `window.led.hidePopup()`, not `window.close()`.** Found in testing: when a page closes its own window, Electron destroys the window, and the `close` event cannot cancel that. The X button and Alt+F4 *can* be cancelled, which is what close-to-tray uses.

### Menu and texts

[`buildTrayMenu`](../../app/src/main/trayMenu.ts) returns the menu as plain data from a `TrayView`. The power item acts on all strips (target `{all: true}`): "turn off" while any strip is on. The Night Light and screen color checkboxes are there only while the window has a single tab, and act on that tab; with several tabs it would be unclear which one it means. The tooltip counts lit strips and names the ones that cannot be reached, by name or "Strip N". The controller rebuilds the real menu only when that view or the language changes. The tray texts live in [trayText.ts](../../app/src/main/trayText.ts), a small typed dictionary in the main process, because the tray is not React. When the language changes, the main process broadcasts `app:language` to all windows (so an open panel switches too) and refreshes the tray.

### Close, quit, second launch

- **Close button = hide.** The main window's `close` event is cancelled unless the app is quitting. The first time, a notification says the app is still in the tray (`trayHintShown` in settings.json remembers it).
- **Quit only from the tray menu** (or when Windows ends the session). `window-all-closed` does nothing now, but the listener must exist: without one, Electron quits on its own.
- **The main window always exists**, even when the app starts hidden: Windows' session-ending messages (section 8) arrive through a window.
- **Second launch** shows and focuses the hidden window.

### Start with Windows

[`Autostart`](../../app/src/main/autostart.ts) registers a **Task Scheduler** task that starts the app with `--hidden` when the user signs in. At start, `startedHidden(process.argv)` decides whether to show the window.

- **Why not Windows' startup apps list.** The first version used it (`app.setLoginItemSettings`, the "Run" registry key). Testing after a reboot showed Windows starts everything in that list about 40 s after the desktop appears, on purpose, so sign-in feels faster; OneDrive and our app started in the same second. Being in that list *is* the delay. A task with a *logon trigger* fires right at sign-in.
- **The task**, written as XML by `taskXml` and registered with `schtasks /Create /XML`: logon trigger for this user only; runs as the user on their desktop (`InteractiveToken`, `LeastPrivilege`, no admin rights needed); priority 5 = normal (the task default 7 is *below* normal and would slow the app down); allowed on battery; no time limit (the default stops a task after 3 days).
- **Task Scheduler is the source of truth**, not settings.json: the user can disable or delete the task there. `schtasks /Query /XML` reads it back; a disabled task has `<Enabled>false</Enabled>` in `<Settings>` (`taskEnabled`). Reading starts a process, so the value is cached for the tray menu and re-read whenever the window gets focus.
- **Not visible in Settings → Apps → Startup.** That page shows the Run list and the Startup folder, not tasks. The hint under the switch in the window says so.
- **Migration.** If the app finds its old Run-list entry at start (`migrateFromRunKey`), it removes it and creates the task instead, so it never starts twice.
- **In a development checkout** the task runs `electron.exe <app folder> --hidden`, which runs `package.json`'s `main`, the last `npm run build`. The installed app registers its own exe (`launchTarget` handles both).
- **Installed app and development checkout on one PC.** There is one task per user, and it should start the installed app:
  - at start, the installed app calls `adopt()`: a task whose `<Command>` (`taskCommand`) is another program is re-created for this exe, enabled or disabled as it was;
  - the development version never adopts. When its switch is turned on while the task starts an installed `LED Strip.exe` that exists, it only re-enables that task (`wantedTarget`);
  - an isolated test run (its own `--user-data-dir`) skips `adopt()`, so it never touches the real task;
  - uninstalling deletes the task (see section 10).
- **What it does not fix:** after a reboot Windows has forgotten the strip, so the service must find it with a scan while the Bluetooth adapter is still reconnecting the keyboard, mouse and headphones. That took about 45 s in testing.

---

## 8. Lifecycle: start, quit, one instance

File: [src/main/index.ts](../../app/src/main/index.ts).

- **One identity** ([identity.ts](../../app/src/main/identity.ts)). Electron names the `userData` folder, which also holds the single-instance lock, after the app: `led-strip-app` in development (package.json `name`), but "LED Strip" in the installed app (electron-builder's `productName`). So the very first lines of `index.ts` pin it to `%APPDATA%\led-strip-app`. Both versions then share settings and the lock, and never run together. An explicit `--user-data-dir` (isolated test runs) wins. `setAppUserModelId` uses the installer's `appId`, so the taskbar shows the name and icon of the Start menu shortcut.
- **The service starts before Electron is ready.** Right after the single-instance check, `startService()` spawns the service; only the tray, the window and the autostart check wait for `app.whenReady()`. Spawning needs Node, not Electron, so Python starts while Chromium is still loading. At sign-in, when Windows starts many programs at once, measured times were ~9.5 s from process creation to the JavaScript runtime, ~7.5 s more to our first line, then ~2.5 s to `whenReady`. The log records the last two (`main script running`, `Electron ready`, in seconds after the runtime started).
- **Single instance.** `app.requestSingleInstanceLock()` makes a second launch exit and show the first app's window (even if it was hidden in the tray). Two apps would mean two services fighting over the strip's single Bluetooth connection.
- **Quit** (from the tray menu, see section 7). `before-quit` cannot wait for async work, so the handler cancels the quit, awaits `supervisor.stop()`, and then calls `app.exit()`, removing the tray icon first. No service process is left behind.
- **Windows shutdown** comes in two steps, and the app handles both:
  1. **`query-session-end`** (WM_QUERYENDSESSION, "may the session end?"). Windows asks the service first, because it raised its shutdown priority, and the service switches the strip off. Windows may then terminate the service at once. The first hardware test caught exactly that: the supervisor saw a "crash" and tried to start a new service in the middle of the shutdown. So on this event the app calls `supervisor.pauseRestarts()`, and a dying service is no longer restarted. If the shutdown gets cancelled (some other app refused it), no second step follows, and after 60 s `resumeRestarts()` brings the service back.
  2. **`session-end`** (WM_ENDSESSION, "the session is ending now"). The app closes the service's stdin and never kills it (see 3.3).
  3. **And when neither event arrives in time.** The service, started by Electron, is a console program with a hidden console. At shutdown, Windows terminates console programs with a separate console signal about 15 ms after asking the windows. The second hardware test showed that this happens before Electron has seen any session event, so the app still tried a restart. Two safeguards cover this:
     - the service handles that console signal too, switching the strip off before it returns;
     - the supervisor recognizes the exit codes Windows uses for such kills (`0x40010004`, `0xC000013A`, see `WINDOWS_TERMINATED_EXIT_CODES` in [supervisor.ts](../../app/src/main/supervisor.ts)) and waits 60 s before restarting. If the PC really shuts down, the app is gone long before that.
---

## 9. Tests

Run `npm test` in `app/`.

| What | File(s) | How |
| --- | --- | --- |
| Line splitting, UTF-8 | `lineDecoder.test.ts` | Plain unit tests |
| Protocol client | `serviceClient.test.ts` | Fake child process, fake timers |
| Restart/backoff/stop | `supervisor.test.ts` | Fake child, fake timers (minutes pass instantly) |
| Settings and migration, log | `settings.test.ts`, `logger.test.ts` | Temp folders |
| Strip and group operations, tabs | `src/shared/strips.test.ts` | Plain unit tests |
| Language choice | `language.test.ts` | Plain unit tests over system-language lists |
| Tray icon, menu, panel position, autostart | `trayIcon.test.ts`, `trayMenu.test.ts`, `popupPosition.test.ts`, `autostart.test.ts` | Pure functions; the PNG test decodes the result with `zlib`; autostart uses a fake `app` and an in-memory fake `schtasks` |
| IPC validation | `ipc.test.ts` | Fake `ipcMain`, fake supervisor |
| Service program, identity | `serviceProcess.test.ts`, `identity.test.ts` | Packaged and development commands, the pinned folder and `--user-data-dir` |
| Screen color | `screenSync.test.ts`, `src/shared/screenColor.test.ts`, `ScreenSync.test.tsx` | A fake service that answers when the test says so, a fake capture, plain arrays as pictures |
| Real service | `serviceProcess.test.ts` | Starts `.venv` Python, and the built `dist/led-service/led-service.exe` if it exists, and configures a fake strip with its connection switched off, so no Bluetooth is touched; each is skipped when missing |
| App icon | `appIcon.test.ts` | Reads the `.ico` directory, decodes every PNG, and checks the committed `resources/icon.ico` matches the drawing |
| UI logic and components | `src/renderer/src/**/*.test.ts(x)` | jsdom + Testing Library, with a fake `window.led` ([testing/fakeLed.ts](../../app/src/renderer/src/testing/fakeLed.ts)) |

Things tests cannot cover are checked by hand on the real strip: live dragging, PC shutdown, a crash in Task Manager. They are listed in the change's `tasks.md`, group 8.

---

## 10. Packaging: the installer

Files: [electron-builder.yml](../../app/electron-builder.yml), [packaging/build_service.py](../../packaging/build_service.py), [resources/installer.nsh](../../app/resources/installer.nsh), [appIcon.ts](../../app/src/main/appIcon.ts).

`npm run dist` in `app/` runs three steps:

1. **The service into an exe** (`npm run build:service`). PyInstaller copies the Python code, the interpreter and the libraries into `dist/led-service/` at the repo root (~23 MB):
   - **one folder, not one file.** A one-file exe unpacks itself into a temp folder on every start. The folder version is ready in about 0.25 s, which matters right at sign-in;
   - **a console program**, because the app talks to it over stdin/stdout. The app starts it hidden;
   - bleak picks its Windows backend at run time and the `winrt` packages load their parts dynamically, so PyInstaller's import scan would miss them. They are collected explicitly. The options are in a Python script rather than a `.spec` file, because the repo's `.gitignore` ignores `*.spec`.
2. **The app** (`electron-vite build`), as in development.
3. **The installer** (`electron-builder`) into `app/dist/LED Strip Setup <version>.exe` (~122 MB; installed ~335 MB, mostly Chromium inside Electron, which no Electron app can drop):
   - `electronLanguages` keeps only Chromium's `uk` and `en-US` translations (its built-in menus and dialogs) instead of 55 languages, ~47 MB less. The app's own texts are separate;
   - `compression: maximum` makes the installer smaller at the cost of a slower build;
   - `app.asar` holds only `out/` and `package.json`. React is bundled into the renderer by Vite, so the app has no runtime `dependencies`;
   - `extraResources` puts `led-service/` next to `app.asar`, not inside it: Windows cannot start an exe from inside an archive;
   - NSIS, per user (`perMachine: false`): no administrator prompt, installed into `%LOCALAPPDATA%\Programs\LED Strip`, a Start menu shortcut, an entry in Settings → Apps;
   - `buildResources` is `resources/`, because electron-builder's default `build/` is ignored by git.

**Uninstalling** ([installer.nsh](../../app/resources/installer.nsh)). electron-builder closes `LED Strip.exe` first; the `customUnInstall` macro then stops `led-service.exe` (its files must not be in use) and deletes the startup task. A newer installer also runs the old uninstaller, with `${isUpdated}` set: then the task stays, because the exe path does not change. Settings, remembered colors and logs stay after uninstalling, so a reinstall picks them up.

**The icon** is the tray bulb from `drawIcon`, lit warm with a dark outline, at 16–256 px, written as PNG images into one `.ico` (`encodeIco`). `npm run icon` regenerates `resources/icon.ico`, which is committed; a test fails if it no longer matches the drawing. The development window sets it explicitly; the installed app's windows take it from the exe.

**Hardened executable (Electron fuses).** Fuses are switches compiled into the Electron exe. electron-builder flips them after packing (`electronFuses` in electron-builder.yml). They only affect the built app, not `npm run dev`.

| Fuse | Set to | Why |
| --- | --- | --- |
| `runAsNode` | off | With it on, `ELECTRON_RUN_AS_NODE=1 "LED Strip.exe" script.js` runs any script as plain Node.js, under the app's name. The service is its own exe, and the app uses no `process.fork`, so nothing needs it. |
| `enableNodeOptionsEnvironmentVariable` | off | `NODE_OPTIONS` could preload code (`--require`) into the main process. |
| `enableNodeCliInspectArguments` | off | `--inspect` would open a debugger port into the main process. |
| `onlyLoadAppFromAsar` | on | Code comes only from `app.asar`, never from a loose `app/` folder placed next to it. |
| `enableEmbeddedAsarIntegrityValidation` | on | electron-builder stores the hash of `app.asar` in the exe. A changed archive stops the app from starting (Windows support since Electron 30). |
| `enableCookieEncryption` | on | The app keeps no cookies, so it costs nothing. |
| `grantFileProtocolExtraPrivileges` | default (on) | The built page is loaded over `file://` and its ES modules need these privileges. Turning it off means serving the page from a custom protocol first. |

The installation folder is the user's own, so someone already running as the user could replace files anyway. The fuses close the easy paths: they stop the app's trusted-looking exe (in Start, in the task list) from being used as a ready-made Node.js runtime or debugger.

**Build-only dependency fix.** `package.json` has `"overrides": {"tar": "^8.1.8"}`. electron-builder still asks for `tar` 7, which has known denial-of-service bugs when unpacking crafted archives. It only unpacks its own downloads, but the override removes the `npm audit` high finding at no cost. The remaining moderate findings (`glob`, `minimatch` inside electron-builder) are fixed only by going back to electron-builder 25, so they stay. None of these packages ships in the installer.

**Not signed.** Windows SmartScreen warns on the first run of an unsigned download; the README says how to continue. Signing and auto-update are later work.

**Releases.** Installers are published as [GitHub Releases](https://github.com/Vi-encore/turn-led-off-script/releases). A release has a `vX.Y.Z` tag on a commit of `main` (the version in `app/package.json`), and one asset: the installer, renamed from `LED Strip Setup X.Y.Z.exe` to `LED-Strip-Setup-X.Y.Z.exe` (no spaces, so the download URL stays clean). Since 0.2.0 a workflow builds, checks and drafts it from the tag (section 12); v0.1.0 was made by hand. The README links to `releases/latest`, so it never needs a version bump. An update is the new installer run over the old one.

---

## 11. Continuous integration

File: [.github/workflows/ci.yml](../../.github/workflows/ci.yml). The plan is in `openspec/changes/archive/2026-12-14-add-pr-ci/`; the behavior is in `openspec/specs/continuous-integration/`.

Every pull request to `main`, every new push to it, and every push to `main` start the workflow **CI**. The release workflow (section 12) runs the same file on the tagged commit: `ci.yml` also has the `workflow_call` trigger, so the checks are defined once. CI has two jobs, and each shows up on the PR as its own check: **`CI / service`** and **`CI / app`**. They run in parallel on GitHub's hosted runners. The repository is public, so the minutes are free.

| Job | Steps |
| --- | --- |
| `service` | Python 3.13 → `pip install -r requirements.txt -r requirements-dev.txt` → `python -m pytest` |
| `app` | Node 24 and Python 3.13 → `pip install -r requirements.txt` → check that Python can import `service` → `npm ci` → `npm run typecheck` → `npm test` |

**Why both jobs run on Windows.** The service is Windows-only: `night_light.py` imports `winreg` at the top, `pywin32` installs only on Windows, and bleak uses WinRT there, so pytest cannot even collect the tests on Linux. The app job could run on Linux, but it starts the real service (below), and its path tests use `C:\…` paths. One OS that matches the product is simpler than saving a minute per run.

**The real service in the app job.** `serviceProcess.test.ts` starts `python -m service` with one strip whose connection is switched off (`released`), so it never touches Bluetooth, which a hosted runner does not have. The runner has no `.venv`, and the test skips itself when its Python is missing. A skipped test would make CI green without checking anything, so the job:
- installs the service's runtime requirements with `setup-python`, and passes that interpreter to the tests through `LED_SERVICE_PYTHON`, the same override developers use (section 3.4). No test code had to change;
- fails early in the step "Check the service Python" if that interpreter is missing or cannot import `service`;
- runs vitest with `--reporter=verbose`, so the log lists the real-service test as passed (✓), not skipped (↓). The second real-service test, for the built `led-service.exe`, stays skipped: CI does not build the exe.

The service needs nothing else from the PC: without Night Light's registry data it counts Night Light as off.

### Pinned dependencies

A build installs exactly what the repository names, so a tag built today and the same tag built next month are the same:

- **Python:** `requirements.txt` (the service) and `requirements-dev.txt` (`-r requirements.txt` plus pytest and PyInstaller) list every package with `==`, including indirect ones such as the `winrt-*` packages that bleak needs. With `>=`, a new release of any of them could change the next installer without a single commit.
- **npm:** `package-lock.json` already fixes every version; CI and releases install with `npm ci`, which follows the lockfile exactly.
- **Actions:** each `uses:` names a full commit SHA with the version as a comment (`actions/checkout@3d3c42e… # v7.0.1`). A tag like `v7` can be moved to another commit by whoever controls the action; a SHA cannot.

**Updating.** Python: install the new version in `.venv`, run the tests, copy the versions from `.venv\Scripts\python -m pip freeze` into the requirements files. Actions: `gh api repos/actions/checkout/git/ref/tags/v7.0.2` gives the commit (follow it once more with `git/tags/<sha>` if the type is `tag`). Each update is its own PR, so CI checks it.

**Caches.** `setup-python` (`cache: pip`) and `setup-node` (`cache: npm`, keyed on `app/package-lock.json`) keep downloaded packages between runs, so a run mostly spends time on the tests. npm 11 does not run dependencies' install scripts unless they are approved, so `npm ci` does not download the Electron binary. The tests do not need it: none of them imports `electron`, and the type check uses only its type definitions.

**How long it takes.** On the first green run (PR #5) with warm caches, each job took under a minute: `service` about 40 s (pytest itself 5 s), `app` about 50 s (the real-service test under 1 s).

**Docs-only pull requests skip the checks.** An archive PR or a README fix cannot break a test, but it would still wait for two Windows runners. A first job, `changes` (on `ubuntu-latest`, a few seconds), lists the PR's changed files with `git diff --name-only base...head`. When all of them are under `openspec/` or `docs/`, or end in `.md`, it outputs `code=false`, and `service` and `app` are skipped by their `if:`.
- **Why not `paths-ignore` on the trigger.** Then the workflow would not start at all, and the two *required* checks would never report: the PR would wait for them forever. A job skipped by its condition, on the other hand, reports success, so the ruleset is satisfied.
- **What always runs in full:** any other file, including the workflows themselves (so a broken `ci.yml` cannot slip through as "docs"); every push to `main`, manual run, and the release workflow's call, because `changes` answers `code=true` for every event except `pull_request`.
- **Fail safe.** The condition is `!cancelled() && (needs.changes.result != 'success' || needs.changes.outputs.code != 'false')`: if listing the files fails, the checks run instead of being skipped. `!cancelled()` is needed because a job whose `needs` failed is otherwise skipped without evaluating its own condition.

**Concurrency.** Runs are grouped by PR number. A new push to a PR cancels the run that is still checking the older commit. A push to `main` is grouped by its own commit, so a check on `main` is never cancelled halfway. The group name starts with `github.workflow`, which in a called workflow is the caller's name (`Release`), so a release's checks never queue behind the CI run of the same commit on `main`.

**Permissions.** `permissions: contents: read`, and no secrets. The token GitHub gives the workflow can only read the code. That is also what GitHub gives pull requests from forks, so they are checked the same way. Each job has a 15-minute timeout, so a hung service test cannot run for hours.

**Reading the results.** On the PR, the checks box shows both jobs. Open a failed one with *Details*: the failed step is marked red and its name says what broke (`pytest`, `typecheck` or `test`), and the log names the failing test. *Re-run failed jobs* on the run page starts only the failed job again, for example after a flaky network. The workflow can also be started by hand from the *Actions* tab (*Run workflow*).

### AI review: not automated

The original plan had a second workflow: an AI reviewer that comments on every PR, for free, through **GitHub Models** with the workflow's own `GITHUB_TOKEN`. That is no longer possible: GitHub retired GitHub Models, including its inference API, on 2026-07-30 ([changelog](https://github.blog/changelog/2026-07-30-github-models-is-now-retired/)). For now there is no automated AI review. For big changes, a deeper review runs locally with `/code-review` in Claude Code.

If an automated review is wanted later, these are the realistic ways:

1. **GitHub Copilot through `actions/ai-inference`.** The action now runs the Copilot CLI ([README](https://github.com/actions/ai-inference)). The workflow installs it (`npm install -g @github/copilot`), and the action authenticates with a Copilot user's token stored as a repository secret (`COPILOT_GITHUB_TOKEN`). The `GITHUB_TOKEN` alone is not enough any more. Requests count against that user's Copilot plan, so check its limits first.
2. **Another model provider with an API key**, for example Microsoft Foundry, which GitHub names as the replacement for GitHub Models, or any provider with a free tier. The key is stored as a repository secret, and a small script sends the diff to the provider's API.

Whichever is chosen, the workflow would:
- run on `pull_request` (skipping drafts), with `concurrency` that cancels the review of an older push;
- need `permissions: { contents: read, pull-requests: write }` to post the comment, and the secret above;
- build the input from `git diff` against the base branch, leaving out `openspec/` and lock files, and cut it to the model's input limit;
- use a short system prompt made from `CLAUDE.md`'s rules: code and docs in English, UI texts in both Ukrainian and English, and no MAC address other than `12:34:56:78:9A:BC`;
- post one comment and update it on later pushes (found by a hidden marker in its text), instead of adding a new comment each time.

**Secrets and forks.** GitHub does not give secrets to `pull_request` runs from forks, so such a review would only work for the author's own branches. Do not switch it to `pull_request_target` to get around that: that event runs with the secrets, and checking out the fork's code in it is the classic way to leak them.

---

## 12. Release workflow

File: [.github/workflows/release.yml](../../.github/workflows/release.yml), with [packaging/check_release.py](../../packaging/check_release.py). The plan is in `openspec/changes/archive/2026-12-14-add-release-workflow/`; the behavior is in `openspec/specs/releases/`.

### Making a release

1. Bump the version by PR: in `app/`, `npm version X.Y.Z --no-git-tag-version` (changes `package.json` and `package-lock.json`), commit, PR, merge.
2. Tag the merged `main` and push the tag:
   ```bash
   git fetch origin
   git tag vX.Y.Z origin/main
   git push origin vX.Y.Z
   ```
   Pushing a tag that starts a workflow needs the `gh` token's `workflow` scope.
3. The workflow **Release** runs (Actions tab). When it is green, a **draft** release `vX.Y.Z` is on the Releases page, with the installer and notes generated from the merged PRs. Download the installer from the draft, try it, edit the notes if needed, and press *Publish release*. Only then is it public and `latest`.

**Dry run.** Actions → Release → *Run workflow* (or `gh workflow run release.yml --ref <branch>`) does everything except publishing: no tag, no release. The run page keeps `LED-Strip-Setup-X.Y.Z.exe` as an artifact for 7 days, so a build can be installed and tried before tagging. Use it after changing anything in packaging.

**A wrong tag.** If the run fails at `verify` (the version was not bumped, or the tag is not on `main`), no release is created. Delete the tag and tag again after fixing:
```bash
git push --delete origin vX.Y.Z
git tag -d vX.Y.Z
```

### Jobs

| Job | Runner | Token | What |
| --- | --- | --- | --- |
| `verify` | Ubuntu | read | On a tag push: the tag must be `v` + `app/package.json`'s `version`, and its commit must be on `origin/main` (`git merge-base --is-ancestor`). On a dry run: prints the version and warns if its tag already exists |
| `ci` | Windows | read | `ci.yml` called with `uses:`: the same `service` and `app` checks as on PRs |
| `build` | Windows | read + `REAL_STRIP_MAC` | Python 3.13 with `requirements.txt` and `requirements-dev.txt` (PyInstaller), Node 24, `npm ci`, `npm run dist -- --publish never`, privacy check, rename, upload as artifact |
| `publish` | Ubuntu | **write** | Only for a tag push. Downloads the artifact, fails if a release for the tag exists, `gh release create --draft --verify-tag --generate-notes` |

**Why `build` and `publish` are split.** The job that holds the strip address secret and runs all the build tools (npm packages, PyInstaller, electron-builder) can only read the repository. The job that can write runs none of them: no checkout, only `gh` and the checked installer. A compromised build dependency could at worst produce a bad draft, which the author reviews before publishing.

**Why the tests run again.** The tag could point at a commit whose CI run failed or never ran. Calling `ci.yml` checks exactly the commit being built, and keeps one definition of the checks. Waiting for the existing CI run through the checks API was the alternative: more code, and a dry run on a branch would have nothing to wait for.

**`--publish never`.** electron-builder publishes to GitHub by itself when it sees a tag build in CI and a token. The build job has no token for it, but the flag makes it certain: publishing happens only in `publish`. `npm run dist -- …` passes the flag to the last command of the script, `electron-builder`.

**The Electron binary.** npm 11 does not run dependencies' install scripts without approval, so after `npm ci` `node_modules/electron` has no Electron binary. electron-builder does not need it: it reads the version from `node_modules/electron/package.json` and downloads its own Electron zip (checked with a local build). So the workflow has no extra step for it.

**Draft, not published.** A tag push is public at once, but the release is not: the author checks the draft first. Drafts do not own their tag, so `gh release create` would add a second draft for the same tag; `publish` fails first if any release (draft or not) already has the tag.

### Privacy check

`packaging/check_release.py` scans every file of the two folders the installer is built from, `app/dist/win-unpacked` (the app, with `app.asar`, which is an uncompressed archive) and `dist/led-service`. The installer itself is LZMA-compressed, so scanning it would find nothing. It fails when:

- the real strip address is in any file, in upper or lower case, with `:`, `-` or no separators, as UTF-8 or UTF-16LE text (how Windows programs store strings). Files are read in 1 MiB chunks that overlap, so an address split across two chunks is found too;
- a file named `.env` or `settings.json` is in the build;
- the secret `REAL_STRIP_MAC` is missing or is not a MAC address.

The address comes only from the environment, never from the command line, and the script prints only file paths and counts. GitHub also masks secret values in logs, as a second guard. The secret is added once in the repository's *Settings → Secrets and variables → Actions*. The same check on a local build:

```powershell
$env:REAL_STRIP_MAC = '<address>'
.venv\Scripts\python packaging\check_release.py app\dist\win-unpacked dist\led-service
```

Its tests (`tests/test_check_release.py`) use only `12:34:56:78:9A:BC`.

**How long it takes.** A local `npm run dist` with warm caches takes about 30 s; on a fresh runner add the downloads of Electron and NSIS and the CI checks, a few minutes in all.

## 13. Screen color

The strip follows the color of a monitor. The path of one color:

1. [capture.ts](../../app/src/renderer/src/capture.ts), in a hidden window: a small frame of the monitor, 64x36 pixels.
2. [screenColor.ts](../../app/src/shared/screenColor.ts): one color from it, smoothed.
3. [captureWindow.ts](../../app/src/main/captureWindow.ts) → [screenSync.ts](../../app/src/main/screenSync.ts) in the main process: at most one color on its way to the service.
4. The service's color stream (`stream_color`), which writes to the strips; see the [service walkthrough](../service/walkthrough.md).

### Why a hidden window

Electron gives the picture of a monitor only to a page (`getDisplayMedia`), not to the main process. The window is created when screen color is switched on and destroyed when it ends, so its process does not exist the rest of the time.

- **A preload of its own** ([preload/capture.ts](../../app/src/preload/capture.ts)): it can send a color and report a failure. It has no `window.led`, so this page cannot control strips. The main process listens on `webContents.ipc`, which hears only that window.
- **The two preloads must not share code at run time.** A sandboxed preload cannot load a second file, and the bundler puts shared code into one. That is why the channel names are in [captureChannels.ts](../../app/src/shared/captureChannels.ts), not in `api.ts`.
- **Only this window may capture:** `setDisplayMediaRequestHandler` answers with the chosen monitor when the request comes from its frame, and refuses otherwise.
- **`backgroundThrottling: false` and `setInterval`:** Chromium slows down timers and frame callbacks in a hidden window; the first is switched off, the second are not used.

### From a picture to a color

A plain average of a film frame is nearly always grey-brown. So the hue comes from an average in which a pixel counts by how colorful it is, and the brightness from the plain average, with a lower limit: a black scene dims the strip but does not turn it off.

The numbers of a monitor do not suit the strip as they are, so two corrections follow. A monitor's value 128 gives about a fifth of the light of 255, while the strip gives half: without the sRGB curve every pale color comes out paler. And equal red, green and blue look bluish on the strip, so `stripWhite` lowers green and blue. By how much differs from strip to strip, so the user sets it with the "White tone" slider. Vivid colors are also made purer, because light on a wall looks paler than the same color on the screen; nearly neutral ones are not, or a cool white would turn blue.

Smoothing uses the time passed, not the number of frames, so uneven frames look the same. "Video" and "Game" are two rows of numbers in [`MODE_NUMBERS`](../../app/src/shared/screenSync.ts).

A color equal to the last one is not sent, except once a second: the strip never confirms a color, so one may be lost.

### Who decides that it is on

`ScreenSync` holds the target, but the service has the last word. When its state no longer has our stream (sleep, a removed strip, a split group) or the service is gone, screen color goes off. Those cases need no code of their own.

- **Late answers:** every start and stop gets a number, and an answer that belongs to an older number changes nothing. So a quick on and off stays off.
- **Windows ends every capture when the session is locked** (tested on 2026-12-23), and may report the end before the lock. A capture that worked is therefore opened again after a second, up to five times, before it counts as a failure; the lock event ends screen color without an error message.

### What capturing the screen costs

Measured on 2026-12-23 with `scripts/measure_capture` before building the feature: Ryzen 7 7800X3D (16 threads), RTX 4070 Ti SUPER, a 2560x1440 monitor at 164 Hz, a 1280x720 moving test picture on it, frames of 320x180. Processor figures are shares of the whole processor and memory is the private working set, both as Task Manager shows them. The limits agreed beforehand were 3% and 5%.

| | Smooth, 15 per second | Fast, 30 per second |
| --- | --- | --- |
| Processor | 0.7% | 1.2% |
| Graphics card (3D engine) | about 4% | about 7% |
| Memory while capturing | +88 MB | +91 MB |
| Memory left after stopping | +30 MB | +32 MB |

- On a still desktop the processor figure drops to 0.04%: Windows sends a frame only when the picture changes.
- Nearly all of the processor time is in Electron's main process, which copies the frames. Reading 64x36 pixels takes about 0.2 ms.
- `MediaStreamTrackProcessor` needs the same processor time (0.6% and 1.3%) and 15-25 MB more memory than drawing the video to a canvas, so the canvas is used.
- Electron's own `cumulativeCPUUsage` sometimes went down between two calls. The script therefore takes processor time from Windows.
