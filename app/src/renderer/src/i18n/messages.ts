import type { Language, RestartReason } from '@shared/api'
import type { ThemeSetting } from '@shared/appearance'
import type { SyncMode } from '@shared/screenSync'
import type { Connection, ErrorCode } from '@shared/protocol'
import type { AccentPreset } from '../lib/accent'

/**
 * Every text the window shows. Each language file is typed as `Messages`,
 * so a missing or misspelled key is a compile error, not an empty label.
 * Texts that include a value are functions.
 */
export interface Messages {
  status: {
    starting: string
    restarting: string
    failed: string
    stopped: string
    connected: string
    noDevice: string
    noDeviceHint: string
    disconnected: string
    disconnectedHint: string
    connecting: string
    released: string
    releasedHint: string
    /** A group tab with some members unreachable. */
    groupConnected(connected: number, total: number): string
    reasons: Record<RestartReason, string>
  }
  /** Known error codes; anything else shows the error's own message. */
  errors: Partial<Record<ErrorCode, string>>
  unknownError: string
  power: string
  color: string
  brightness: string
  /** A group value that differs between its strips. */
  mixed: string
  /** The name of a strip without one. */
  stripN(n: number): string
  /** The name of a group without one. */
  unnamedGroup: string
  /** One word per connection state, for lists. */
  connection: Record<Connection, string>
  tabs: {
    label: string
  }
  members: {
    title: string
    adjust(name: string): string
  }
  nightLight: {
    title: string
    now(active: boolean | null): string
  }
  screenSync: {
    title: string
    hint: string
    mode: string
    modes: Record<SyncMode, string>
    monitor: string
    /** The slider that makes the strip's white warmer or cooler. */
    warmth: string
    cooler: string
    warmer: string
    /** Under the color of a strip that follows the screen, instead of the picker. */
    colorNote: string
    /** The screen could not be captured (any more). */
    failed: string
  }
  strips: {
    title: string
    empty: string
    add: string
    newGroup: string
    groupName: string
    create: string
    save: string
    cancel: string
    noGroup: string
    groupOf(name: string): string
    connectionOf(name: string): string
    blink: string
    blinkOf(name: string): string
    rename: string
    renameOf(name: string): string
    remove: string
    removeOf(name: string): string
    confirmRemove(name: string): string
    nightLight: string
    offWithPc: string
    inGroup(name: string): string
    releasedNote: string
    members(n: number): string
    join: string
    split: string
    splitNote: string
    deleteGroup: string
    confirmDeleteGroup(name: string): string
  }
  add: {
    title: string
    scanning: string
    scanAgain: string
    nothingFound: string
    noName: string
    signal(rssi: number | null): string
    blink: string
    choose: string
    chooseLabel(name: string): string
    name: string
    group: string
    add: string
    back: string
    close: string
  }
  autostart: {
    title: string
    hint: string
  }
  popup: {
    openWindow: string
  }
  language: {
    title: string
    /** The "follow Windows" option; `current` is the language name it means now. */
    system(current: string): string
  }
  appearance: {
    title: string
    theme: string
    themes: Record<ThemeSetting, string>
    accent: string
    /** The "follow the Windows accent" choice. */
    windowsAccent: string
    /** Why that choice is unavailable. */
    windowsAccentNone: string
    custom: string
    /** Names of the preset colors, for screen readers and tooltips. */
    presets: Record<AccentPreset['id'], string>
  }
}

/**
 * Language names in their own language, the same in every translation:
 * a user who landed in a language they cannot read still finds theirs.
 */
export const LANGUAGE_NAMES: Record<Language, string> = {
  uk: 'Українська',
  en: 'English',
}
