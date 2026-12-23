import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { Channels, type LedApi, type LedError, type ServiceStatus } from '@shared/api'
import type { IpcResult } from '@shared/ipcResult'
import type { LanguageInfo } from '@shared/api'
import type { AppearanceInfo } from '@shared/appearance'
import type { LedState } from '@shared/protocol'
import type { ScreenSyncInfo } from '@shared/screenSync'
import type { StripsSettings } from '@shared/strips'

/**
 * The bridge between the window and the main process.
 *
 * The preload runs in an isolated world (contextIsolation) with only a few
 * Electron modules available (sandbox). contextBridge copies `led` into the
 * page as a frozen object: the page can call these functions but cannot
 * reach ipcRenderer itself, so it cannot invoke any other channel.
 */
async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (result.ok) return result.value
  // Reject with a plain object, not an Error: contextBridge copies an Error
  // into the page as a bare Error with only its message, dropping `code`.
  // A plain object crosses the bridge with every field intact.
  const error: LedError = { code: result.error.code, message: result.error.message }
  throw error
}

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  // Wrap the listener: never hand the page the raw IpcRendererEvent, which
  // carries a reference to ipcRenderer (`event.sender`).
  const wrapped = (_event: IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.removeListener(channel, wrapped)
}

const led: LedApi = {
  getState: () => invoke(Channels.getState),
  getServiceStatus: () => invoke(Channels.getServiceStatus),
  setPower: (target, on) => invoke(Channels.setPower, target, on),
  setColor: (target, r, g, b) => invoke(Channels.setColor, target, r, g, b),
  setBrightness: (target, level) => invoke(Channels.setBrightness, target, level),
  identify: (address) => invoke(Channels.identify, address),
  scan: (seconds) => invoke(Channels.scan, seconds),
  getStrips: () => invoke(Channels.getStrips),
  changeStrips: (op) => invoke(Channels.changeStrips, op),
  onStrips: (listener) => subscribe<StripsSettings>(Channels.strips, listener),
  getLanguage: () => invoke(Channels.getLanguage),
  setLanguage: (setting) => invoke(Channels.setLanguage, setting),
  onLanguage: (listener) => subscribe<LanguageInfo>(Channels.language, listener),
  getAppearance: () => invoke(Channels.getAppearance),
  setAppearance: (patch) => invoke(Channels.setAppearance, patch),
  onAppearance: (listener) => subscribe<AppearanceInfo>(Channels.appearance, listener),
  getScreenSync: () => invoke(Channels.getScreenSync),
  setScreenSync: (target) => invoke(Channels.setScreenSync, target),
  changeScreenSync: (patch) => invoke(Channels.changeScreenSync, patch),
  onScreenSync: (listener) => subscribe<ScreenSyncInfo>(Channels.screenSync, listener),
  getAutostart: () => invoke(Channels.getAutostart),
  setAutostart: (enabled) => invoke(Channels.setAutostart, enabled),
  showMainWindow: () => invoke(Channels.showMainWindow),
  hidePopup: () => invoke(Channels.hidePopup),
  onState: (listener) => subscribe<LedState>(Channels.state, listener),
  onServiceStatus: (listener) => subscribe<ServiceStatus>(Channels.serviceStatus, listener),
}

contextBridge.exposeInMainWorld('led', led)
