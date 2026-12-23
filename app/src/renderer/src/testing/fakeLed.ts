import { vi } from 'vitest'
import type { Language, LanguageInfo, LanguageSetting, LedApi, ServiceStatus } from '@shared/api'
import { resolveAccent, type AppearanceInfo, type AppearancePatch } from '@shared/appearance'
import type { LedState, StripState } from '@shared/protocol'
import type { ScreenSyncInfo, ScreenSyncPatch, SyncTarget } from '@shared/screenSync'
import { applyStripsOp, type StripSetting, type StripsOp, type StripsSettings } from '@shared/strips'

export const SAMPLE_ADDRESS = '12:34:56:78:9A:BC'

export function sampleStrip(overrides: Partial<StripState> = {}): StripState {
  return {
    address: SAMPLE_ADDRESS,
    connection: 'connected',
    power: false,
    color: [255, 140, 60],
    brightness: 60,
    group: null,
    ...overrides,
  }
}

/** One strip, off, connected; `strip` changes that strip. */
export function sampleState(strip: Partial<StripState> = {}, overrides: Partial<LedState> = {}): LedState {
  return { strips: [sampleStrip(strip)], groups: [], night_light: { active: false }, stream: null, ...overrides }
}

/** One strip with Night Light checked, as migrated from the first version. */
export function sampleStrips(overrides: Partial<StripSetting> = {}): StripsSettings {
  return {
    strips: [{ address: SAMPLE_ADDRESS, name: '', group: null, nightLight: true, offWithPc: true, connected: true, ...overrides }],
    groups: [],
  }
}

/** A window.led stand-in whose events tests can fire by hand. */
/** What the fake main process answers for a setting, on a system whose language is `system`. */
export function languageInfo(setting: LanguageSetting, system: Language = 'uk'): LanguageInfo {
  return { setting, resolved: setting === 'auto' ? system : setting, system }
}

/** Default look: system theme, the violet accent, Windows accent blue. */
export function appearanceInfo(overrides: Partial<AppearanceInfo> = {}): AppearanceInfo {
  const info: AppearanceInfo = { theme: 'system', accent: '#6c5ce7', resolvedAccent: '#6c5ce7', systemAccent: '#0078d4', ...overrides }
  return { ...info, resolvedAccent: overrides.resolvedAccent ?? resolveAccent(info.accent, info.systemAccent) }
}

/** Screen color off, one monitor. */
export function screenSyncInfo(overrides: Partial<ScreenSyncInfo> = {}): ScreenSyncInfo {
  const monitors = [{ id: '1', name: 'Main', width: 2560, height: 1440, primary: true }]
  return { target: null, mode: 'smooth', warmth: 60, monitors, displayId: '1', captureFailed: false, ...overrides }
}

export function installFakeLed(
  initial: {
    status?: ServiceStatus
    state?: LedState | null
    strips?: StripsSettings
    language?: LanguageSetting
    appearance?: AppearanceInfo
    screenSync?: ScreenSyncInfo
  } = {},
) {
  let strips = initial.strips ?? sampleStrips()
  const stripsListeners = new Set<(s: StripsSettings) => void>()
  const stateListeners = new Set<(s: LedState) => void>()
  const statusListeners = new Set<(s: ServiceStatus) => void>()
  const languageListeners = new Set<(i: LanguageInfo) => void>()
  const appearanceListeners = new Set<(i: AppearanceInfo) => void>()
  let appearance = initial.appearance ?? appearanceInfo()
  const screenSyncListeners = new Set<(i: ScreenSyncInfo) => void>()
  let screenSync = initial.screenSync ?? screenSyncInfo()
  const emitScreenSync = (patch: Partial<ScreenSyncInfo>) => {
    screenSync = { ...screenSync, ...patch }
    screenSyncListeners.forEach((l) => l(screenSync))
    return screenSync
  }
  let autostart = false
  const led = {
    getState: vi.fn(async () => (initial.state === undefined ? sampleState() : initial.state)),
    getServiceStatus: vi.fn(async () => initial.status ?? ({ kind: 'ready' } as ServiceStatus)),
    setPower: vi.fn(async (_target: unknown, on: boolean) => sampleState({ power: on })),
    setColor: vi.fn(async () => sampleState()),
    setBrightness: vi.fn(async () => sampleState()),
    identify: vi.fn(async () => sampleState()),
    scan: vi.fn(async () => []),
    getStrips: vi.fn(async () => strips),
    changeStrips: vi.fn(async (op: StripsOp) => {
      strips = applyStripsOp(strips, op, () => 'g' + Math.random().toString(36).slice(2, 8))
      stripsListeners.forEach((l) => l(strips))
      return strips
    }),
    onStrips: (l: (s: StripsSettings) => void) => (stripsListeners.add(l), () => stripsListeners.delete(l)),
    getLanguage: vi.fn(async () => languageInfo(initial.language ?? 'auto')),
    setLanguage: vi.fn(async (setting: LanguageSetting) => languageInfo(setting)),
    onLanguage: (l: (i: LanguageInfo) => void) => (languageListeners.add(l), () => languageListeners.delete(l)),
    getAppearance: vi.fn(async () => appearance),
    setAppearance: vi.fn(async (patch: AppearancePatch) => {
      appearance = appearanceInfo({ ...appearance, ...patch, resolvedAccent: undefined })
      return appearance
    }),
    onAppearance: (l: (i: AppearanceInfo) => void) => (appearanceListeners.add(l), () => appearanceListeners.delete(l)),
    getScreenSync: vi.fn(async () => screenSync),
    setScreenSync: vi.fn(async (target: SyncTarget | null) => emitScreenSync({ target })),
    changeScreenSync: vi.fn(async (patch: ScreenSyncPatch) => emitScreenSync(patch)),
    onScreenSync: (l: (i: ScreenSyncInfo) => void) => (screenSyncListeners.add(l), () => screenSyncListeners.delete(l)),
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
    emitScreenSync,
    emitAppearance: (i: AppearanceInfo) => appearanceListeners.forEach((l) => l(i)),
    /** Windows' startup list changed outside the app. */
    setSystemAutostart: (enabled: boolean) => (autostart = enabled),
  }
}

/** The shape window.led rejects with (see LedError). */
export function ledError(code: string, message = code) {
  return { code, message }
}
