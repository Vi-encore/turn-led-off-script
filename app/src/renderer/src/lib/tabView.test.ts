import { describe, expect, it } from 'vitest'
import type { StripsSettings } from '@shared/strips'
import { en } from '../i18n/en'
import { sampleState, sampleStrip, SAMPLE_ADDRESS } from '../testing/fakeLed'
import { showTabs, tabViews } from './tabView'

const SHELF = '11:22:33:44:55:66'
const BED = '77:88:99:AA:BB:CC'
const setting = (address: string, group: string | null = null) => ({
  address,
  name: '',
  group,
  nightLight: false,
  offWithPc: true,
  connected: true,
})
const desk: StripsSettings = {
  strips: [{ ...setting(SAMPLE_ADDRESS, 'g1'), name: 'Table' }, setting(SHELF, 'g1'), setting(BED)],
  groups: [{ id: 'g1', name: 'Desk', joined: true, nightLight: true, offWithPc: true }],
}

describe('tabViews', () => {
  it('nothing before the strips are known or without strips', () => {
    expect(tabViews(sampleState(), null, en)).toEqual([])
    expect(tabViews(sampleState(), { strips: [], groups: [] }, en)).toEqual([])
  })

  it('one strip: one view, no tabs', () => {
    const settings: StripsSettings = { strips: [{ ...setting(SAMPLE_ADDRESS), nightLight: true }], groups: [] }
    const views = tabViews(sampleState({ power: true }), settings, en)
    expect(views).toHaveLength(1)
    expect(views[0]).toMatchObject({
      name: 'Strip 1',
      target: { strip: SAMPLE_ADDRESS },
      connection: 'connected',
      connected: 1,
      total: 1,
      power: true,
      color: [255, 140, 60],
      nightLight: true,
    })
    expect(showTabs(views)).toBe(false)
  })

  it('a joined group: partial power, mixed color, counts, the group’s Night Light', () => {
    const state = sampleState({}, {
      strips: [
        sampleStrip({ group: 'g1', connection: 'disconnected' }),
        sampleStrip({ address: SHELF, group: 'g1' }),
        sampleStrip({ address: BED }),
      ],
      groups: [{ id: 'g1', joined: true, members: [SAMPLE_ADDRESS, SHELF], connected: 1, power: 'partial', color: 'mixed', brightness: 60 }],
    })
    const views = tabViews(state, desk, en)
    expect(views.map((v) => v.name)).toEqual(['Desk', 'Strip 3'])
    expect(views[0]).toMatchObject({
      target: { group: 'g1' },
      connection: 'connected',
      connected: 1,
      total: 2,
      power: 'partial',
      color: null,
      mixedColor: true,
      brightness: 60,
      mixedBrightness: false,
      nightLight: true,
    })
    expect(views[0].members.map((m) => m.address)).toEqual([SAMPLE_ADDRESS, SHELF])
    expect(showTabs(views)).toBe(true)
  })

  it('a group alone still shows its tab', () => {
    const settings: StripsSettings = { strips: [setting(SAMPLE_ADDRESS, 'g1')], groups: desk.groups }
    expect(showTabs(tabViews(null, settings, en))).toBe(true)
  })

  it('a strip the service has not reported yet is shown as connecting', () => {
    const views = tabViews(sampleState({}, { strips: [], groups: [] }), desk, en)
    expect(views[0]).toMatchObject({ connected: 0, total: 2, power: null })
    expect(views[0].members[0].connection).toBe('connecting')
  })
})
