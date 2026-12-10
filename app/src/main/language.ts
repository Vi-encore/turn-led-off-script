import { LANGUAGES, type Language, type LanguageSetting } from '@shared/api'

export const FALLBACK_LANGUAGE: Language = 'en'

/**
 * Which language the window should use.
 *
 * A fixed choice wins. With `auto`, walk the Windows display-language list
 * in the user's order and take the first language we have a translation
 * for. Only the base language counts ("uk-UA" and "uk" are both Ukrainian).
 * So `en-US, uk-UA` gives English (the user put English first), and
 * `ru-RU, uk-UA` gives Ukrainian (Russian is skipped as unsupported).
 */
export function resolveLanguage(setting: LanguageSetting, systemLanguages: readonly string[]): Language {
  if (setting !== 'auto') return setting
  for (const tag of systemLanguages) {
    const base = tag.toLowerCase().split(/[-_]/)[0]
    if ((LANGUAGES as readonly string[]).includes(base)) return base as Language
  }
  return FALLBACK_LANGUAGE
}
