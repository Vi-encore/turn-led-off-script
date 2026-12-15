/**
 * Strips and groups as the app remembers them, and every change the user
 * can make to them, as pure functions.
 *
 * The main process owns these settings (settings.json) and sends them to the
 * service with `configure`; the window reads them to name tabs and fill the
 * "My strips" list. Shared so both sides compute tabs and names the same way.
 */
import type { ServiceConfig } from './protocol'

export interface StripSetting {
  address: string
  /** Empty: shown as "Strip N" in the current language. */
  name: string
  group: string | null
  /** Used only while the strip has no group; a grouped strip follows its group. */
  nightLight: boolean
  offWithPc: boolean
  /** The user's connection switch. */
  connected: boolean
}

export interface GroupSetting {
  id: string
  name: string
  joined: boolean
  nightLight: boolean
  offWithPc: boolean
}

export interface StripsSettings {
  strips: StripSetting[]
  groups: GroupSetting[]
}

export const MAC_RE = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/
export const MAX_NAME_LENGTH = 40

export type Flags = { nightLight?: boolean; offWithPc?: boolean }

/**
 * A strip by address in any list of strips: the settings or the service's
 * state. Addresses are compared without regard to case.
 */
export function findStrip<T extends { address: string }>(list: readonly T[], address: string): T | undefined {
  const wanted = address.toUpperCase()
  return list.find((x) => x.address.toUpperCase() === wanted)
}

/** A group by id in any list of groups: the settings or the service's state. */
export function findGroup<T extends { id: string }>(list: readonly T[], id: string | null): T | undefined {
  return id === null ? undefined : list.find((g) => g.id === id)
}

export type StripsOp =
  | { op: 'addStrip'; address: string; name: string; group: string | null }
  | { op: 'renameStrip'; address: string; name: string }
  | { op: 'removeStrip'; address: string }
  | { op: 'moveStrip'; address: string; group: string | null }
  | { op: 'setStripConnected'; address: string; connected: boolean }
  | ({ op: 'setStripFlags'; address: string } & Flags)
  | { op: 'createGroup'; name: string }
  | { op: 'renameGroup'; id: string; name: string }
  | { op: 'deleteGroup'; id: string }
  | { op: 'setGroupJoined'; id: string; joined: boolean }
  | { op: 'setGroupConnected'; id: string; connected: boolean }
  | ({ op: 'setGroupFlags'; id: string } & Flags)

export class StripsOpError extends Error {}

function fail(message: string): never {
  throw new StripsOpError(message)
}

function cleanName(name: string): string {
  return name.trim().slice(0, MAX_NAME_LENGTH)
}

/**
 * Apply one change and return the new settings; the input is not modified.
 * `newGroupId` makes ids for createGroup (random in the app, fixed in tests).
 */
export function applyStripsOp(s: StripsSettings, op: StripsOp, newGroupId: () => string): StripsSettings {
  const strip = (address: string): StripSetting => findStrip(s.strips, address) ?? fail(`unknown strip ${address}`)
  const group = (id: string): GroupSetting => findGroup(s.groups, id) ?? fail(`unknown group ${id}`)
  const withStrip = (address: string, patch: Partial<StripSetting>): StripsSettings => {
    const target = strip(address)
    return { ...s, strips: s.strips.map((x) => (x === target ? { ...x, ...patch } : x)) }
  }
  const withGroup = (id: string, patch: Partial<GroupSetting>): StripsSettings => {
    const target = group(id)
    return { ...s, groups: s.groups.map((g) => (g === target ? { ...g, ...patch } : g)) }
  }
  /** A strip leaving `g` keeps behaving as it did: it takes the group's checkboxes. */
  const leaving = (x: StripSetting, g: GroupSetting): StripSetting => ({
    ...x,
    group: null,
    nightLight: g.nightLight,
    offWithPc: g.offWithPc,
  })
  const flags = (f: Flags) => ({
    ...(f.nightLight !== undefined && { nightLight: f.nightLight }),
    ...(f.offWithPc !== undefined && { offWithPc: f.offWithPc }),
  })

  switch (op.op) {
    case 'addStrip': {
      const address = op.address.toUpperCase()
      if (s.strips.some((x) => x.address === address)) fail(`strip ${address} is already added`)
      if (op.group !== null) group(op.group)
      const added: StripSetting = {
        address,
        name: cleanName(op.name),
        group: op.group,
        nightLight: false,
        offWithPc: true,
        connected: true,
      }
      return { ...s, strips: [...s.strips, added] }
    }
    case 'renameStrip':
      return withStrip(op.address, { name: cleanName(op.name) })
    case 'removeStrip': {
      const target = strip(op.address)
      return { ...s, strips: s.strips.filter((x) => x !== target) }
    }
    case 'moveStrip': {
      const target = strip(op.address)
      if (op.group !== null) group(op.group)
      if (target.group === op.group) return s
      const from = findGroup(s.groups, target.group)
      const moved = { ...(from ? leaving(target, from) : target), group: op.group }
      return { ...s, strips: s.strips.map((x) => (x === target ? moved : x)) }
    }
    case 'setStripConnected':
      return withStrip(op.address, { connected: op.connected })
    case 'setStripFlags':
      return withStrip(op.address, flags(op))
    case 'createGroup': {
      const created: GroupSetting = {
        id: newGroupId(),
        name: cleanName(op.name),
        joined: true,
        nightLight: false,
        offWithPc: true,
      }
      return { ...s, groups: [...s.groups, created] }
    }
    case 'renameGroup':
      return withGroup(op.id, { name: cleanName(op.name) })
    case 'deleteGroup': {
      const target = group(op.id)
      return {
        strips: s.strips.map((x) => (x.group === target.id ? leaving(x, target) : x)),
        groups: s.groups.filter((g) => g !== target),
      }
    }
    case 'setGroupJoined':
      return withGroup(op.id, { joined: op.joined })
    case 'setGroupConnected': {
      const target = group(op.id)
      return { ...s, strips: s.strips.map((x) => (x.group === target.id ? { ...x, connected: op.connected } : x)) }
    }
    case 'setGroupFlags':
      return withGroup(op.id, flags(op))
  }
}

