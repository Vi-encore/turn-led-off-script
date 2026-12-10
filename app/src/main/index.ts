import { join, resolve } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { Channels } from '@shared/api'
import { registerIpc } from './ipc'
import { createFileLog } from './logger'
import { resolvePython, spawnService } from './serviceProcess'
import { SettingsStore } from './settings'
import { Supervisor } from './supervisor'

// Same folder the service logs to, so both logs sit side by side.
const logDir = join(process.env.LOCALAPPDATA ?? app.getPath('userData'), 'LedStrip', 'logs')
const log = createFileLog(logDir, { echo: !app.isPackaged })

// In development app.getAppPath() is the app/ folder; the Python package
// `service` and its .venv live one level up, in the repo root.
const repoRoot = resolve(app.getAppPath(), '..')
const python = resolvePython(repoRoot)

let mainWindow: BrowserWindow | null = null
let settings: SettingsStore
let supervisor: Supervisor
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
  resumeTimer = setTimeout(() => supervisor?.resumeRestarts(), 60_000)
}

function onSessionEnd(): void {
  log('Windows session ending')
  quitting = true
  if (resumeTimer) clearTimeout(resumeTimer)
  void supervisor?.stop({ sessionEnding: true })
}

/** Send to every open window (later: the tray popup too). */
function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 680,
    minWidth: 420,
    minHeight: 520,
    show: false,
    autoHideMenuBar: true,
    title: 'LED Strip',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // The page gets no Node.js and runs in Chromium's sandbox; it talks to
      // us only through the `window.led` API from the preload.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => (mainWindow = null))
  mainWindow.on('query-session-end', onQuerySessionEnd)
  mainWindow.on('session-end', onSessionEnd)

  // Links must never open inside the app window.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function startService(): void {
  settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'), log)
  settings.load()
  supervisor = new Supervisor({
    // Called on every (re)start, so a restart picks up the latest settings.
    spawn: () => spawnService({ repoRoot, python, settings: settings.current }),
    onStatus: (status) => {
      log(`service status: ${JSON.stringify(status)}`)
      broadcast(Channels.serviceStatus, status)
    },
    onState: (state) => broadcast(Channels.state, state),
    log,
  })
  // Read on every call, not cached: cheap, and always the current Windows list.
  registerIpc(ipcMain, supervisor, settings, () => app.getPreferredSystemLanguages())
  log(`starting service: ${python} (settings ${JSON.stringify(settings.current)})`)
  log(`system languages: ${app.getPreferredSystemLanguages().join(', ')}`)
  supervisor.start()
}

// Two app instances would start two services fighting over the strip's
// single Bluetooth connection. The second launch just focuses the first.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  void app.whenReady().then(() => {
    startService()
    createWindow()
  })

  app.on('window-all-closed', () => app.quit())

  // Quit = stop the service first. before-quit can't be awaited, so cancel
  // this quit, stop the service, then exit for real.
  app.on('before-quit', (event) => {
    if (quitting || !supervisor) return
    quitting = true
    event.preventDefault()
    log('app quitting, stopping service')
    void supervisor.stop().finally(() => app.exit(0))
  })
}
