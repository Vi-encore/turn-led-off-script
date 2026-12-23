import { describe, expect, it, vi } from 'vitest'
import { Channels } from '@shared/api'
import { registerIpc, type IpcMainLike } from './ipc'
import { ServiceError } from './serviceClient'
import { DEFAULT_SETTINGS, type AppSettings, type SettingsStore } from './settings'
import type { Supervisor } from './supervisor'
import { sampleState } from './testing/samples'

const ADDR = '12:34:56:78:9A:BC'

function setup(requestImpl?: (...args: unknown[]) => Promise<unknown>) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const ipc: IpcMainLike = { handle: (channel, fn) => handlers.set(channel, fn) }
  const request = vi.fn(requestImpl ?? (async () => sampleState()))
  const reconfigure = vi.fn()
  const supervisor = { request, reconfigure, state: sampleState(), status: { kind: 'ready' } } as unknown as Supervisor
  const current = { ...DEFAULT_SETTINGS }
  const update = vi.fn((patch: Partial<AppSettings>) => Object.assign(current, patch))
  const settings = { update, current } as unknown as SettingsStore
  let autostartOn = false
  const autostart = { refresh: vi.fn(async () => autostartOn), set: vi.fn(async (v: boolean) => (autostartOn = v)) }
  const screenSync = { info: { target: null } as never, start: vi.fn(async () => {}), stop: vi.fn(), update: vi.fn(), onPowerOff: vi.fn() }
  const showMainWindow = vi.fn()
  const hidePopup = vi.fn()
  const onLanguageChanged = vi.fn()
  const onStripsChanged = vi.fn()
  const onAppearanceChanged = vi.fn()
  registerIpc(ipc, {
    // A fake event marks itself untrusted; every other call is the app's page.
    trustedSender: (event) => (event as { untrusted?: boolean }).untrusted !== true,
    supervisor,
    screenSync,
    settings,
    systemLanguages: () => ['uk', 'en-US'],
    autostart,
    showMainWindow,
    hidePopup,
    onLanguageChanged,
    onStripsChanged,
    systemAccent: () => '#0078d4',
    onAppearanceChanged,
  })
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)
  return { call, request, screenSync, update, reconfigure, current, handlers, autostart, showMainWindow, hidePopup, onLanguageChanged, onStripsChanged, onAppearanceChanged }
}

