import type { Connection, LedState, Rgb, StripState, Target } from '@shared/protocol'
import { computeTabs, findGroup, stripName, tabFlags, type StripsSettings, type Tab } from '@shared/strips'
import type { Messages } from '../i18n/messages'

/** What the controls show for one tab: a strip on its own, or a joined group. */
export interface TabView {
  tab: Tab
  key: string
  name: string
  target: Target
  /** A group counts as connected while any member is. */
  connection: Connection | null
  /** How many strips of the tab are connected, of how many. */
  connected: number
  total: number
  power: boolean | 'partial' | null
  /** null: unknown, or `mixed` says the members differ. */
  color: Rgb | null
  brightness: number | null
  mixedColor: boolean
  mixedBrightness: boolean
  nightLight: boolean
  /** A group's strips, in list order; empty for a strip tab. */
  members: StripState[]
}

export const tabKey = (tab: Tab) => (tab.kind === 'group' ? `group:${tab.id}` : `strip:${tab.address}`)

export function tabTarget(tab: Tab): Target {
  return tab.kind === 'group' ? { group: tab.id } : { strip: tab.address }
}

export function tabName(strips: StripsSettings, tab: Tab, t: Messages): string {
  if (tab.kind === 'strip') return stripName(strips, tab.address, t.stripN)
  return findGroup(strips.groups, tab.id)?.name || t.unnamedGroup
}

/** A strip the service has not reported yet (just added): unknown values. */
function unknownStrip(address: string): StripState {
  return { address, connection: 'connecting', power: null, color: null, brightness: null, group: null }
}

/** The service's strips by address, built once for all tabs. */
type StripsByAddress = ReadonlyMap<string, StripState>

function tabView(state: LedState | null, byAddress: StripsByAddress, strips: StripsSettings, tab: Tab, t: Messages): TabView {
  const base = {
    tab,
    key: tabKey(tab),
    name: tabName(strips, tab, t),
    target: tabTarget(tab),
    nightLight: tabFlags(strips, tab)?.nightLight ?? false,
    mixedColor: false,
    mixedBrightness: false,
  }
  if (tab.kind === 'strip') {
    const s = byAddress.get(tab.address)
    return {
      ...base,
      connection: s?.connection ?? null,
      connected: s?.connection === 'connected' ? 1 : 0,
      total: 1,
      power: s?.power ?? null,
      color: s?.color ?? null,
      brightness: s?.brightness ?? null,
      members: [],
    }
  }
  // One pass over the settings: the group's strips, in list order.
  const members: StripState[] = []
  for (const s of strips.strips) if (s.group === tab.id) members.push(byAddress.get(s.address) ?? unknownStrip(s.address))
  const g = state ? findGroup(state.groups, tab.id) : undefined
  const connected = members.filter((m) => m.connection === 'connected').length
  return {
    ...base,
    connection: !state ? null : connected > 0 ? 'connected' : (members[0]?.connection ?? null),
    connected,
    total: members.length,
    power: !g ? null : g.power === 'partial' ? 'partial' : g.power === 'on',
    color: g && g.color !== 'mixed' ? g.color : null,
    brightness: g && g.brightness !== 'mixed' ? g.brightness : null,
    mixedColor: g?.color === 'mixed',
    mixedBrightness: g?.brightness === 'mixed',
    members,
  }
}

export function tabViews(state: LedState | null, strips: StripsSettings | null, t: Messages): TabView[] {
  if (!strips) return []
  const byAddress: StripsByAddress = new Map(state?.strips.map((s) => [s.address, s]))
  return computeTabs(strips).map((tab) => tabView(state, byAddress, strips, tab, t))
}

/** One strip and no joined group: the window shows the controls without tabs, as before. */
export const showTabs = (views: TabView[]) => views.length > 1 || views[0]?.tab.kind === 'group'
