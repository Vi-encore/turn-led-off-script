import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, nativeTheme, powerMonitor, screen, systemPreferences } from 'electron'
import { Channels, type Language } from '@shared/api'
import { parseWindowsAccent, type AppearanceInfo } from '@shared/appearance'
import { isAppUrl } from './appUrl'
import { Autostart, startedHidden } from './autostart'
import { appearanceInfo, changeStrips, registerIpc } from './ipc'
import { resolveLanguage } from './language'
import { APP_USER_MODEL_ID, hasUserDataDir, pinnedUserData } from './identity'
import { createFileLog } from './logger'
import { listMonitors, openCaptureWindow } from './captureWindow'
import { ScreenSync } from './screenSync'
import { resolveService, spawnService } from './serviceProcess'
import { readEnvAddress, SettingsStore } from './settings'
import { computeTabs, flagsOp, toServiceConfig, type StripsSettings } from '@shared/strips'
import { SESSION_END_RESTART_DELAY_MS, Supervisor } from './supervisor'
import { POPUP_SIZE, TrayController } from './tray'
import { TRAY_TEXT } from './trayText'
import { MAIN_WINDOW_SIZE, WINDOW_BACKGROUND } from './windowConfig'

// Before anything reads userData (the single-instance lock, settings): one
// folder for the development and the installed app. See identity.ts.
const pinned = pinnedUserData(app.getPath('appData'), process.argv)
if (pinned) app.setPath('userData', pinned)
app.setAppUserModelId(APP_USER_MODEL_ID)

// Same folder the service logs to, so both logs sit side by side.
const logDir = join(process.env.LOCALAPPDATA ?? app.getPath('userData'), 'LedStrip', 'logs')
const log = createFileLog(logDir, { echo: !app.isPackaged })

// Start-up timing, to see where time goes when Windows starts the app at
// sign-in: before this line (loading the exe), or waiting for Electron.
// performance.timeOrigin is when this process's JavaScript runtime started.
const since = () => `${((Date.now() - performance.timeOrigin) / 1000).toFixed(1)} s after the runtime started`
log(`main script running, ${since()} (runtime started ${new Date(performance.timeOrigin).toISOString()})`)

// In development app.getAppPath() is the app/ folder; the Python package
// `service` and its .venv live one level up, in the repo root. The installed
// app has no repo: it runs the led-service.exe bundled in its resources.
const repoRoot = resolve(app.getAppPath(), '..')
const service = resolveService({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, repoRoot })

let mainWindow: BrowserWindow | null = null
let settings: SettingsStore
let supervisor: Supervisor
let screenSync: ScreenSync
let autostart: Autostart
let tray: TrayController | null = null
let quitting = false

/**
 * Windows shutdown, restart or log-off, in two steps:
 *
 * 1. WM_QUERYENDSESSION ('query-session-end'): "may the session end?" The
 *    service gets it first (it raised its shutdown priority) and switches the
 *    strip off; Windows may terminate it right after. From here on its death
 *    is expected, so restarts are paused. If the shutdown is cancelled (an
 *    app refused it), no WM_ENDSESSION follows, and after a minute restarts
 *    are resumed, bringing the service back.
 * 2. WM_ENDSESSION ('session-end'): the session really ends. Close the
 *    service's stdin and never kill it: it may still be finishing the
 *    power-off command.
 */
let resumeTimer: ReturnType<typeof setTimeout> | null = null

function onQuerySessionEnd(): void {
  log('Windows asks to end the session; pausing service restarts')
  supervisor?.pauseRestarts()
  if (resumeTimer) clearTimeout(resumeTimer)
  resumeTimer = setTimeout(() => supervisor?.resumeRestarts(), SESSION_END_RESTART_DELAY_MS)
}

function onSessionEnd(): void {
  log('Windows session ending')
  quitting = true
  if (resumeTimer) clearTimeout(resumeTimer)
  void supervisor?.stop({ sessionEnding: true })
}

/** Send to every open window (main window and tray panel). */
function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

const preload = join(__dirname, '../preload/index.js')
const rendererFile = join(__dirname, '../renderer/index.html')
/** The hidden page that captures the screen, with a preload of its own (no LED API). */
const capturePreload = join(__dirname, '../preload/capture.js')
const captureFile = join(__dirname, '../renderer/capture.html')
/** The page both windows load: the Vite dev server, or the built index.html. */
const appUrl = process.env.ELECTRON_RENDERER_URL || pathToFileURL(rendererFile).href

