import { Channels, LANGUAGE_SETTINGS, type LanguageInfo, type LanguageSetting, type ServiceStatus } from '@shared/api'
import type { IpcResult } from '@shared/ipcResult'
import type { ErrorCode, LedState, ScanResult } from '@shared/protocol'
import { resolveLanguage } from './language'
import { ServiceError } from './serviceClient'
import { MAC_RE, type SettingsStore } from './settings'
import type { Supervisor } from './supervisor'

/** The part of ipcMain we use; tests pass a fake that records handlers. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void
}

export const DEFAULT_SCAN_SECONDS = 5
export const MAX_SCAN_SECONDS = 30

class InvalidArgs extends Error {}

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
    const code: ErrorCode = e instanceof ServiceError ? e.code : e instanceof InvalidArgs ? 'invalid_args' : 'internal_error'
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
export function registerIpc(
  ipc: IpcMainLike,
  supervisor: Supervisor,
  settings: SettingsStore,
  systemLanguages: () => readonly string[] = () => [],
): void {
  const on = <A extends unknown[], T>(channel: string, fn: (...args: A) => T | Promise<T>) =>
    ipc.handle(channel, (_event, ...args) => wrap(() => fn(...(args as A))))

  on(Channels.getState, (): LedState | null => supervisor.state)
  on(Channels.getServiceStatus, (): ServiceStatus => supervisor.status)

  on(Channels.setPower, (on: unknown) => {
    check(typeof on === 'boolean', 'on must be true or false')
    return supervisor.request('power', { on: on as boolean })
  })

  on(Channels.setColor, (r: unknown, g: unknown, b: unknown) => {
    check([r, g, b].every((c) => isInt(c, 0, 255)), 'color channels must be integers 0-255')
    return supervisor.request('set_color', { r: r as number, g: g as number, b: b as number })
  })

  on(Channels.setBrightness, (level: unknown) => {
    check(isInt(level, 0, 100), 'brightness must be an integer 0-100')
    return supervisor.request('set_brightness', { level: level as number })
  })

  on(Channels.scan, (seconds: unknown = DEFAULT_SCAN_SECONDS): Promise<ScanResult[]> => {
    check(typeof seconds === 'number' && seconds > 0 && seconds <= MAX_SCAN_SECONDS, `seconds must be 0-${MAX_SCAN_SECONDS}`)
    const s = seconds as number
    return supervisor.request('scan', { seconds: s }, s * 1000 + 10_000)
  })

  on(Channels.setDevice, async (address: unknown) => {
    check(address === null || (typeof address === 'string' && MAC_RE.test(address)), 'address must be a MAC address or null')
    const normalized = address === null ? null : (address as string).toUpperCase()
    const state = await supervisor.request('set_device', { address: normalized })
    // Saved only after the service accepted it, so settings never hold an
    // address the service rejected. The next (re)start passes it as --address.
    settings.update({ address: normalized })
    return state
  })

  on(Channels.setNightLightSync, async (enabled: unknown) => {
    check(typeof enabled === 'boolean', 'enabled must be true or false')
    const state = await supervisor.request('set_night_light_sync', { enabled: enabled as boolean })
    settings.update({ nightLightSync: enabled as boolean })
    return state
  })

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
    return languageInfo()
  })
}
