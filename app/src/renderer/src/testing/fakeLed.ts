import { vi } from 'vitest'
import type { Language, LanguageInfo, LanguageSetting, LedApi, ServiceStatus } from '@shared/api'
import type { LedState } from '@shared/protocol'

export function sampleState(overrides: Partial<LedState> = {}): LedState {
  return {
    address: '12:34:56:78:9A:BC',
    connection: 'connected',
    power: false,
    color: [255, 140, 60],
    brightness: 60,
    night_light: { active: false, sync: true },
    ...overrides,
  }
}

/** A window.led stand-in whose events tests can fire by hand. */
/** What the fake main process answers for a setting, on a system whose language is `system`. */
export function languageInfo(setting: LanguageSetting, system: Language = 'uk'): LanguageInfo {
  return { setting, resolved: setting === 'auto' ? system : setting, system }
}

export function installFakeLed(
  initial: { status?: ServiceStatus; state?: LedState | null; language?: LanguageSetting } = {},
) {
  const stateListeners = new Set<(s: LedState) => void>()
  const statusListeners = new Set<(s: ServiceStatus) => void>()
  const languageListeners = new Set<(i: LanguageInfo) => void>()
  let autostart = false
  const led = {
    getState: vi.fn(async () => (initial.state === undefined ? sampleState() : initial.state)),
    getServiceStatus: vi.fn(async () => initial.status ?? ({ kind: 'ready' } as ServiceStatus)),
    setPower: vi.fn(async (on: boolean) => sampleState({ power: on })),
    setColor: vi.fn(async () => sampleState()),
    setBrightness: vi.fn(async () => sampleState()),
    scan: vi.fn(async () => []),
    setDevice: vi.fn(async () => sampleState()),
    setNightLightSync: vi.fn(async () => sampleState()),
    getLanguage: vi.fn(async () => languageInfo(initial.language ?? 'auto')),
    setLanguage: vi.fn(async (setting: LanguageSetting) => languageInfo(setting)),
    onLanguage: (l: (i: LanguageInfo) => void) => (languageListeners.add(l), () => languageListeners.delete(l)),
    getAutostart: vi.fn(async () => autostart),
    setAutostart: vi.fn(async (enabled: boolean) => (autostart = enabled)),
    showMainWindow: vi.fn(async () => {}),
    hidePopup: vi.fn(async () => {}),
    onState: (l: (s: LedState) => void) => (stateListeners.add(l), () => stateListeners.delete(l)),
    onServiceStatus: (l: (s: ServiceStatus) => void) => (statusListeners.add(l), () => statusListeners.delete(l)),
  } satisfies LedApi
  window.led = led
  return {
    led,
    emitState: (s: LedState) => stateListeners.forEach((l) => l(s)),
    emitStatus: (s: ServiceStatus) => statusListeners.forEach((l) => l(s)),
    emitLanguage: (i: LanguageInfo) => languageListeners.forEach((l) => l(i)),
    /** Windows' startup list changed outside the app. */
    setSystemAutostart: (enabled: boolean) => (autostart = enabled),
  }
}

/** The shape window.led rejects with (see LedError). */
export function ledError(code: string, message = code) {
  return { code, message }
}
