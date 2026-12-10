import type { ServiceStatus } from '@shared/api'
import type { Connection, ErrorCode } from '@shared/protocol'
import type { Messages } from '../i18n/messages'

export type Tone = 'ok' | 'busy' | 'warn' | 'error' | 'idle'

export interface StatusView {
  text: string
  detail?: string
  tone: Tone
  /** Power, color and brightness can be used. */
  controlsEnabled: boolean
}

/**
 * One status line for the header, from the service health and the shown
 * tab's connection: `none` when there is no strip, null while unknown.
 * `group`: how many strips of a group tab are connected.
 */
export function describeStatus(
  service: ServiceStatus,
  connection: Connection | 'none' | null,
  t: Messages,
  group?: { connected: number; total: number },
): StatusView {
  const s = t.status
  const off = { controlsEnabled: false }
  switch (service.kind) {
    case 'starting':
      return { text: s.starting, tone: 'busy', ...off }
    case 'restarting':
      return {
        text: s.restarting,
        // A known reason in words; otherwise the technical text as it is.
        detail: service.reason ? s.reasons[service.reason] : service.error,
        tone: 'warn',
        ...off,
      }
    case 'failed':
      return { text: s.failed, detail: service.error, tone: 'error', ...off }
    case 'stopped':
      return { text: s.stopped, tone: 'idle', ...off }
  }
  switch (connection) {
    case 'connected':
      if (group && group.connected < group.total) {
        return { text: s.groupConnected(group.connected, group.total), tone: 'warn', controlsEnabled: true }
      }
      return { text: s.connected, tone: 'ok', controlsEnabled: true }
    case 'none':
    case 'no_device':
      return { text: s.noDevice, detail: s.noDeviceHint, tone: 'idle', ...off }
    case 'released':
      return { text: s.released, detail: s.releasedHint, tone: 'idle', ...off }
    case 'disconnected':
      return { text: s.disconnected, detail: s.disconnectedHint, tone: 'warn', ...off }
    case 'connecting':
    default:
      return { text: s.connecting, tone: 'busy', ...off }
  }
}

/** A short human message for an error thrown by window.led. */
export function errorMessage(error: unknown, t: Messages): string {
  const code = (error as { code?: ErrorCode })?.code
  const known = code ? t.errors[code] : undefined
  if (known) return known
  return (error as Error)?.message || t.unknownError
}

/** The colored dot next to a strip in a list. */
export function connectionTone(connection: Connection | null): Tone {
  switch (connection) {
    case 'connected':
      return 'ok'
    case 'connecting':
      return 'busy'
    case 'disconnected':
      return 'warn'
    default:
      return 'idle'
  }
}
