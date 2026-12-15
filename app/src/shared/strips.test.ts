import { describe, expect, it } from 'vitest'
import {
  applyStripsOp,
  computeTabs,
  findGroup,
  findStrip,
  flagsOp,
  parseStripsOp,
  stripName,
  StripsOpError,
  tabFlags,
  toServiceConfig,
  type StripsOp,
  type StripsSettings,
} from './strips'

const TABLE = 'AA:BB:CC:DD:EE:01'
const SHELF = 'AA:BB:CC:DD:EE:02'
const BED = 'AA:BB:CC:DD:EE:03'

const empty: StripsSettings = { strips: [], groups: [] }

function run(s: StripsSettings, ...ops: StripsOp[]): StripsSettings {
  let n = 0
  return ops.reduce((acc, op) => applyStripsOp(acc, op, () => `g${++n}`), s)
}

/** Table and Shelf in the group "Desk" (g1), Bed on its own. */
const desk = run(
  empty,
  { op: 'addStrip', address: TABLE, name: 'Table', group: null },
  { op: 'addStrip', address: SHELF, name: 'Shelf', group: null },
  { op: 'addStrip', address: BED, name: '', group: null },
  { op: 'createGroup', name: 'Desk' },
  { op: 'moveStrip', address: TABLE, group: 'g1' },
  { op: 'moveStrip', address: SHELF, group: 'g1' },
)

describe('applyStripsOp', () => {
  it('adds a strip with Night Light off, "turn off with the PC" on and connected', () => {
    const s = run(empty, { op: 'addStrip', address: TABLE.toLowerCase(), name: '  Table  ', group: null })
    expect(s.strips).toEqual([{ address: TABLE, name: 'Table', group: null, nightLight: false, offWithPc: true, connected: true }])
  })

  it('refuses a strip that is already added and unknown references', () => {
    expect(() => run(desk, { op: 'addStrip', address: TABLE, name: '', group: null })).toThrow(StripsOpError)
    expect(() => run(desk, { op: 'renameStrip', address: '11:11:11:11:11:11', name: 'x' })).toThrow(StripsOpError)
    expect(() => run(desk, { op: 'moveStrip', address: BED, group: 'ghost' })).toThrow(StripsOpError)
  })

  it('creates a group joined, with Night Light off and "turn off with the PC" on', () => {
    expect(desk.groups).toEqual([{ id: 'g1', name: 'Desk', joined: true, nightLight: false, offWithPc: true }])
  })

  it('moves a strip between groups', () => {
    const s = run(desk, { op: 'createGroup', name: 'Bed' }, { op: 'moveStrip', address: SHELF, group: 'g1' })
    const moved = run(s, { op: 'moveStrip', address: SHELF, group: 'g1' })
    expect(moved).toBe(s) // no change
    expect(run(desk, { op: 'createGroup', name: 'Bed' }, { op: 'moveStrip', address: SHELF, group: 'g1' }).strips[1].group).toBe('g1')
  })

  it('a strip leaving a group takes the group’s checkboxes', () => {
    const s = run(desk, { op: 'setGroupFlags', id: 'g1', nightLight: true, offWithPc: false }, { op: 'moveStrip', address: SHELF, group: null })
    expect(s.strips[1]).toMatchObject({ group: null, nightLight: true, offWithPc: false })
  })

  it('deleting a group leaves its strips ungrouped with its checkboxes', () => {
    const s = run(desk, { op: 'setGroupFlags', id: 'g1', nightLight: true }, { op: 'deleteGroup', id: 'g1' })
    expect(s.groups).toEqual([])
    expect(s.strips.slice(0, 2).map((x) => [x.group, x.nightLight])).toEqual([[null, true], [null, true]])
    expect(s.strips[2].nightLight).toBe(false)
  })

  it('the group connection switch sets every member', () => {
    const s = run(desk, { op: 'setGroupConnected', id: 'g1', connected: false })
    expect(s.strips.map((x) => x.connected)).toEqual([false, false, true])
  })

  it('renames, removes, splits and sets strip flags', () => {
    const s = run(
      desk,
      { op: 'renameStrip', address: BED, name: 'Bed' },
      { op: 'setStripFlags', address: BED, nightLight: true },
      { op: 'setGroupJoined', id: 'g1', joined: false },
      { op: 'renameGroup', id: 'g1', name: 'Work' },
      { op: 'removeStrip', address: SHELF },
    )
    expect(s.strips.map((x) => x.address)).toEqual([TABLE, BED])
    expect(s.strips[1]).toMatchObject({ name: 'Bed', nightLight: true, offWithPc: true })
    expect(s.groups[0]).toMatchObject({ name: 'Work', joined: false })
  })

  it('does not change its input', () => {
    const before = JSON.stringify(desk)
    run(desk, { op: 'deleteGroup', id: 'g1' }, { op: 'removeStrip', address: BED })
    expect(JSON.stringify(desk)).toBe(before)
  })
})

