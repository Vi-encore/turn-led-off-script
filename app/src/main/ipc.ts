import {
  Channels,
  DEFAULT_SCAN_SECONDS,
  LANGUAGE_SETTINGS,
  MAX_SCAN_SECONDS,
  type LanguageInfo,
  type LanguageSetting,
  type ServiceStatus,
} from '@shared/api'
import {
  isThemeSetting,
  parseAccentSetting,
  resolveAccent,
  type AppearanceInfo,
  type AppearancePatch,
} from '@shared/appearance'
import type { IpcResult } from '@shared/ipcResult'
import { randomUUID } from 'node:crypto'
import type { ErrorCode, LedState, ScanResult, Target } from '@shared/protocol'
import { isSyncMode, isWarmth, type ScreenSyncInfo, type ScreenSyncPatch, type SyncTarget } from '@shared/screenSync'
import {
  applyStripsOp,
  MAC_RE,
  parseStripsOp,
  StripsOpError,
  type StripsOp,
  type StripsSettings,
} from '@shared/strips'
import { resolveLanguage } from './language'
import type { ScreenSync } from './screenSync'
import { ServiceError } from './serviceClient'
import type { SettingsStore } from './settings'
import type { Supervisor } from './supervisor'

/** The part of ipcMain we use; tests pass a fake that records handlers. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void
}

/** Up to 15 s to reach a strip that is not connected yet, plus the blinking. */
export const IDENTIFY_TIMEOUT_MS = 30_000
/** A scan's own length plus this much for the service to start and answer. */
export const SCAN_TIMEOUT_MARGIN_MS = 10_000

class InvalidArgs extends Error {}

const FORBIDDEN: IpcResult<never> = {
  ok: false,
  error: { code: 'forbidden', message: "only the app's own page may call this" },
}

function isInt(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
}

function check(condition: boolean, message: string): void {
  if (!condition) throw new InvalidArgs(message)
}

async function wrap<T>(fn: () => T | Promise<T>): Promise<IpcResult<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (e) {
    const code: ErrorCode =
      e instanceof ServiceError
        ? e.code
        : e instanceof InvalidArgs || e instanceof StripsOpError
          ? 'invalid_args'
          : 'internal_error'
    return { ok: false, error: { code, message: (e as Error).message } }
  }
}

/**
 * One handler per operation, each validating its own arguments.
 *
 * The window can only call these named operations; it can never send an
 * arbitrary command (like `shutdown`) to the service. Arguments are checked
 * here even though the service checks them too: the main process is the
 * trust boundary, and a clear `invalid_args` beats a round trip to Python.
 */
/** A target from the window: one strip, one group, or (power only) all strips. */
export function parseTarget(value: unknown, allowAll = false): Target {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const keys = Object.keys(v)
  if (keys.length === 1 && typeof v.strip === 'string' && MAC_RE.test(v.strip)) return { strip: v.strip.toUpperCase() }
  if (keys.length === 1 && typeof v.group === 'string' && v.group) return { group: v.group }
  if (keys.length === 1 && v.all === true && allowAll) return { all: true }
  throw new InvalidArgs('target must be {strip}, {group}' + (allowAll ? ' or {all: true}' : ''))
}

/**
 * Shared by the window and the tray menu: apply one change to the strips
 * and groups, save it, and send the result to the service. Saved even while
 * the service is down: the next start sends it with `configure`.
 */
export function changeStrips(
  deps: { settings: SettingsStore; supervisor: Supervisor; onStripsChanged?: (s: StripsSettings) => void },
  op: StripsOp,
): StripsSettings {
  const { strips, groups } = deps.settings.current
  // Short random ids: they only need to be unique within this PC's settings.
  const next = applyStripsOp({ strips, groups }, op, () => randomUUID().slice(0, 8))
  const saved = deps.settings.update({ strips: next.strips, groups: next.groups })
  const result = { strips: saved.strips, groups: saved.groups }
  deps.supervisor.reconfigure()
  deps.onStripsChanged?.(result)
  return result
}

