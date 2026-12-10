import { describe, expect, it, vi } from 'vitest'
import { buildTrayMenu, trayTooltip, trayView, type TrayActions } from './trayMenu'
import { TRAY_TEXT } from './trayText'
import { sampleState } from './testing/samples'

const ready = { kind: 'ready' } as const

function actions(): TrayActions & Record<string, ReturnType<typeof vi.fn>> {
  return { openWindow: vi.fn(), setPower: vi.fn(), setSync: vi.fn(), setAutostart: vi.fn(), quit: vi.fn() }
}

function click(item: { click?: unknown }) {
  ;(item.click as () => void)()
}

describe('buildTrayMenu', () => {
  it('lists the items in order, in the given language', () => {
    const menu = buildTrayMenu(TRAY_TEXT.uk, trayView(ready, sampleState({ power: true }), false), actions())
    expect(menu.map((i) => i.label ?? i.type)).toEqual([
      'Відкрити вікно',
      'separator',
      'Вимкнути стрічку',
      'Синхронізація з нічником',
      'separator',
      'Запускати з Windows',
      'Вийти',
    ])
    expect(buildTrayMenu(TRAY_TEXT.en, trayView(ready, sampleState({ power: false }), false), actions())[2].label).toBe(
      'Turn strip on',
    )
  })

  it('power item toggles the real state', () => {
    const a = actions()
    const menu = buildTrayMenu(TRAY_TEXT.en, trayView(ready, sampleState({ power: true }), false), a)
    click(menu[2])
    expect(a.setPower).toHaveBeenCalledWith(false)
  })

  it('disables power while not connected', () => {
    const menu = buildTrayMenu(TRAY_TEXT.en, trayView(ready, sampleState({ connection: 'disconnected' }), false), actions())
    expect(menu[2].enabled).toBe(false)
  })

  it('checkboxes show and flip sync and autostart', () => {
    const a = actions()
    const view = trayView(ready, sampleState({ night_light: { active: true, sync: true } }), false)
    const menu = buildTrayMenu(TRAY_TEXT.en, view, a)
    expect(menu[3]).toMatchObject({ type: 'checkbox', checked: true, enabled: true })
    expect(menu[5]).toMatchObject({ type: 'checkbox', checked: false })
    click(menu[3])
    click(menu[5])
    expect(a.setSync).toHaveBeenCalledWith(false)
    expect(a.setAutostart).toHaveBeenCalledWith(true)
  })

  it('disables sync while the service is down; open and quit always work', () => {
    const a = actions()
    const menu = buildTrayMenu(TRAY_TEXT.en, trayView({ kind: 'starting' }, null, false), a)
    expect(menu[2].enabled).toBe(false)
    expect(menu[3].enabled).toBe(false)
    click(menu[0])
    click(menu[6])
    expect(a.openWindow).toHaveBeenCalled()
    expect(a.quit).toHaveBeenCalled()
  })
})

describe('trayTooltip', () => {
  it.each([
    [ready, sampleState({ power: true }), 'LED Strip — стрічка увімкнена'],
    [ready, sampleState({ power: false }), 'LED Strip — стрічка вимкнена'],
    [ready, sampleState({ connection: 'connecting' }), 'LED Strip — немає зв’язку зі стрічкою'],
    [ready, sampleState({ connection: 'no_device', address: null }), 'LED Strip — стрічку не вибрано'],
    [{ kind: 'restarting', error: 'x', retryInMs: 1 }, null, 'LED Strip — сервіс не працює'],
  ] as const)('%j / %j → %s', (status, state, text) => {
    expect(trayTooltip(TRAY_TEXT.uk, status, state)).toBe(text)
  })

  it('in English', () => {
    expect(trayTooltip(TRAY_TEXT.en, ready, sampleState({ power: true }))).toBe('LED Strip — strip is on')
  })
})