/**
 * Only the app's own page, in a main frame (not an iframe), may call the
 * LED API. The preload exposes it to whatever page a window shows, so this
 * is the second lock behind the navigation lock in loadView.
 */
function trustedSender(event: unknown): boolean {
  const frame = (event as Electron.IpcMainInvokeEvent).senderFrame
  return !!frame && frame.parent === null && isAppUrl(frame.url, appUrl)
}

/** Same security settings for every window: see docs/app/walkthrough.md, section 5. */
const webPreferences = {
  preload,
  // The page gets no Node.js and runs in Chromium's sandbox; it talks to
  // us only through the `window.led` API from the preload.
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
}

/**
 * Links must never open inside the app: no new windows, and the window
 * itself never leaves its page (a link, `location = ...`, a file dropped on
 * the window). The preload would hand its API to any page.
 */
function lockNavigation(win: BrowserWindow, pageUrl: string): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const stayOnPage = (event: Electron.Event, url: string) => {
    if (isAppUrl(url, pageUrl)) return
    event.preventDefault()
    log(`blocked navigation to ${url}`)
  }
  win.webContents.on('will-navigate', stayOnPage)
  win.webContents.on('will-redirect', stayOnPage)
}

function loadCapturePage(win: BrowserWindow, query: Record<string, string>): void {
  const dev = process.env.ELECTRON_RENDERER_URL
  lockNavigation(win, dev || pathToFileURL(captureFile).href)
  // A failed load is reported by did-fail-load; closing the window while it
  // loads rejects too, and that is not an error.
  const loading = dev ? win.loadURL(`${dev}/capture.html?${new URLSearchParams(query)}`) : win.loadFile(captureFile, { query })
  loading.catch(() => {})
}

/**
 * Both windows load the same page; `?view=popup` renders the tray panel.
 * `accent` lets the page paint the accent before its first frame; later
 * changes arrive with the `appearance` broadcast.
 */
