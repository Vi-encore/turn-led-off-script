import { describe, expect, it, vi } from 'vitest'
import type { StripState } from '@shared/protocol'
import type { StripSetting, StripsSettings } from '@shared/strips'
import { buildTrayMenu, trayTooltip, trayView, type TrayActions } from './trayMenu'
import { TRAY_TEXT } from './trayText'
import { SAMPLE_ADDRESS, sampleState, sampleStrip } from './testing/samples'

const ready = { kind: 'ready' } as const
const SHELF = '11:22:33:44:55:66'

const setting = (address: string, overrides: Partial<StripSetting> = {}): StripSetting => ({
  address,
  name: '',
  group: null,
  nightLight: true,
  offWithPc: true,
  connected: true,
  ...overrides,
})
const oneStrip: StripsSettings = { strips: [setting(SAMPLE_ADDRESS)], groups: [] }
const twoStrips: StripsSettings = { strips: [setting(SAMPLE_ADDRESS, { name: 'Table' }), setting(SHELF, { name: 'Shelf' })], groups: [] }
const one = (s: Partial<StripState> = {}) => sampleState({ strips: [sampleStrip(s)] })
const two = (a: Partial<StripState>, b: Partial<StripState>) =>
  sampleState({ strips: [sampleStrip(a), sampleStrip({ address: SHELF, ...b })] })

function actions(): TrayActions & Record<string, ReturnType<typeof vi.fn>> {
  return { openWindow: vi.fn(), setPower: vi.fn(), setNightLight: vi.fn(), setScreenColor: vi.fn(), setAutostart: vi.fn(), quit: vi.fn() }
}

function click(item: { click?: unknown }) {
  ;(item.click as () => void)()
}

describe('screen color in the tray', () => {
  const TARGET = { strip: SAMPLE_ADDRESS }
  const item = (view: ReturnType<typeof trayView>, a = actions()) =>
    buildTrayMenu(TRAY_TEXT.en, view, a).find((i) => i.label === 'Screen color')

  it('is a checkbox for a single tab that flips it', () => {
    const a = actions()
    click(item(trayView(ready, one(), oneStrip, false), a)!)
    expect(a.setScreenColor).toHaveBeenCalledWith(true)
    const on = item(trayView(ready, one(), oneStrip, false, TARGET), a)!
    expect(on.checked).toBe(true)
    click(on)
    expect(a.setScreenColor).toHaveBeenLastCalledWith(false)
  })

  it('is disabled without a connection, unless it is on, and absent with several tabs', () => {
    const gone = one({ connection: 'disconnected' })
    expect(item(trayView(ready, gone, oneStrip, false))!.enabled).toBe(false)
    expect(item(trayView(ready, gone, oneStrip, false, TARGET))!.enabled).toBe(true)
    expect(item(trayView(ready, two({}, {}), twoStrips, false))).toBeUndefined()
  })

  it('is named in the tooltip', () => {
    expect(trayTooltip(TRAY_TEXT.en, ready, one(), oneStrip, TARGET)).toBe('LED Strip — strip is on, follows the screen color')
  })
})

