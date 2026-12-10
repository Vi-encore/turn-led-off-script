import { describe, expect, it } from 'vitest'
import { asMessage, type LedState } from './protocol'

// Real lines captured from `python -m service` (fake address, no strip).
const READY = '{"event": "ready", "data": {"protocol": 1}}'
const STATE =
  '{"event": "state", "data": {"address": "00:11:22:33:44:55", "connection": "connecting", "power": null, "color": null, "brightness": null, "night_light": {"active": true, "sync": true}}}'
const ERROR = '{"id": 2, "ok": false, "error": {"code": "invalid_params", "message": "\'on\' must be true or false"}}'

describe('asMessage', () => {
  it('recognizes the ready event', () => {
    expect(asMessage(JSON.parse(READY))).toEqual({ event: 'ready', data: { protocol: 1 } })
  })

  it('recognizes a state event with every LedState field', () => {
    const msg = asMessage(JSON.parse(STATE))
    expect(msg && 'event' in msg && msg.event).toBe('state')
    const state = (msg as { data: LedState }).data
    const expectedKeys: (keyof LedState)[] = ['address', 'connection', 'power', 'color', 'brightness', 'night_light']
    expect(Object.keys(state).sort()).toEqual([...expectedKeys].sort())
  })

  it('recognizes an error response', () => {
    const msg = asMessage(JSON.parse(ERROR))
    expect(msg).toMatchObject({ id: 2, ok: false, error: { code: 'invalid_params' } })
  })

  it('rejects other values', () => {
    expect(asMessage(42)).toBeNull()
    expect(asMessage({ hello: 'world' })).toBeNull()
  })
})
