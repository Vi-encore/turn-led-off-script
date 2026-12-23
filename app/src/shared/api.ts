import type { AppearanceInfo, AppearancePatch } from './appearance'
import type { ErrorInfo, LedState, ScanResult, Target } from './protocol'
import type { ScreenSyncInfo, ScreenSyncPatch, SyncTarget } from './screenSync'
import type { StripsOp, StripsSettings } from './strips'

/**
 * Why the service is being restarted, when the window can say it in words.
 * Without a reason the window shows the technical `error` as it is.
 */
export type RestartReason = 'terminated_by_windows'

/**
 * How long a scan for strips listens, by default and at most. The service
 * has the same limit (service/discovery.py, MAX_SECONDS).
 */
export const DEFAULT_SCAN_SECONDS = 5
export const MAX_SCAN_SECONDS = 30

/** Languages the window is translated into. */
export const LANGUAGES = ['uk', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

/** The user's choice: a fixed language, or `auto` = follow Windows. */
export type LanguageSetting = 'auto' | Language
export const LANGUAGE_SETTINGS: readonly LanguageSetting[] = ['auto', ...LANGUAGES]

export interface LanguageInfo {
  setting: LanguageSetting
  /** What `setting` means right now: the language the window should use. */
  resolved: Language
  /** What `auto` would resolve to, so the selector can name it. */
  system: Language
}

/**
 * Health of the service process, as seen by the app.
 * - starting:   process spawned, waiting for `ready`
 * - ready:      commands can be sent
 * - restarting: the process exited unexpectedly; a new one starts after `retryInMs`
 * - failed:     cannot be used at all (e.g. unsupported protocol version)
 * - stopped:    the app is quitting
 */
export type ServiceStatus =
  | { kind: 'starting' }
  | { kind: 'ready' }
  | { kind: 'restarting'; error: string; retryInMs: number; reason?: RestartReason }
  | { kind: 'failed'; error: string }
  | { kind: 'stopped' }

/** What the preload script exposes to the window as `window.led`. */
export interface LedApi {
  getState(): Promise<LedState | null>
  getServiceStatus(): Promise<ServiceStatus>
  setPower(target: Target, on: boolean): Promise<LedState>
  setColor(target: Target, r: number, g: number, b: number): Promise<LedState>
  setBrightness(target: Target, level: number): Promise<LedState>
  /** Blink a strip three times, added or only found by a scan. */
  identify(address: string): Promise<LedState>
  scan(seconds?: number): Promise<ScanResult[]>
  /** The strips and groups the app remembers (names, membership, checkboxes, connection switches). */
  getStrips(): Promise<StripsSettings>
  /** Change the strips or groups; saved, sent to the service, and announced with onStrips. */
  changeStrips(op: StripsOp): Promise<StripsSettings>
  onStrips(listener: (strips: StripsSettings) => void): () => void
  getLanguage(): Promise<LanguageInfo>
  setLanguage(setting: LanguageSetting): Promise<LanguageInfo>
  /** The language changed (in this or another window). */
  onLanguage(listener: (info: LanguageInfo) => void): () => void
  getAppearance(): Promise<AppearanceInfo>
  /** Change the theme, the accent or both; saved and announced to every window. */
  setAppearance(patch: AppearancePatch): Promise<AppearanceInfo>
  /** The theme or accent changed (in a window, or the Windows accent). */
  onAppearance(listener: (info: AppearanceInfo) => void): () => void
  getScreenSync(): Promise<ScreenSyncInfo>
  /** Make a strip or group follow the color of the screen; null switches it off. */
  setScreenSync(target: SyncTarget | null): Promise<ScreenSyncInfo>
  /** Change the mode, the monitor or the warmth; remembered, and applied to a running sync. */
  changeScreenSync(patch: ScreenSyncPatch): Promise<ScreenSyncInfo>
  /** Screen color was switched, ended by itself, or its settings or the monitors changed. */
  onScreenSync(listener: (info: ScreenSyncInfo) => void): () => void
  /** Whether Windows starts the app at sign-in. */
  getAutostart(): Promise<boolean>
  setAutostart(enabled: boolean): Promise<boolean>
  /** Show and focus the main window (from the tray panel). */
  showMainWindow(): Promise<void>
  /**
   * Hide the tray panel. Not `window.close()`: a page that closes itself
   * destroys its window in Electron, and the close cannot be cancelled.
   */
  hidePopup(): Promise<void>
  onState(listener: (state: LedState) => void): () => void
  onServiceStatus(listener: (status: ServiceStatus) => void): () => void
}

/**
 * What LedApi calls reject with: a plain object (not an Error instance, see
 * the preload for why) with the protocol error code and a message.
 */
export type LedError = ErrorInfo

/** IPC channel names, in one place so main and preload cannot disagree. */
export const Channels = {
  getState: 'led:get-state',
  getServiceStatus: 'led:get-service-status',
  setPower: 'led:set-power',
  setColor: 'led:set-color',
  setBrightness: 'led:set-brightness',
  identify: 'led:identify',
  scan: 'led:scan',
  getStrips: 'led:get-strips',
  changeStrips: 'led:change-strips',
  strips: 'led:strips',
  getLanguage: 'app:get-language',
  setLanguage: 'app:set-language',
  language: 'app:language',
  getAppearance: 'app:get-appearance',
  setAppearance: 'app:set-appearance',
  appearance: 'app:appearance',
  getScreenSync: 'led:get-screen-sync',
  setScreenSync: 'led:set-screen-sync',
  changeScreenSync: 'led:change-screen-sync',
  screenSync: 'led:screen-sync',
  getAutostart: 'app:get-autostart',
  setAutostart: 'app:set-autostart',
  showMainWindow: 'app:show-main-window',
  hidePopup: 'app:hide-popup',
  state: 'led:state',
  serviceStatus: 'led:service-status',
} as const