/** What the window needs to paint: the settings plus what they mean right now. */
export function appearanceInfo(settings: SettingsStore, systemAccent: string | null): AppearanceInfo {
  const { theme, accent } = settings.current
  return { theme, accent, resolvedAccent: resolveAccent(accent, systemAccent), systemAccent }
}

/** `{theme?, accent?}` with at least one valid field and nothing else. */
export function parseAppearancePatch(value: unknown): AppearancePatch {
  const v = (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}) as Record<string, unknown>
  const keys = Object.keys(v)
  check(keys.length > 0 && keys.every((k) => k === 'theme' || k === 'accent'), 'patch must have theme and/or accent')
  const patch: AppearancePatch = {}
  if ('theme' in v) {
    check(isThemeSetting(v.theme), 'theme must be system, light or dark')
    patch.theme = v.theme as AppearancePatch['theme']
  }
  if ('accent' in v) {
    const accent = parseAccentSetting(v.accent)
    check(accent !== null, 'accent must be "system" or #rrggbb')
    patch.accent = accent!
  }
  return patch
}

/** `{mode?, displayId?, warmth?}` with at least one valid field and nothing else. */
export function parseScreenSyncPatch(value: unknown): ScreenSyncPatch {
  const v = (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}) as Record<string, unknown>
  const keys = Object.keys(v)
  check(
    keys.length > 0 && keys.every((k) => k === 'mode' || k === 'displayId' || k === 'warmth'),
    'patch must have mode, displayId and/or warmth',
  )
  const patch: ScreenSyncPatch = {}
  if ('mode' in v) {
    if (!isSyncMode(v.mode)) throw new InvalidArgs('mode must be smooth or fast')
    patch.mode = v.mode
  }
  if ('displayId' in v) {
    if (typeof v.displayId !== 'string' || !v.displayId) throw new InvalidArgs('displayId must be a string')
    patch.displayId = v.displayId
  }
  if ('warmth' in v) {
    if (!isWarmth(v.warmth)) throw new InvalidArgs('warmth must be an integer 0-100')
    patch.warmth = v.warmth
  }
  return patch
}

export interface IpcDeps {
  /**
   * Whether a call comes from the app's own page (the Electron event's
   * sender frame). Calls from anywhere else are refused without running.
   */
  trustedSender(event: unknown): boolean
  supervisor: Supervisor
  screenSync: Pick<ScreenSync, 'info' | 'start' | 'stop' | 'update' | 'onPowerOff'>
  settings: SettingsStore
  /** The Windows display-language list, read on every call. */
  systemLanguages?: () => readonly string[]
  autostart?: { refresh(): Promise<boolean>; set(enabled: boolean): Promise<boolean> }
  showMainWindow?: () => void
  hidePopup?: () => void
  /** After a language change: tell every window and rebuild the tray. */
  onLanguageChanged?: (info: LanguageInfo) => void
  /** The current Windows accent as #rrggbb, or null; read on every call. */
  systemAccent?: () => string | null
  /** After a theme or accent change: apply the theme and tell every window. */
  onAppearanceChanged?: (info: AppearanceInfo) => void
  /** After the strips or groups changed: tell every window and rebuild the tray. */
  onStripsChanged?: (strips: StripsSettings) => void
}

