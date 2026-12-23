import { BrowserWindow, desktopCapturer, screen, session } from 'electron'
import { CaptureChannels } from '@shared/captureChannels'
import type { Rgb } from '@shared/protocol'
import type { MonitorInfo } from '@shared/screenSync'
import type { CaptureOptions, ScreenCapture } from './screenSync'

export interface CaptureWindowConfig {
  preload: string
  /** Load capture.html with this query, and keep the window on it. */
  load(win: BrowserWindow, query: Record<string, string>): void
}

/** The monitors as Windows has them now. */
export function listMonitors(): MonitorInfo[] {
  const primary = screen.getPrimaryDisplay().id
  return screen.getAllDisplays().map((d) => ({
    id: String(d.id),
    name: d.label,
    width: Math.round(d.size.width * d.scaleFactor),
    height: Math.round(d.size.height * d.scaleFactor),
    primary: d.id === primary,
  }))
}

/** A color from the capture page, or null if it is anything else. */
export function parseColor(args: unknown[]): Rgb | null {
  const ok = args.length === 3 && args.every((c) => Number.isInteger(c) && (c as number) >= 0 && (c as number) <= 255)
  return ok ? (args as Rgb) : null
}

/**
 * Capture a monitor in a hidden window of its own. The window, with its
 * process, exists only as long as the capture.
 */
export function openCaptureWindow(config: CaptureWindowConfig, options: CaptureOptions): ScreenCapture {
  const { monitor, look, onColor, onFailure } = options
  const win = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    title: 'LED Strip',
    webPreferences: {
      preload: config.preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // It is never shown, and its timers must not slow down because of that.
      backgroundThrottling: false,
    },
  })
  const page = win.webContents
  const display = session.defaultSession

  // Chromium asks which screen to capture. Only this window gets an answer;
  // without a handler nobody does.
  display.setDisplayMediaRequestHandler((request, callback) => {
    // `null` refuses; the types do not say it for a request with video.
    const refuse = () => callback(null)
    if (win.isDestroyed() || request.frame !== page.mainFrame) return refuse()
    desktopCapturer
      .getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        const source = sources.find((s) => s.display_id === monitor.id)
        if (source) callback({ video: source })
        else refuse()
      })
      .catch(refuse)
  })

  const onRemoved = (_event: unknown, removed: Electron.Display) => {
    if (String(removed.id) === monitor.id) onFailure('the monitor was unplugged')
  }
  screen.on('display-removed', onRemoved)

  // page.ipc hears only this window, so no other page can send a color.
  page.ipc.on(CaptureChannels.color, (_event, ...args: unknown[]) => {
    const color = parseColor(args)
    if (color) onColor(color)
  })
  page.ipc.on(CaptureChannels.failed, (_event, reason: unknown) => onFailure(String(reason).slice(0, 200), true))
  page.on('render-process-gone', (_event, details) => onFailure(`the capture page is gone (${details.reason})`))
  page.on('did-fail-load', (_event, _code, description) => onFailure(`the capture page did not load (${description})`))

  config.load(win, { mode: look.mode, warmth: String(look.warmth) })

  return {
    setLook: (next) => {
      if (!win.isDestroyed()) page.send(CaptureChannels.look, next)
    },
    close: () => {
      screen.off('display-removed', onRemoved)
      display.setDisplayMediaRequestHandler(null)
      if (!win.isDestroyed()) win.destroy()
    },
  }
}
