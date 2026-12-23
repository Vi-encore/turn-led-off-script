/**
 * The JSON-lines protocol spoken by the Python service (protocol v2).
 * See openspec/specs/service-protocol/spec.md and service/app.py.
 *
 * This file is shared by main, preload and renderer, so a wrong command
 * name or parameter shape is a compile error in any of them.
 */

export const PROTOCOL_VERSION = 2

/** `released`: the user switched the strip's connection off. */
export type Connection = 'connected' | 'connecting' | 'disconnected' | 'no_device' | 'released'

export type Rgb = [r: number, g: number, b: number]

export interface StripState {
  address: string
  connection: Connection
  /** null until the service has sent a power command at least once */
  power: boolean | null
  color: Rgb | null
  brightness: number | null
  group: string | null
}

export type GroupPower = 'on' | 'off' | 'partial'

export interface GroupState {
  id: string
  joined: boolean
  members: string[]
  /** How many members are connected. */
  connected: number
  power: GroupPower
  /** The members' shared value, `mixed` when they differ, null when unknown. */
  color: Rgb | 'mixed' | null
  brightness: number | 'mixed' | null
}

export interface LedState {
  strips: StripState[]
  groups: GroupState[]
  night_light: { active: boolean }
  /** The target of the running color stream, null when none runs. */
  stream: Target | null
}

/** Where a command goes. `all` is accepted only by `power`. */
export type Target = { strip: string } | { group: string } | { all: true }

/** One strip as the service sees it in `configure`. */
export interface StripConfig {
  address: string
  group: string | null
  night_light: boolean
  off_with_pc: boolean
  connected: boolean
}

export interface GroupConfig {
  id: string
  joined: boolean
  night_light: boolean
  off_with_pc: boolean
}

export interface ServiceConfig {
  strips: StripConfig[]
  groups: GroupConfig[]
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
  configure: { params: ServiceConfig; result: LedState }
  power: { params: { on: boolean; target: Target }; result: LedState }
  set_color: { params: { r: number; g: number; b: number; target: Target }; result: LedState }
  set_brightness: { params: { level: number; target: Target }; result: LedState }
  identify: { params: { address: string }; result: LedState }
  /** Take a strip or group over with a stream of colors that are not remembered (screen color). */
  stream_start: { params: { target: Target }; result: LedState }
  stream_color: { params: { r: number; g: number; b: number }; result: null }
  /** Give the strips their own color and power back. */
  stream_stop: { params: undefined; result: LedState }
  scan: { params: { seconds: number }; result: ScanResult[] }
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
  | 'no_stream'
  | 'internal_error'

/** Errors produced by the app itself, not by the service. */
/** `forbidden`: an IPC call that did not come from the app's own page. */
export type ClientErrorCode = 'timeout' | 'service_unavailable' | 'invalid_args' | 'forbidden'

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