export function registerIpc(ipc: IpcMainLike, deps: IpcDeps): void {
  const {
    trustedSender,
    supervisor,
    screenSync,
    settings,
    systemLanguages = () => [],
    systemAccent = () => null,
    autostart,
    showMainWindow,
    hidePopup,
    onLanguageChanged,
    onAppearanceChanged,
  } = deps
  const on = <A extends unknown[], T>(channel: string, fn: (...args: A) => T | Promise<T>) =>
    ipc.handle(channel, (event, ...args) =>
      trustedSender(event) ? wrap(() => fn(...(args as A))) : Promise.resolve(FORBIDDEN),
    )

  on(Channels.getState, (): LedState | null => supervisor.state)
  on(Channels.getServiceStatus, (): ServiceStatus => supervisor.status)

  on(Channels.setPower, async (target: unknown, on: unknown) => {
    const t = parseTarget(target, true)
    check(typeof on === 'boolean', 'on must be true or false')
    const state = await supervisor.request('power', { on: on as boolean, target: t })
    if (!on) screenSync.onPowerOff(t)
    return state
  })

  on(Channels.getScreenSync, (): ScreenSyncInfo => screenSync.info)

  on(Channels.setScreenSync, async (target: unknown): Promise<ScreenSyncInfo> => {
    if (target === null) screenSync.stop()
    else await screenSync.start(parseTarget(target) as SyncTarget)
    return screenSync.info
  })

  on(Channels.changeScreenSync, (patch: unknown): ScreenSyncInfo => {
    screenSync.update(parseScreenSyncPatch(patch))
    return screenSync.info
  })

  on(Channels.setColor, (target: unknown, r: unknown, g: unknown, b: unknown) => {
    const t = parseTarget(target)
    check([r, g, b].every((c) => isInt(c, 0, 255)), 'color channels must be integers 0-255')
    return supervisor.request('set_color', { r: r as number, g: g as number, b: b as number, target: t })
  })

  on(Channels.setBrightness, (target: unknown, level: unknown) => {
    const t = parseTarget(target)
    check(isInt(level, 0, 100), 'brightness must be an integer 0-100')
    return supervisor.request('set_brightness', { level: level as number, target: t })
  })

  on(Channels.identify, (address: unknown) => {
    check(typeof address === 'string' && MAC_RE.test(address), 'address must be a MAC address')
    return supervisor.request('identify', { address: (address as string).toUpperCase() }, IDENTIFY_TIMEOUT_MS)
  })

  on(Channels.scan, (seconds: unknown = DEFAULT_SCAN_SECONDS): Promise<ScanResult[]> => {
    check(typeof seconds === 'number' && seconds > 0 && seconds <= MAX_SCAN_SECONDS, `seconds must be 0-${MAX_SCAN_SECONDS}`)
    const s = seconds as number
    return supervisor.request('scan', { seconds: s }, s * 1000 + SCAN_TIMEOUT_MARGIN_MS)
  })

  on(Channels.getStrips, (): StripsSettings => ({ strips: settings.current.strips, groups: settings.current.groups }))

  on(Channels.changeStrips, (op: unknown) => changeStrips(deps, parseStripsOp(op)))

  const languageInfo = (): LanguageInfo => {
    const system = systemLanguages()
    return {
      setting: settings.current.language,
      resolved: resolveLanguage(settings.current.language, system),
      system: resolveLanguage('auto', system),
    }
  }

  on(Channels.getLanguage, languageInfo)

  on(Channels.setLanguage, (setting: unknown) => {
    check(LANGUAGE_SETTINGS.includes(setting as LanguageSetting), `setting must be one of ${LANGUAGE_SETTINGS.join(', ')}`)
    settings.update({ language: setting as LanguageSetting })
    const info = languageInfo()
    onLanguageChanged?.(info)
    return info
  })

  on(Channels.getAppearance, () => appearanceInfo(settings, systemAccent()))

  on(Channels.setAppearance, (patch: unknown) => {
    settings.update(parseAppearancePatch(patch))
    const info = appearanceInfo(settings, systemAccent())
    onAppearanceChanged?.(info)
    return info
  })

  // Re-read every time: the user may have changed the task in Task Scheduler.
  on(Channels.getAutostart, async (): Promise<boolean> => (autostart ? autostart.refresh() : false))

  on(Channels.setAutostart, async (enabled: unknown): Promise<boolean> => {
    check(typeof enabled === 'boolean', 'enabled must be true or false')
    if (!autostart) throw new Error('autostart is not available')
    return autostart.set(enabled as boolean)
  })

  on(Channels.showMainWindow, (): void => showMainWindow?.())
  on(Channels.hidePopup, (): void => hidePopup?.())
}