function loadView(win: BrowserWindow, view: 'main' | 'popup'): void {
  lockNavigation(win, appUrl)
  const query = { view, accent: currentAppearance().resolvedAccent }
  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}?${new URLSearchParams(query)}`)
  } else {
    void win.loadFile(rendererFile, { query })
  }
}

/** The Windows accent as #rrggbb, or null if Windows gives none (or the call fails). */
function readSystemAccent(): string | null {
  try {
    return parseWindowsAccent(systemPreferences.getAccentColor())
  } catch {
    return null
  }
}

function currentAppearance(): AppearanceInfo {
  return appearanceInfo(settings, readSystemAccent())
}

/** Background behind the page before it paints, matching the theme in effect. */
const windowBackground = () => WINDOW_BACKGROUND[nativeTheme.shouldUseDarkColors ? 'dark' : 'light']

/** What the windows were last told, to broadcast only real changes. */
let lastAppearance = ''

/**
 * Apply the theme and tell the windows, if anything changed. `themeSource`
 * makes Chromium report the chosen mode to `prefers-color-scheme` in every
 * window, so the CSS needs no other switch.
 */
function publishAppearance(info: AppearanceInfo = currentAppearance()): void {
  if (nativeTheme.themeSource !== info.theme) nativeTheme.themeSource = info.theme
  const key = JSON.stringify(info)
  if (key === lastAppearance) return
  lastAppearance = key
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.setBackgroundColor(windowBackground())
  broadcast(Channels.appearance, info)
}

function currentLanguage(): Language {
  return resolveLanguage(settings.current.language, app.getPreferredSystemLanguages())
}

/**
 * The main window always exists, even when the app starts hidden in the
 * tray: Windows' "session ending" messages arrive through a window, and the
 * shutdown handling (see onQuerySessionEnd) depends on them.
 */
function createWindow(show: boolean): void {
  mainWindow = new BrowserWindow({
    ...MAIN_WINDOW_SIZE,
    show: false,
    autoHideMenuBar: true,
    title: 'LED Strip',
    backgroundColor: windowBackground(),
    // The installed app's windows take the icon from its exe; the
    // development version runs electron.exe, so it is set here.
    ...(app.isPackaged ? {} : { icon: join(app.getAppPath(), 'resources', 'icon.ico') }),
    webPreferences,
  })
  if (show) mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => (mainWindow = null))
  // Some Windows builds miss the accent event: check again whenever the window shows.
  mainWindow.on('show', () => publishAppearance())
  mainWindow.on('query-session-end', onQuerySessionEnd)
  mainWindow.on('session-end', onSessionEnd)

  // The close button hides the window; the app keeps running in the tray.
  mainWindow.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    mainWindow?.hide()
    if (!settings.current.trayHintShown) {
      tray?.showHint()
      settings.update({ trayHintShown: true })
    }
  })

  loadView(mainWindow, 'main')
}

function showMainWindow(): void {
  tray?.hidePopup()
  if (!mainWindow) createWindow(true)
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function createPopup(): BrowserWindow {
  const popup = new BrowserWindow({
    ...POPUP_SIZE,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'LED Strip',
    // No white flash before the page paints, in either theme.
    backgroundColor: windowBackground(),
    webPreferences,
  })
  popup.on('show', () => publishAppearance())
  // Alt+F4 on the panel: hide it instead, keep it for next time.
  popup.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    popup.hide()
  })
  loadView(popup, 'popup')
  return popup
}

function startService(): void {
  // The repo's .env only exists for the development version.
  const envAddress = app.isPackaged ? () => null : () => readEnvAddress(join(repoRoot, '.env'))
  settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'), log, envAddress)
  settings.load()
  autostart = new Autostart({
    app,
    execPath: process.execPath,
    user: `${process.env.USERDOMAIN}\\${process.env.USERNAME}`,
    schtasks: (args) =>
      new Promise((done) =>
        execFile('schtasks.exe', args, { windowsHide: true }, (error, stdout, stderr) =>
          done({ code: error ? Number(error.code ?? 1) || 1 : 0, stdout, stderr }),
        ),
      ),
    // schtasks reads task definitions as UTF-16 with a byte-order mark.
    writeTaskFile: async (xml) => {
      const file = join(app.getPath('temp'), 'led-strip-autostart.xml')
      await writeFile(file, '\ufeff' + xml, 'utf16le')
      return file
    },
    fileExists: existsSync,
    log,
  })
  supervisor = new Supervisor({
    // Called on every (re)start, so a restart picks up the latest settings.
    spawn: () => spawnService(service),
    // Read on every ready, so a restarted service gets the latest strips.
    config: () => toServiceConfig(settings.current),
    onStatus: (status) => {
      log(`service status: ${JSON.stringify(status)}`)
      broadcast(Channels.serviceStatus, status)
      screenSync.onStatus(status)
      tray?.refresh()
    },
    onState: (state) => {
      broadcast(Channels.state, state)
      screenSync.onState(state)
      tray?.refresh()
    },
    log,
  })
  screenSync = new ScreenSync({
    request: (cmd, params, timeoutMs) => supervisor.request(cmd, params, timeoutMs),
    state: () => supervisor.state,
    monitors: listMonitors,
    settings: () => settings.current.screenSync,
    saveSettings: (next) => settings.update({ screenSync: next }),
    openCapture: (options) => openCaptureWindow({ preload: capturePreload, load: loadCapturePage }, options),
    onChange: (info) => {
      broadcast(Channels.screenSync, info)
      tray?.refresh()
    },
    log,
  })
  registerIpc(ipcMain, {
    trustedSender,
    supervisor,
    screenSync,
    settings,
    // Read on every call, not cached: cheap, and always the current Windows list.
    systemLanguages: () => app.getPreferredSystemLanguages(),
    autostart,
    showMainWindow,
    hidePopup: () => tray?.hidePopup(),
    onLanguageChanged: (info) => {
      broadcast(Channels.language, info)
      tray?.refresh()
    },
    systemAccent: readSystemAccent,
    onAppearanceChanged: publishAppearance,
    onStripsChanged,
  })
  log(`starting service: ${service.command} (settings ${JSON.stringify(settings.current)})`)
  supervisor.start()
}

/** The parts of the start that need Electron to be ready. */
function checkAutostart(): void {
  void autostart
    .migrateFromRunKey()
    // An isolated test run (own --user-data-dir) must not touch the real task.
    .then(() => (hasUserDataDir(process.argv) ? undefined : autostart.adopt()))
    .then(() => autostart.refresh())
    .then(() => tray?.refresh())
    .catch((e) => log(`autostart: ${(e as Error).message}`))
}

function onStripsChanged(strips: StripsSettings): void {
  broadcast(Channels.strips, strips)
  tray?.refresh()
}

/** The tray's Night Light checkbox: only shown with a single tab, so it sets that tab. */
function setOnlyTabNightLight(enabled: boolean): void {
  const tabs = computeTabs(settings.current)
  if (tabs.length !== 1) return
  changeStrips({ settings, supervisor, onStripsChanged }, flagsOp(tabs[0], { nightLight: enabled }))
}

/** The tray's screen color checkbox: like Night Light, only with a single tab. */
async function setOnlyTabScreenColor(on: boolean): Promise<void> {
  if (!on) return screenSync.stop()
  const tabs = computeTabs(settings.current)
  if (tabs.length !== 1) return
  const [tab] = tabs
  await screenSync.start(tab.kind === 'group' ? { group: tab.id } : { strip: tab.address })
}

function createTray(): void {
  const report = (what: string) => (e: unknown) => log(`tray: ${what} failed: ${(e as Error)?.message ?? e}`)
  tray = new TrayController({
    text: () => TRAY_TEXT[currentLanguage()],
    status: () => supervisor.status,
    state: () => supervisor.state,
    autostart: () => autostart.enabled,
    syncing: () => screenSync.syncing,
    strips: () => settings.current,
    createPopup,
    log,
    actions: {
      openWindow: showMainWindow,
      setPower: (on) =>
        void supervisor
          .request('power', { on, target: { all: true } })
          .then(() => {
            if (!on) screenSync.onPowerOff({ all: true })
          })
          .catch(report('power')),
      setNightLight: (enabled) => {
        try {
          setOnlyTabNightLight(enabled)
        } catch (e) {
          report('night light')(e)
        }
      },
      setScreenColor: (on) => void setOnlyTabScreenColor(on).catch(report('screen color')).finally(() => tray?.refresh()),
      setAutostart: (enabled) =>
        void autostart
          .set(enabled)
          .catch(report('autostart'))
          .finally(() => tray?.refresh()),
      quit: () => app.quit(),
    },
  })
}

// Two app instances would start two services fighting over the strip's
// single Bluetooth connection. The second launch just shows the first.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())

  // The service does not need Electron, only Node: start it now, so Python
  // starts while Electron gets ready. At sign-in, when Windows starts many
  // programs at once, that saves seconds before the strip comes on.
  startService()

  void app.whenReady().then(() => {
    log(`Electron ready, ${since()}`)
    log(`system languages: ${app.getPreferredSystemLanguages().join(', ')}`)
    // Before any window exists, so each opens in the chosen theme.
    publishAppearance()
    // The Windows accent or app mode changed while we run.
    systemPreferences.on('accent-color-changed', () => publishAppearance())
    nativeTheme.on('updated', () => publishAppearance())
    // Windows ends every capture when the session is locked (measured).
    powerMonitor.on('lock-screen', () => screenSync.stop('the session was locked'))
    screen.on('display-added', () => screenSync.onMonitorsChanged())
    screen.on('display-removed', () => screenSync.onMonitorsChanged())
    screen.on('display-metrics-changed', () => screenSync.onMonitorsChanged())
    checkAutostart()
    createTray()
    const hidden = startedHidden(process.argv)
    if (hidden) log('started by Windows at sign-in: staying in the tray')
    createWindow(!hidden)
  })

  // Windows are hidden, not closed, so this only happens while quitting.
  // The listener must exist: without it Electron quits on its own.
  app.on('window-all-closed', () => {})

  // Quit (tray menu) = stop the service first. before-quit can't be awaited,
  // so cancel this quit, stop the service, then exit for real.
  app.on('before-quit', (event) => {
    if (quitting || !supervisor) return
    quitting = true
    event.preventDefault()
    log('app quitting, stopping service')
    void supervisor.stop().finally(() => {
      tray?.destroy()
      app.exit(0)
    })
  })
}