describe('registerIpc', () => {
  it('refuses calls from anywhere but the app page, without running them', async () => {
    const { handlers, request } = setup()
    const result = await handlers.get(Channels.setPower)!({ untrusted: true }, { all: true }, true)
    expect(result).toEqual({ ok: false, error: { code: 'forbidden', message: expect.any(String) } })
    expect(request).not.toHaveBeenCalled()
  })

  it('registers exactly the operations, nothing generic', () => {
    const { handlers } = setup()
    expect([...handlers.keys()].sort()).toEqual(
      [
        Channels.getState,
        Channels.getServiceStatus,
        Channels.setPower,
        Channels.setColor,
        Channels.setBrightness,
        Channels.identify,
        Channels.scan,
        Channels.getStrips,
        Channels.changeStrips,
        Channels.getLanguage,
        Channels.setLanguage,
        Channels.getAppearance,
        Channels.setAppearance,
        Channels.getScreenSync,
        Channels.setScreenSync,
        Channels.changeScreenSync,
        Channels.getAutostart,
        Channels.setAutostart,
        Channels.showMainWindow,
        Channels.hidePopup,
      ].sort(),
    )
  })

  it('returns cached state without asking the service', async () => {
    const { call, request } = setup()
    expect(await call(Channels.getState)).toEqual({ ok: true, value: sampleState() })
    expect(request).not.toHaveBeenCalled()
  })

  const T = { strip: ADDR }

  it.each([
    [Channels.setPower, [T, 'yes']],
    [Channels.setPower, [{ strip: 'nope' }, true]],
    [Channels.setPower, [{ strip: ADDR, group: 'g' }, true]],
    [Channels.setColor, [T, 256, 0, 0]],
    [Channels.setColor, [T, 1.5, 0, 0]],
    [Channels.setColor, [{ all: true }, 1, 2, 3]],
    [Channels.setBrightness, [T, 101]],
    [Channels.setBrightness, [undefined, 10]],
    [Channels.identify, ['not-a-mac']],
    [Channels.scan, [0]],
    [Channels.scan, [60]],
  ])('%s rejects invalid args %j', async (channel, args) => {
    const { call, request } = setup()
    expect(await call(channel, ...args)).toMatchObject({ ok: false, error: { code: 'invalid_args' } })
    expect(request).not.toHaveBeenCalled()
  })

  it('maps valid calls to protocol requests', async () => {
    const { call, request } = setup()
    await call(Channels.setPower, { all: true }, true)
    await call(Channels.setColor, { group: 'g1' }, 255, 140, 60)
    await call(Channels.setBrightness, { strip: ADDR.toLowerCase() }, 0)
    await call(Channels.identify, ADDR.toLowerCase())
    await call(Channels.scan, 5)
    expect(request.mock.calls).toEqual([
      ['power', { on: true, target: { all: true } }],
      ['set_color', { r: 255, g: 140, b: 60, target: { group: 'g1' } }],
      ['set_brightness', { level: 0, target: { strip: ADDR } }],
      ['identify', { address: ADDR }, 30_000],
      ['scan', { seconds: 5 }, 15_000],
    ])
  })

  it('changes the strips: saves, reconfigures the service and announces it', async () => {
    const { call, update, reconfigure, onStripsChanged } = setup()
    const result = (await call(Channels.changeStrips, { op: 'addStrip', address: ADDR.toLowerCase(), name: 'Table', group: null })) as {
      ok: true
      value: { strips: { address: string; name: string }[] }
    }
    expect(result.ok).toBe(true)
    expect(result.value.strips).toMatchObject([{ address: ADDR, name: 'Table' }])
    expect(update).toHaveBeenCalled()
    expect(reconfigure).toHaveBeenCalled()
    expect(onStripsChanged).toHaveBeenCalledWith(result.value)
    expect(await call(Channels.getStrips)).toEqual({ ok: true, value: result.value })
  })

  it('creates groups with fresh ids', async () => {
    const { call, current } = setup()
    await call(Channels.changeStrips, { op: 'createGroup', name: 'Desk' })
    await call(Channels.changeStrips, { op: 'createGroup', name: 'Bed' })
    const ids = current.groups.map((g) => g.id)
    expect(ids).toHaveLength(2)
    expect(ids[0]).not.toBe(ids[1])
  })

  it('rejects a bad strips operation without saving', async () => {
    const { call, update, reconfigure } = setup()
    expect(await call(Channels.changeStrips, { op: 'removeStrip', address: ADDR })).toMatchObject({
      ok: false,
      error: { code: 'invalid_args' },
    })
    expect(await call(Channels.changeStrips, { op: 'dance' })).toMatchObject({ ok: false, error: { code: 'invalid_args' } })
    expect(update).not.toHaveBeenCalled()
    expect(reconfigure).not.toHaveBeenCalled()
  })

  it('passes service errors through', async () => {
    const { call } = setup(async () => {
      throw new ServiceError('not_connected', 'gone')
    })
    expect(await call(Channels.setPower, T, true)).toEqual({ ok: false, error: { code: 'not_connected', message: 'gone' } })
  })

  it('reports the language: auto follows the system list', async () => {
    const { call } = setup()
    expect(await call(Channels.getLanguage)).toEqual({
      ok: true,
      value: { setting: 'auto', resolved: 'uk', system: 'uk' },
    })
  })

  it('saves a language choice and returns what it means', async () => {
    const { call, update } = setup()
    expect(await call(Channels.setLanguage, 'en')).toEqual({
      ok: true,
      value: { setting: 'en', resolved: 'en', system: 'uk' },
    })
    expect(update).toHaveBeenCalledWith({ language: 'en' })
  })

  it('tells the app about a language change', async () => {
    const { call, onLanguageChanged } = setup()
    await call(Channels.setLanguage, 'en')
    expect(onLanguageChanged).toHaveBeenCalledWith({ setting: 'en', resolved: 'en', system: 'uk' })
  })

  it('reports the appearance with what the accent means now', async () => {
    const { call } = setup()
    expect(await call(Channels.getAppearance)).toEqual({
      ok: true,
      value: { theme: 'system', accent: '#6c5ce7', resolvedAccent: '#6c5ce7', systemAccent: '#0078d4' },
    })
  })

  it('saves a theme and accent change and tells the app', async () => {
    const { call, update, onAppearanceChanged } = setup()
    const expected = { theme: 'dark', accent: 'system', resolvedAccent: '#0078d4', systemAccent: '#0078d4' }
    expect(await call(Channels.setAppearance, { theme: 'dark', accent: 'system' })).toEqual({ ok: true, value: expected })
    expect(update).toHaveBeenCalledWith({ theme: 'dark', accent: 'system' })
    expect(onAppearanceChanged).toHaveBeenCalledWith(expected)
  })

  it('lower-cases a picked accent', async () => {
    const { call, update } = setup()
    await call(Channels.setAppearance, { accent: '#2FB36D' })
    expect(update).toHaveBeenCalledWith({ accent: '#2fb36d' })
  })

  it.each([
    ['a bad theme', { theme: 'neon' }],
    ['a bad hex', { accent: '#12345' }],
    ['an empty patch', {}],
    ['an unknown field', { theme: 'dark', language: 'en' }],
    ['not an object', 'dark'],
  ])('rejects %s without saving', async (_name, patch) => {
    const { call, update, onAppearanceChanged } = setup()
    const result = (await call(Channels.setAppearance, patch)) as { ok: false; error: { code: string } }
    expect(result.error.code).toBe('invalid_args')
    expect(update).not.toHaveBeenCalled()
    expect(onAppearanceChanged).not.toHaveBeenCalled()
  })

  it('reads and changes autostart', async () => {
    const { call, autostart } = setup()
    expect(await call(Channels.getAutostart)).toEqual({ ok: true, value: false })
    expect(await call(Channels.setAutostart, true)).toEqual({ ok: true, value: true })
    expect(autostart.set).toHaveBeenCalledWith(true)
    const bad = (await call(Channels.setAutostart, 'yes')) as { ok: false; error: { code: string } }
    expect(bad.error.code).toBe('invalid_args')
  })

  it('shows the main window on request', async () => {
    const { call, showMainWindow } = setup()
    expect(await call(Channels.showMainWindow)).toEqual({ ok: true, value: undefined })
    expect(showMainWindow).toHaveBeenCalled()
  })

  it('hides the tray panel on request', async () => {
    const { call, hidePopup } = setup()
    await call(Channels.hidePopup)
    expect(hidePopup).toHaveBeenCalled()
  })

  it('rejects an unknown language setting without saving', async () => {
    const { call, update } = setup()
    const result = (await call(Channels.setLanguage, 'de')) as { ok: false; error: { code: string } }
    expect(result.error.code).toBe('invalid_args')
    expect(update).not.toHaveBeenCalled()
  })
})