/** Check an operation that came from the window before applying it. */
export function parseStripsOp(value: unknown): StripsOp {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const str = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : fail(`'${k}' must be a string`))
  const bool = (k: string) => (typeof v[k] === 'boolean' ? (v[k] as boolean) : fail(`'${k}' must be true or false`))
  const optBool = (k: string) => (v[k] === undefined ? undefined : bool(k))
  const mac = () => (MAC_RE.test(str('address')) ? str('address').toUpperCase() : fail("'address' must be a MAC address"))
  const groupOrNull = () => (v.group === null ? null : str('group'))

  switch (v.op) {
    case 'addStrip':
      return { op: 'addStrip', address: mac(), name: str('name'), group: groupOrNull() }
    case 'renameStrip':
      return { op: 'renameStrip', address: mac(), name: str('name') }
    case 'removeStrip':
      return { op: 'removeStrip', address: mac() }
    case 'moveStrip':
      return { op: 'moveStrip', address: mac(), group: groupOrNull() }
    case 'setStripConnected':
      return { op: 'setStripConnected', address: mac(), connected: bool('connected') }
    case 'setStripFlags':
      return { op: 'setStripFlags', address: mac(), nightLight: optBool('nightLight'), offWithPc: optBool('offWithPc') }
    case 'createGroup':
      return { op: 'createGroup', name: str('name') }
    case 'renameGroup':
      return { op: 'renameGroup', id: str('id'), name: str('name') }
    case 'deleteGroup':
      return { op: 'deleteGroup', id: str('id') }
    case 'setGroupJoined':
      return { op: 'setGroupJoined', id: str('id'), joined: bool('joined') }
    case 'setGroupConnected':
      return { op: 'setGroupConnected', id: str('id'), connected: bool('connected') }
    case 'setGroupFlags':
      return { op: 'setGroupFlags', id: str('id'), nightLight: optBool('nightLight'), offWithPc: optBool('offWithPc') }
    default:
      return fail(`unknown operation ${String(v.op)}`)
  }
}

/** What the service needs: membership, effective checkboxes, connection switches. */
export function toServiceConfig(s: StripsSettings): ServiceConfig {
  return {
    strips: s.strips.map((x) => ({
      address: x.address,
      group: x.group,
      night_light: x.nightLight,
      off_with_pc: x.offWithPc,
      connected: x.connected,
    })),
    groups: s.groups.map((g) => ({ id: g.id, joined: g.joined, night_light: g.nightLight, off_with_pc: g.offWithPc })),
  }
}

export type Tab = { kind: 'group'; id: string } | { kind: 'strip'; address: string }

/**
 * One tab per joined group with members (where its first member is in the
 * list) and one per strip outside a joined group, in the order of the strips.
 */
export function computeTabs(s: StripsSettings): Tab[] {
  const joined = new Set(s.groups.filter((g) => g.joined).map((g) => g.id))
  const tabs: Tab[] = []
  const seen = new Set<string>()
  for (const strip of s.strips) {
    if (strip.group && joined.has(strip.group)) {
      if (!seen.has(strip.group)) {
        seen.add(strip.group)
        tabs.push({ kind: 'group', id: strip.group })
      }
    } else {
      tabs.push({ kind: 'strip', address: strip.address })
    }
  }
  return tabs
}

export function sameTab(a: Tab | null, b: Tab | null): boolean {
  if (!a || !b) return a === b
  return a.kind === 'group' ? b.kind === 'group' && a.id === b.id : b.kind === 'strip' && a.address === b.address
}

/** The strip's name, or "Strip N" (N = its place in the list) when it has none. */
export function stripName(s: StripsSettings, address: string, fallback: (n: number) => string): string {
  const index = s.strips.findIndex((x) => x.address === address)
  const name = index >= 0 ? s.strips[index].name : ''
  return name || fallback(index + 1)
}

/** A tab's Night Light / "turn off with the PC": the group's, or the strip's own. */
export function tabFlags(s: StripsSettings, tab: Tab): { nightLight: boolean; offWithPc: boolean } | null {
  if (tab.kind === 'group') {
    const g = findGroup(s.groups, tab.id)
    return g ? { nightLight: g.nightLight, offWithPc: g.offWithPc } : null
  }
  const strip = findStrip(s.strips, tab.address)
  if (!strip) return null
  const g = findGroup(s.groups, strip.group)
  return g ? { nightLight: g.nightLight, offWithPc: g.offWithPc } : { nightLight: strip.nightLight, offWithPc: strip.offWithPc }
}

/**
 * The operation that sets a tab's checkboxes: a group's, or a separate
 * strip's. Used by the window's Night Light row and the tray menu.
 */
export function flagsOp(tab: Tab, flags: Flags): StripsOp {
  return tab.kind === 'group' ? { op: 'setGroupFlags', id: tab.id, ...flags } : { op: 'setStripFlags', address: tab.address, ...flags }
}
