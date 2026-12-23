import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DEFAULT_ACCENT,
  isThemeSetting,
  parseAccentSetting,
  type AccentSetting,
  type ThemeSetting,
} from '@shared/appearance'
import { LANGUAGE_SETTINGS, type LanguageSetting } from '@shared/api'
import { DEFAULT_SCREEN_SYNC, isSyncMode, isWarmth, type ScreenSyncSettings } from '@shared/screenSync'
import { MAC_RE, MAX_NAME_LENGTH, type GroupSetting, type StripSetting, type StripsSettings } from '@shared/strips'

export interface AppSettings extends StripsSettings {
  /** Window language; `auto` follows the Windows display-language list on every start. */
  language: LanguageSetting
  /** Window theme; `system` follows the Windows app mode. */
  theme: ThemeSetting
  /** Accent color: `system` follows the Windows accent, otherwise `#rrggbb`. */
  accent: AccentSetting
  /** Mode, monitor and warmth of the screen color. */
  screenSync: ScreenSyncSettings
  /** The "still running in the tray" notification was shown once already. */
  trayHintShown: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  strips: [],
  groups: [],
  language: 'auto',
  theme: 'system',
  accent: DEFAULT_ACCENT,
  screenSync: DEFAULT_SCREEN_SYNC,
  trayHintShown: false,
}

type Raw = Record<string, unknown>

const asRecord = (v: unknown): Raw => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : {})
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
const name = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_NAME_LENGTH) : '')

function sanitizeGroups(raw: unknown): GroupSetting[] {
  const groups: GroupSetting[] = []
  for (const item of Array.isArray(raw) ? raw : []) {
    const g = asRecord(item)
    if (typeof g.id !== 'string' || !g.id || groups.some((x) => x.id === g.id)) continue
    groups.push({
      id: g.id,
      name: name(g.name),
      joined: bool(g.joined, true),
      nightLight: bool(g.nightLight, false),
      offWithPc: bool(g.offWithPc, true),
    })
  }
  return groups
}

function sanitizeStrips(raw: unknown, groups: GroupSetting[]): StripSetting[] {
  const strips: StripSetting[] = []
  for (const item of Array.isArray(raw) ? raw : []) {
    const s = asRecord(item)
    if (typeof s.address !== 'string' || !MAC_RE.test(s.address)) continue
    const address = s.address.toUpperCase()
    if (strips.some((x) => x.address === address)) continue
    const group = typeof s.group === 'string' && groups.some((g) => g.id === s.group) ? s.group : null
    strips.push({
      address,
      name: name(s.name),
      group,
      nightLight: bool(s.nightLight, false),
      offWithPc: bool(s.offWithPc, true),
      connected: bool(s.connected, true),
    })
  }
  return strips
}

function sanitizeScreenSync(raw: unknown): ScreenSyncSettings {
  const v = asRecord(raw)
  return {
    mode: isSyncMode(v.mode) ? v.mode : DEFAULT_SCREEN_SYNC.mode,
    displayId: typeof v.displayId === 'string' && v.displayId ? v.displayId : null,
    warmth: isWarmth(v.warmth) ? v.warmth : DEFAULT_SCREEN_SYNC.warmth,
  }
}

/** Keep only valid fields; anything broken falls back to the default or is dropped. */
function sanitize(raw: unknown): AppSettings {
  const v = asRecord(raw)
  const groups = sanitizeGroups(v.groups)
  return {
    strips: sanitizeStrips(v.strips, groups),
    groups,
    language: LANGUAGE_SETTINGS.includes(v.language as LanguageSetting)
      ? (v.language as LanguageSetting)
      : DEFAULT_SETTINGS.language,
    theme: isThemeSetting(v.theme) ? v.theme : DEFAULT_SETTINGS.theme,
    accent: parseAccentSetting(v.accent) ?? DEFAULT_SETTINGS.accent,
    screenSync: sanitizeScreenSync(v.screenSync),
    trayHintShown: v.trayHintShown === true,
  }
}

/**
 * MAC_ADDRESS from the repo's .env (KEY=value lines), or null. Only the
 * first-format migration needs it: that version's service read it itself.
 */
export function readEnvAddress(file: string): string | null {
  try {
    const m = /^\s*MAC_ADDRESS\s*=\s*["']?([0-9A-Fa-f:]{17})["']?\s*$/m.exec(readFileSync(file, 'utf8'))
    return m ? m[1].toUpperCase() : null
  } catch {
    return null
  }
}

/** The first version kept one `address` and one `nightLightSync` flag. */
export function isFirstFormat(raw: unknown): boolean {
  const v = asRecord(raw)
  return !('strips' in v) && ('address' in v || 'nightLightSync' in v)
}

/**
 * The first version's single strip becomes the first strip of the list,
 * without a name, with Night Light as the old sync switch said, "turn off
 * with the PC" on (it always was) and connected.
 */
export function migrateFirstFormat(raw: unknown, envAddress: string | null = null): AppSettings {
  const v = asRecord(raw)
  // address: null meant "the service takes MAC_ADDRESS from .env".
  const remembered = typeof v.address === 'string' ? v.address : envAddress
  const address = remembered && MAC_RE.test(remembered) ? remembered.toUpperCase() : null
  const strips: StripSetting[] = address
    ? [{ address, name: '', group: null, nightLight: bool(v.nightLightSync, true), offWithPc: true, connected: true }]
    : []
  return sanitize({ ...v, strips, groups: [] })
}

/**
 * The app's own settings, in settings.json under Electron's userData folder
 * (%APPDATA%\<app name>). The app, not the service, owns them: it sends the
 * strips and groups to the service with `configure` after every (re)start.
 */
export class SettingsStore {
  private _current: AppSettings = { ...DEFAULT_SETTINGS }

  /**
   * `envAddress`: MAC_ADDRESS from the repo's .env, read only when migrating
   * a first-format file without an address (the first version's service
   * fell back to it).
   */
  constructor(
    private readonly file: string,
    private readonly log: (message: string) => void = () => {},
    private readonly envAddress: () => string | null = () => null,
  ) {}

  get current(): AppSettings {
    return this._current
  }

  load(): AppSettings {
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.log(`settings file unreadable, using defaults: ${(e as Error).message}`)
      }
      this._current = { ...DEFAULT_SETTINGS }
      return this._current
    }

    if (isFirstFormat(raw)) {
      this.backUpFirstFormat()
      this._current = migrateFirstFormat(raw, this.envAddress())
      this.log(`settings migrated from the first format: ${this._current.strips.length} strip(s)`)
      this.write()
    } else {
      this._current = sanitize(raw)
    }
    return this._current
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this._current = sanitize({ ...this._current, ...patch })
    this.write()
    return this._current
  }

  /** settings.v1.json next to settings.json, once: to go back to the first version by hand. */
  private backUpFirstFormat(): void {
    const backup = join(dirname(this.file), 'settings.v1.json')
    try {
      if (!existsSync(backup)) copyFileSync(this.file, backup)
    } catch (e) {
      this.log(`could not back up the old settings: ${(e as Error).message}`)
    }
  }

  /**
   * Write to a temp file, then rename over the real one. A rename is atomic,
   * so a crash or power loss mid-write leaves either the old file or the new
   * one, never half of each.
   */
  private write(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this._current, null, 2), 'utf8')
      renameSync(tmp, this.file)
    } catch (e) {
      this.log(`could not save settings: ${(e as Error).message}`)
    }
  }
}
