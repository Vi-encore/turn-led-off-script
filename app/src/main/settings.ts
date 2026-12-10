import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { LANGUAGE_SETTINGS, type LanguageSetting } from '@shared/api'

export interface AppSettings {
  /** MAC address of the chosen strip; null means "not chosen, let the service use .env". */
  address: string | null
  nightLightSync: boolean
  /** Window language; `auto` follows the Windows display-language list on every start. */
  language: LanguageSetting
  /** The "still running in the tray" notification was shown once already. */
  trayHintShown: boolean
}

export const DEFAULT_SETTINGS: AppSettings = { address: null, nightLightSync: true, language: 'auto', trayHintShown: false }

export const MAC_RE = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/

/** Keep only valid fields; anything broken falls back to the default. */
function sanitize(raw: unknown): AppSettings {
  const v = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  return {
    address: typeof v.address === 'string' && MAC_RE.test(v.address) ? v.address.toUpperCase() : null,
    nightLightSync: typeof v.nightLightSync === 'boolean' ? v.nightLightSync : DEFAULT_SETTINGS.nightLightSync,
    language: LANGUAGE_SETTINGS.includes(v.language as LanguageSetting)
      ? (v.language as LanguageSetting)
      : DEFAULT_SETTINGS.language,
    trayHintShown: v.trayHintShown === true,
  }
}

/**
 * The app's own settings, in settings.json under Electron's userData folder
 * (%APPDATA%\<app name>). The app, not the service, owns them: it passes
 * them to the service as command-line flags on every (re)start.
 */
export class SettingsStore {
  private _current: AppSettings = { ...DEFAULT_SETTINGS }

  constructor(
    private readonly file: string,
    private readonly log: (message: string) => void = () => {},
  ) {}

  get current(): AppSettings {
    return this._current
  }

  load(): AppSettings {
    try {
      this._current = sanitize(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.log(`settings file unreadable, using defaults: ${(e as Error).message}`)
      }
      this._current = { ...DEFAULT_SETTINGS }
    }
    return this._current
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this._current = sanitize({ ...this._current, ...patch })
    this.write()
    return this._current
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
