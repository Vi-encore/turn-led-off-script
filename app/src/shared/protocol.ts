/**
 * The JSON-lines protocol spoken by the Python service (protocol v1).
 * See openspec/specs/service-protocol/spec.md and service/app.py.
 *
 * This file is shared by main, preload and renderer, so a wrong command
 * name or parameter shape is a compile error in any of them.
 */

export const PROTOCOL_VERSION = 1

export type Connection = 'connected' | 'connecting' | 'disconnected' | 'no_device'

export type Rgb = [r: number, g: number, b: number]

export interface LedState {
  address: string | null
  connection: Connection
  /** null until the service has seen the strip's state at least once */
  power: boolean | null
  color: Rgb | null
  brightness: number | null
  night_light: { active: boolean; sync: boolean }
}

export interface ScanResult {
  address: string
  name: string | null
  rssi: number | null
  likely_strip: boolean
}

/** Every command with its params and result type. */
export interface Commands {
  get_state: { params: undefined; result: LedState }
  power: { params: { on: boolean }; result: LedState }
  set_color: { params: { r: number; g: number; b: number }; result: LedState }
  set_brightness: { params: { level: number }; result: LedState }
  scan: { params: { seconds: number }; result: ScanResult[] }
  set_device: { params: { address: string | null }; result: LedState }
  set_night_light_sync: { params: { enabled: boolean }; result: LedState }
  shutdown: { params: undefined; result: null }
}

export type CommandName = keyof Commands

export type ServiceErrorCode =
  | 'bad_request'
  | 'unknown_command'
  | 'invalid_params'
  | 'not_connected'
  | 'no_device'
  | 'bluetooth_unavailable'
  | 'internal_error'

/** Errors produced by the app itself, not by the service. */
export type ClientErrorCode = 'timeout' | 'service_unavailable' | 'invalid_args'

export type ErrorCode = ServiceErrorCode | ClientErrorCode

export interface ErrorInfo {
  code: ErrorCode
  message: string
}

export interface Request {
  id: number
  cmd: CommandName
  params?: object
}

export type Response =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: ErrorInfo }

export type ServiceEvent =
  | { event: 'ready'; data: { protocol: number } }
  | { event: 'state'; data: LedState }

export type Message = Response | ServiceEvent

/** Narrow an arbitrary parsed JSON value to a protocol message. */
export function asMessage(value: unknown): Message | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  if (typeof v.event === 'string') return v as unknown as ServiceEvent
  if (typeof v.id === 'number' && typeof v.ok === 'boolean') return v as unknown as Response
  return null
}
