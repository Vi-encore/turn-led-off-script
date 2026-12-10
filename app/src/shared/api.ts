import type { ErrorInfo, LedState, ScanResult } from './protocol'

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
  | { kind: 'restarting'; error: string; retryInMs: number }
  | { kind: 'failed'; error: string }
  | { kind: 'stopped' }

/** What the preload script exposes to the window as `window.led`. */
export interface LedApi {
  getState(): Promise<LedState | null>
  getServiceStatus(): Promise<ServiceStatus>
  setPower(on: boolean): Promise<LedState>
  setColor(r: number, g: number, b: number): Promise<LedState>
  setBrightness(level: number): Promise<LedState>
  scan(seconds?: number): Promise<ScanResult[]>
  setDevice(address: string | null): Promise<LedState>
  setNightLightSync(enabled: boolean): Promise<LedState>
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
  scan: 'led:scan',
  setDevice: 'led:set-device',
  setNightLightSync: 'led:set-night-light-sync',
  state: 'led:state',
  serviceStatus: 'led:service-status',
} as const
