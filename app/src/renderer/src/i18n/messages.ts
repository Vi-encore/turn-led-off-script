import type { Language, RestartReason } from '@shared/api'
import type { ErrorCode } from '@shared/protocol'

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
    reasons: Record<RestartReason, string>
  }
  /** Known error codes; anything else shows the error's own message. */
  errors: Partial<Record<ErrorCode, string>>
  unknownError: string
  power: string
  color: string
  brightness: string
  nightLight: {
    title: string
    now(active: boolean | null): string
  }
  device: {
    title: string
    notChosen: string
    find: string
    scanning: string
    scanAgain: string
    nothingFound: string
    noName: string
    chosen: string
    choose: string
    chooseLabel(name: string): string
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
}

/**
 * Language names in their own language, the same in every translation:
 * a user who landed in a language they cannot read still finds theirs.
 */
export const LANGUAGE_NAMES: Record<Language, string> = {
  uk: 'Українська',
  en: 'English',
}
