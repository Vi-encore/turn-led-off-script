import type { LedState } from '@shared/protocol'
import type { StripsSettings } from '@shared/strips'
import { SAMPLE_ADDRESS, sampleState, sampleStrip } from './fakeLed'

export const TABLE = SAMPLE_ADDRESS
export const SHELF = '11:22:33:44:55:66'
export const BED = '77:88:99:AA:BB:CC'

const setting = (address: string, name: string, group: string | null) => ({
  address,
  name,
  group,
  nightLight: false,
  offWithPc: true,
  connected: true,
})

/** "Table" and "Shelf" in the joined group "Desk" (g1), "Bed" on its own. */
export const deskSettings: StripsSettings = {
  strips: [setting(TABLE, 'Table', 'g1'), setting(SHELF, 'Shelf', 'g1'), setting(BED, 'Bed', null)],
  groups: [{ id: 'g1', name: 'Desk', joined: true, nightLight: true, offWithPc: true }],
}

/** Table on and red, Shelf off and yellow, Bed on and blue; all connected. */
export function deskState(overrides: Partial<LedState> = {}): LedState {
  return sampleState(
    {},
    {
      strips: [
        sampleStrip({ address: TABLE, group: 'g1', power: true, color: [255, 0, 0] }),
        sampleStrip({ address: SHELF, group: 'g1', power: false, color: [255, 255, 0] }),
        sampleStrip({ address: BED, power: true, color: [0, 0, 255], brightness: 30 }),
      ],
      groups: [{ id: 'g1', joined: true, members: [TABLE, SHELF], connected: 2, power: 'partial', color: 'mixed', brightness: 60 }],
      ...overrides,
    },
  )
}
