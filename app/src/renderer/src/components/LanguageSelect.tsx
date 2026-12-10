import { LANGUAGES, type LanguageSetting } from '@shared/api'
import { useI18n } from '../i18n/I18nProvider'
import { LANGUAGE_NAMES } from '../i18n/messages'

interface Props {
  onError(error: unknown): void
}

export function LanguageSelect({ onError }: Props) {
  const { t, info, setLanguage } = useI18n()

  return (
    <section className="card row">
      <label className="label" htmlFor="language">
        {t.language.title}
      </label>
      <select
        id="language"
        className="select"
        value={info.setting}
        onChange={(e) => setLanguage(e.target.value as LanguageSetting).catch(onError)}
      >
        <option value="auto">{t.language.system(LANGUAGE_NAMES[info.system])}</option>
        {LANGUAGES.map((lang) => (
          // Written in its own language, so it can be found from any language.
          <option key={lang} value={lang} lang={lang}>
            {LANGUAGE_NAMES[lang]}
          </option>
        ))}
      </select>
    </section>
  )
}