describe('buildTrayMenu', () => {
  it('lists the items in order, in the given language, with Night Light for a single tab', () => {
    const menu = buildTrayMenu(TRAY_TEXT.uk, trayView(ready, one({ power: true }), oneStrip, false), actions())
    expect(menu.map((i) => i.label ?? i.type)).toEqual([
      'Відкрити вікно',
      'separator',
      'Вимкнути стрічку',
      'Колір екрана',
      'Синхронізація з нічником',
      'separator',
      'Запускати з Windows',
      'Вийти',
    ])
    expect(buildTrayMenu(TRAY_TEXT.en, trayView(ready, one({ power: false }), oneStrip, false), actions())[2].label).toBe(
      'Turn strip on',
    )
  })

  it('with several tabs: "all strips" and no Night Light item', () => {
    const menu = buildTrayMenu(TRAY_TEXT.en, trayView(ready, two({ power: false }, { power: true }), twoStrips, false), actions())
    expect(menu.map((i) => i.label ?? i.type)).toEqual([
      'Open window',
      'separator',
      'Turn all strips off',
      'separator',
      'Start with Windows',
      'Quit',
    ])
  })

  it('power item turns everything off while any strip is on', () => {
    const a = actions()
    const menu = buildTrayMenu(TRAY_TEXT.en, trayView(ready, two({ power: false }, { power: true }), twoStrips, false), a)
    click(menu[2])
    expect(a.setPower).toHaveBeenCalledWith(false)
  })

  it('disables power while no strip is connected', () => {
    const menu = buildTrayMenu(TRAY_TEXT.en, trayView(ready, one({ connection: 'disconnected' }), oneStrip, false), actions())
    expect(menu[2].enabled).toBe(false)
  })

  it('checkboxes show and flip Night Light and autostart', () => {
    const a = actions()
    const menu = buildTrayMenu(TRAY_TEXT.en, trayView(ready, one(), oneStrip, false), a)
    expect(menu[4]).toMatchObject({ type: 'checkbox', checked: true, enabled: true })
    expect(menu[6]).toMatchObject({ type: 'checkbox', checked: false })
    click(menu[4])
    click(menu[6])
    expect(a.setNightLight).toHaveBeenCalledWith(false)
    expect(a.setAutostart).toHaveBeenCalledWith(true)
  })

  it('disables Night Light while the service is down; open and quit always work', () => {
    const a = actions()
    const menu = buildTrayMenu(TRAY_TEXT.en, trayView({ kind: 'starting' }, null, oneStrip, false), a)
    expect(menu[2].enabled).toBe(false)
    expect(menu[4].enabled).toBe(false)
    click(menu[0])
    click(menu[7])
    expect(a.openWindow).toHaveBeenCalled()
    expect(a.quit).toHaveBeenCalled()
  })
})

describe('trayTooltip', () => {
  it.each([
    [ready, one({ power: true }), 'LED Strip — стрічка увімкнена'],
    [ready, one({ power: false }), 'LED Strip — стрічка вимкнена'],
    [ready, one({ connection: 'connecting' }), 'LED Strip — немає зв’язку зі стрічкою'],
    [ready, one({ connection: 'released' }), 'LED Strip — стрічку відключено вручну'],
    [ready, sampleState({ strips: [] }), 'LED Strip — стрічку не додано'],
    [{ kind: 'restarting', error: 'x', retryInMs: 1 }, null, 'LED Strip — сервіс не працює'],
  ] as const)('%j / %j → %s', (status, state, text) => {
    expect(trayTooltip(TRAY_TEXT.uk, status, state, oneStrip)).toBe(text)
  })

  it('counts lit strips and names unreachable ones', () => {
    expect(trayTooltip(TRAY_TEXT.uk, ready, two({ power: true }, { connection: 'disconnected' }), twoStrips)).toBe(
      'LED Strip — увімкнено 1 з 2; немає зв’язку: Shelf',
    )
    expect(trayTooltip(TRAY_TEXT.en, ready, two({ power: false }, { power: false }), twoStrips)).toBe(
      'LED Strip — all strips are off',
    )
  })

  it('"Strip N" for an unnamed unreachable strip; a released strip is not listed', () => {
    const unnamed: StripsSettings = { strips: [setting(SAMPLE_ADDRESS), setting(SHELF)], groups: [] }
    expect(trayTooltip(TRAY_TEXT.en, ready, two({ power: true }, { connection: 'connecting' }), unnamed)).toBe(
      'LED Strip — 1 of 2 on; no connection: Strip 2',
    )
    expect(trayTooltip(TRAY_TEXT.en, ready, two({ power: true }, { connection: 'released' }), unnamed)).toBe(
      'LED Strip — 1 of 2 on',
    )
  })

  it('in English', () => {
    expect(trayTooltip(TRAY_TEXT.en, ready, one({ power: true }), oneStrip)).toBe('LED Strip — strip is on')
  })
})
