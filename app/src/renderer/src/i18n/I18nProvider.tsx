import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Language, LanguageInfo, LanguageSetting } from '@shared/api'
import { en } from './en'
import type { Messages } from './messages'
import { uk } from './uk'

const DICTIONARIES: Record<Language, Messages> = { uk, en }

/** Used only if the main process cannot be asked (should not happen). */
const FALLBACK: LanguageInfo = { setting: 'auto', resolved: 'en', system: 'en' }

interface I18n {
  /** The texts in the current language. */
  t: Messages
  info: LanguageInfo
  setLanguage(setting: LanguageSetting): Promise<void>
}

const I18nContext = createContext<I18n | null>(null)

/**
 * Asks the main process which language to use and renders nothing until it
 * answers (a local call, a few milliseconds), so the window never flashes
 * in the wrong language first.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<LanguageInfo | null>(null)

  useEffect(() => {
    let live = true
    window.led.getLanguage().then(
      (i) => live && setInfo(i),
      () => live && setInfo(FALLBACK),
    )
    return () => {
      live = false
    }
  }, [])

  // Screen readers pick their pronunciation from <html lang>.
  useEffect(() => {
    if (info) document.documentElement.lang = info.resolved
  }, [info])

  const setLanguage = useCallback(async (setting: LanguageSetting) => {
    setInfo(await window.led.setLanguage(setting))
  }, [])

  const value = useMemo(
    () => (info ? { t: DICTIONARIES[info.resolved], info, setLanguage } : null),
    [info, setLanguage],
  )

  if (!value) return null
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18n {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside I18nProvider')
  return value
}
