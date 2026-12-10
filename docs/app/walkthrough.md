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

- **Handshake.** Commands are refused until the `ready` event arrives. If `ready` reports a protocol version other than 1, the client reports a fatal error instead of guessing.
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
- **Fresh settings on restart.** `spawn` is a function, called on every (re)start. A restart therefore always uses the latest settings (address, sync).

### 3.4 Starting Python: `serviceProcess`

File: [src/main/serviceProcess.ts](../../app/src/main/serviceProcess.ts).

- **`python.exe`, not `pythonw.exe`.** pythonw has no stdin/stdout, and the service would run in standalone mode, deaf to us.
- **`cwd` is the repo root**, because `python -m service` finds the package relative to the working directory.
- **`windowsHide: true`** stops a console window from flashing up.
- **A missing interpreter becomes a readable error** ("Python not found at …"), shown in the window instead of a cryptic `spawn ENOENT`.

---

## 4. Settings and logs

### Settings

File: [src/main/settings.ts](../../app/src/main/settings.ts).

The app owns three settings: the chosen strip address, whether Night Light sync is on, and the window language. They live in `settings.json` in Electron's `userData` folder. The first two are passed to the service as flags (`--address`, `--no-night-light-sync`) on every start; the language is only the app's business (see [Languages](#languages)).

- **Why the sync setting is a start-up flag** and not a command sent after `ready`: the service decides at start whether to turn the strip on for Night Light. A command would arrive too late.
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

### IPC handlers in the main process

File: [src/main/ipc.ts](../../app/src/main/ipc.ts).

`ipcMain.handle(channel, fn)` registers a function the page can call and await, through the preload.

- **One channel per operation** (`led:set-power`, `led:set-color`, ...), not one generic "send any command" channel. The page can never send `shutdown`, `set_device` with junk, or anything we did not plan for.
- **Every handler validates its arguments.** The main process is the trust boundary, so it checks even though the service checks too.
- **Handlers never throw.** They return `{ok: true, value}` or `{ok: false, error: {code, message}}`. Electron turns a thrown error into a plain string and drops our `code`, which the UI needs in order to pick a message.
- **Address and sync are saved only after the service accepted them**, so settings never hold a value the service rejected.

### Preload

File: [src/preload/index.ts](../../app/src/preload/index.ts).

`contextBridge.exposeInMainWorld('led', led)` copies the `led` object into the page as a frozen object. The page sees `window.led.setPower(true)` and nothing else: no `ipcRenderer`, no way to invoke other channels.

- **Failures are re-thrown as plain `{code, message}` objects, not `Error` instances.** contextBridge copies an `Error` into the page with only its message. A plain object keeps every field.
- **Subscriptions** (`onState`, `onServiceStatus`) wrap the listener, so the page never receives the raw IPC event (it carries a reference back to `ipcRenderer`). They return an unsubscribe function, which suits React's `useEffect` cleanup.
- **Pushing events to the page:** `state` events go from main to every window with `webContents.send` (`broadcast` in `index.ts`). Later, the tray popup will get them for free.

---

## 6. The window (React)

Entry: [src/renderer/src/App.tsx](../../app/src/renderer/src/App.tsx).

- **[`useLed`](../../app/src/renderer/src/lib/useLed.ts)** subscribes to events *first* and then fetches the current values. In the other order, an event arriving between the fetch and the subscription would be lost. A fetched value is used only if no event has arrived yet, since an event is always newer.
- **[`describeStatus`](../../app/src/renderer/src/lib/status.ts)** turns the service status plus the strip connection into one header line, and decides whether the controls are enabled. It is a pure function, so every combination is unit-tested.
- **[`PowerToggle`](../../app/src/renderer/src/components/PowerToggle.tsx)** is deliberately *not optimistic*. It always shows the strip's real state from the service, and only marks itself busy while a request is in flight. When a command fails, nothing has to be rolled back, because it never pretended.
- **Color and brightness while dragging** ([`useLiveControl`](../../app/src/renderer/src/lib/useLiveControl.ts) + [`throttle`](../../app/src/renderer/src/lib/throttle.ts)):
  - Input events fire ~60 times a second. The throttle sends at most one every 60 ms, always including the final value, so the strip follows the drag and ends exactly where it stopped.
  - The service coalesces too (latest value wins, at most one write per 50 ms), so a few extra requests do no harm.
  - During the drag, and 500 ms after it, the control shows its *own* value and ignores incoming state. Responses for older values are still arriving, and applying them would make the handle jump backwards.
- **[`DevicePanel`](../../app/src/renderer/src/components/DevicePanel.tsx)** scans for 5 s, sorts likely strips first and then by signal, and on "Вибрати" calls `setDevice`. The main process remembers the address.
- **Errors** are shown as short messages ([`useToasts`](../../app/src/renderer/src/lib/useToasts.ts)) that disappear after 4 s. [`errorMessage`](../../app/src/renderer/src/lib/status.ts) maps protocol codes to text in the current language.
- **Styling** ([styles.css](../../app/src/renderer/src/styles.css)) uses plain CSS with variables and follows the OS light/dark setting through `prefers-color-scheme`. A theme switch and accent color will only need to change the variables.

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

---

## 7. Lifecycle: start, quit, one instance

File: [src/main/index.ts](../../app/src/main/index.ts).

- **Single instance.** `app.requestSingleInstanceLock()` makes a second launch exit and focus the first window. Two apps would mean two services fighting over the strip's single Bluetooth connection.
- **Quit.** `before-quit` cannot wait for async work, so the handler cancels the quit, awaits `supervisor.stop()`, and then calls `app.exit()`. No service process is left behind.
- **Windows shutdown** comes in two steps, and the app handles both:
  1. **`query-session-end`** (WM_QUERYENDSESSION, "may the session end?"). Windows asks the service first, because it raised its shutdown priority, and the service switches the strip off. Windows may then terminate the service at once. The first hardware test caught exactly that: the supervisor saw a "crash" and tried to start a new service in the middle of the shutdown. So on this event the app calls `supervisor.pauseRestarts()`, and a dying service is no longer restarted. If the shutdown gets cancelled (some other app refused it), no second step follows, and after 60 s `resumeRestarts()` brings the service back.
  2. **`session-end`** (WM_ENDSESSION, "the session is ending now"). The app closes the service's stdin and never kills it (see 3.3).
  3. **And when neither event arrives in time.** The service, started by Electron, is a console program with a hidden console. At shutdown, Windows terminates console programs with a separate console signal about 15 ms after asking the windows. The second hardware test showed that this happens before Electron has seen any session event, so the app still tried a restart. Two safeguards cover this:
     - the service handles that console signal too, switching the strip off before it returns;
     - the supervisor recognizes the exit codes Windows uses for such kills (`0x40010004`, `0xC000013A`, see `WINDOWS_TERMINATED_EXIT_CODES` in [supervisor.ts](../../app/src/main/supervisor.ts)) and waits 60 s before restarting. If the PC really shuts down, the app is gone long before that.
---

## 8. Tests

Run `npm test` in `app/`.

| What | File(s) | How |
| --- | --- | --- |
| Line splitting, UTF-8 | `lineDecoder.test.ts` | Plain unit tests |
| Protocol client | `serviceClient.test.ts` | Fake child process, fake timers |
| Restart/backoff/stop | `supervisor.test.ts` | Fake child, fake timers (minutes pass instantly) |
| Settings, log | `settings.test.ts`, `logger.test.ts` | Temp folders |
| Language choice | `language.test.ts` | Plain unit tests over system-language lists |
| IPC validation | `ipc.test.ts` | Fake `ipcMain`, fake supervisor |
| Real service | `serviceProcess.test.ts` | Starts `.venv` Python with a fake address; skipped without `.venv` |
| UI logic and components | `src/renderer/src/**/*.test.ts(x)` | jsdom + Testing Library, with a fake `window.led` ([testing/fakeLed.ts](../../app/src/renderer/src/testing/fakeLed.ts)) |

Things tests cannot cover are checked by hand on the real strip: live dragging, PC shutdown, a crash in Task Manager. They are listed in the change's `tasks.md`, group 8.