describe('screen color', () => {
  it('starts for a strip or group and stops with null', async () => {
    const { call, screenSync } = setup()
    expect(await call(Channels.setScreenSync, { strip: ADDR.toLowerCase() })).toMatchObject({ ok: true })
    expect(screenSync.start).toHaveBeenCalledWith({ strip: ADDR })
    await call(Channels.setScreenSync, null)
    expect(screenSync.stop).toHaveBeenCalledOnce()
  })

  it.each([[{ all: true }], [undefined], ['x']])('refuses the target %j', async (target) => {
    const { call, screenSync } = setup()
    expect(await call(Channels.setScreenSync, target)).toMatchObject({ ok: false, error: { code: 'invalid_args' } })
    expect(screenSync.start).not.toHaveBeenCalled()
  })

  it('checks the mode and the monitor', async () => {
    const { call, screenSync } = setup()
    await call(Channels.changeScreenSync, { mode: 'fast', displayId: '7', warmth: 70 })
    expect(screenSync.update).toHaveBeenCalledWith({ mode: 'fast', displayId: '7', warmth: 70 })
    for (const bad of [{}, { mode: 'disco' }, { displayId: 7 }, { warmth: 101 }, { warmth: '5' }, { mode: 'fast', target: null }, null]) {
      expect(await call(Channels.changeScreenSync, bad)).toMatchObject({ ok: false, error: { code: 'invalid_args' } })
    }
    expect(screenSync.update).toHaveBeenCalledOnce()
  })

  it('ends with a power-off that worked, not with power-on or a failed one', async () => {
    const ok = setup()
    await ok.call(Channels.setPower, { strip: ADDR }, true)
    expect(ok.screenSync.onPowerOff).not.toHaveBeenCalled()
    await ok.call(Channels.setPower, { strip: ADDR }, false)
    expect(ok.screenSync.onPowerOff).toHaveBeenCalledWith({ strip: ADDR })
    const failing = setup(async () => Promise.reject(new ServiceError('not_connected', 'x')))
    await failing.call(Channels.setPower, { strip: ADDR }, false)
    expect(failing.screenSync.onPowerOff).not.toHaveBeenCalled()
  })

  it('refuses a foreign sender', async () => {
    const { handlers, screenSync } = setup()
    await handlers.get(Channels.setScreenSync)!({ untrusted: true }, { strip: ADDR })
    expect(screenSync.start).not.toHaveBeenCalled()
  })
})
