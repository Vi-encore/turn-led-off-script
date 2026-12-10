import { describe, expect, it, vi } from 'vitest'
import { Channels } from '@shared/api'
import { registerIpc, type IpcMainLike } from './ipc'
import { ServiceError } from './serviceClient'
import { DEFAULT_SETTINGS, type AppSettings, type SettingsStore } from './settings'
import type { Supervisor } from './supervisor'
import { sampleState } from './testing/samples'

function setup(requestImpl?: (...args: unknown[]) => Promise<unknown>) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const ipc: IpcMainLike = { handle: (channel, fn) => handlers.set(channel, fn) }
  const request = vi.fn(requestImpl ?? (async () => sampleState()))
  const supervisor = { request, state: sampleState(), status: { kind: 'ready' } } as unknown as Supervisor
  const current = { ...DEFAULT_SETTINGS }
  const update = vi.fn((patch: Partial<AppSettings>) => Object.assign(current, patch))
  const settings = { update, current } as unknown as SettingsStore
  let autostartOn = false
  const autostart = { refresh: vi.fn(async () => autostartOn), set: vi.fn(async (v: boolean) => (autostartOn = v)) }
  const showMainWindow = vi.fn()
  const hidePopup = vi.fn()
  const onLanguageChanged = vi.fn()
  registerIpc(ipc, { supervisor, settings, systemLanguages: () => ['uk', 'en-US'], autostart, showMainWindow, hidePopup, onLanguageChanged })
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)
  return { call, request, update, handlers, autostart, showMainWindow, hidePopup, onLanguageChanged }
}

describe('registerIpc', () => {
  it('registers exactly the operations, nothing generic', () => {
    const { handlers } = setup()
    expect([...handlers.keys()].sort()).toEqual(
      [
        Channels.getState,
        Channels.getServiceStatus,
        Channels.setPower,
        Channels.setColor,
        Channels.setBrightness,
        Channels.scan,
        Channels.setDevice,
        Channels.setNightLightSync,
        Channels.getLanguage,
        Channels.setLanguage,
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

  it.each([
    [Channels.setPower, ['yes']],
    [Channels.setColor, [256, 0, 0]],
    [Channels.setColor, [1.5, 0, 0]],
    [Channels.setBrightness, [101]],
    [Channels.scan, [0]],
    [Channels.scan, [60]],
    [Channels.setDevice, ['not-a-mac']],
    [Channels.setNightLightSync, [1]],
  ])('%s rejects invalid args %j', async (channel, args) => {
    const { call, request } = setup()
    expect(await call(channel, ...args)).toMatchObject({ ok: false, error: { code: 'invalid_args' } })
    expect(request).not.toHaveBeenCalled()
  })

  it('maps valid calls to protocol requests', async () => {
    const { call, request } = setup()
    await call(Channels.setPower, true)
    await call(Channels.setColor, 255, 140, 60)
    await call(Channels.setBrightness, 0)
    await call(Channels.scan, 5)
    expect(request.mock.calls).toEqual([
      ['power', { on: true }],
      ['set_color', { r: 255, g: 140, b: 60 }],
      ['set_brightness', { level: 0 }],
      ['scan', { seconds: 5 }, 15_000],
    ])
  })

  it('saves the device address after the service accepts it', async () => {
    const { call, request, update } = setup()
    await call(Channels.setDevice, '12:34:56:78:9a:bc')
    expect(request).toHaveBeenCalledWith('set_device', { address: '12:34:56:78:9A:BC' })
    expect(update).toHaveBeenCalledWith({ address: '12:34:56:78:9A:BC' })
  })

  it('saves the sync setting', async () => {
    const { call, update } = setup()
    await call(Channels.setNightLightSync, false)
    expect(update).toHaveBeenCalledWith({ nightLightSync: false })
  })

  it('does not save when the service refuses', async () => {
    const { call, update } = setup(async () => {
      throw new ServiceError('service_unavailable', 'down')
    })
    expect(await call(Channels.setNightLightSync, false)).toEqual({
      ok: false,
      error: { code: 'service_unavailable', message: 'down' },
    })
    expect(update).not.toHaveBeenCalled()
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
