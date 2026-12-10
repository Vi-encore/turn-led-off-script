import { describe, expect, it } from 'vitest'
import { asMessage, type LedState } from './protocol'

// Real lines captured from `python -m service` (fake address, released, no strip).
const READY = '{"event": "ready", "data": {"protocol": 2}}'
const STATE =
  '{"event": "state", "data": {"strips": [{"address": "00:11:22:33:44:55", "connection": "released", "power": null, "color": null, "brightness": null, "group": "g1"}], "groups": [{"id": "g1", "joined": true, "members": ["00:11:22:33:44:55"], "connected": 0, "power": "off", "color": null, "brightness": null}], "night_light": {"active": true}}}'
const ERROR = '{"id": 2, "ok": false, "error": {"code": "invalid_params", "message": "\'on\' must be true or false"}}'

describe('asMessage', () => {
  it('recognizes the ready event', () => {
    expect(asMessage(JSON.parse(READY))).toEqual({ event: 'ready', data: { protocol: 2 } })
  })

  it('recognizes a state event with every LedState field', () => {
    const msg = asMessage(JSON.parse(STATE))
    expect(msg && 'event' in msg && msg.event).toBe('state')
    const state = (msg as { data: LedState }).data
    const keys = <T extends object>(o: T, k: (keyof T)[]) => expect(Object.keys(o).sort()).toEqual([...k].sort())
    keys(state, ['strips', 'groups', 'night_light'])
    keys(state.strips[0], ['address', 'connection', 'power', 'color', 'brightness', 'group'])
    keys(state.groups[0], ['id', 'joined', 'members', 'connected', 'power', 'color', 'brightness'])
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