describe('parseStripsOp', () => {
  it('accepts a valid operation and normalizes the address', () => {
    expect(parseStripsOp({ op: 'addStrip', address: TABLE.toLowerCase(), name: 'x', group: null })).toEqual({
      op: 'addStrip',
      address: TABLE,
      name: 'x',
      group: null,
    })
  })

  it.each([
    null,
    { op: 'dance' },
    { op: 'addStrip', address: 'nope', name: '', group: null },
    { op: 'setStripConnected', address: TABLE, connected: 'yes' },
    { op: 'renameGroup', id: 1, name: 'x' },
  ])('rejects %j', (value) => {
    expect(() => parseStripsOp(value)).toThrow(StripsOpError)
  })
})

describe('computeTabs', () => {
  it('one tab for a single strip', () => {
    expect(computeTabs(run(empty, { op: 'addStrip', address: TABLE, name: '', group: null }))).toEqual([
      { kind: 'strip', address: TABLE },
    ])
  })

  it('a joined group with members, then separate strips, in list order', () => {
    expect(computeTabs(desk)).toEqual([
      { kind: 'group', id: 'g1' },
      { kind: 'strip', address: BED },
    ])
  })

  it('a split group shows its strips', () => {
    expect(computeTabs(run(desk, { op: 'setGroupJoined', id: 'g1', joined: false })).length).toBe(3)
  })

  it('an empty group has no tab', () => {
    expect(computeTabs(run(empty, { op: 'createGroup', name: 'Bed' }))).toEqual([])
  })
})

describe('names, flags and service config', () => {
  it('"Strip N" for a strip without a name', () => {
    expect(stripName(desk, BED, (n) => `Strip ${n}`)).toBe('Strip 3')
    expect(stripName(desk, TABLE, (n) => `Strip ${n}`)).toBe('Table')
  })

  it('a tab’s flags come from the group', () => {
    const s = run(desk, { op: 'setGroupFlags', id: 'g1', nightLight: true })
    expect(tabFlags(s, { kind: 'group', id: 'g1' })).toEqual({ nightLight: true, offWithPc: true })
    expect(tabFlags(s, { kind: 'strip', address: TABLE })).toEqual({ nightLight: true, offWithPc: true })
    expect(tabFlags(s, { kind: 'strip', address: BED })).toEqual({ nightLight: false, offWithPc: true })
  })

  it('converts to the service configuration', () => {
    expect(toServiceConfig(desk)).toEqual({
      strips: [
        { address: TABLE, group: 'g1', night_light: false, off_with_pc: true, connected: true },
        { address: SHELF, group: 'g1', night_light: false, off_with_pc: true, connected: true },
        { address: BED, group: null, night_light: false, off_with_pc: true, connected: true },
      ],
      groups: [{ id: 'g1', joined: true, night_light: false, off_with_pc: true }],
    })
  })
})

describe('lookups and flagsOp', () => {
  it('finds a strip by address in any case, and a group by id', () => {
    expect(findStrip(desk.strips, TABLE.toLowerCase())?.name).toBe('Table')
    expect(findStrip(desk.strips, '12:34:56:78:9A:BC')).toBeUndefined()
    expect(findGroup(desk.groups, 'g1')?.name).toBe('Desk')
    expect(findGroup(desk.groups, null)).toBeUndefined()
    expect(findGroup(desk.groups, 'nope')).toBeUndefined()
  })

  it('makes the checkbox operation for a group tab or a strip tab', () => {
    expect(flagsOp({ kind: 'group', id: 'g1' }, { nightLight: true })).toEqual({ op: 'setGroupFlags', id: 'g1', nightLight: true })
    expect(flagsOp({ kind: 'strip', address: BED }, { offWithPc: false })).toEqual({
      op: 'setStripFlags',
      address: BED,
      offWithPc: false,
    })
  })
})
