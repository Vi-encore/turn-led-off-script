import { useEffect, useState } from 'react'
import { useI18n } from '../i18n/I18nProvider'

interface Props {
  onError(error: unknown): void
}

/**
 * Shows what Windows will really do at sign-in. Re-read whenever the window
 * gets focus: the user may have changed it in the tray menu or in Windows'
 * "Startup apps" settings while the window was hidden.
 */
export function AutostartToggle({ onError }: Props) {
  const { t } = useI18n()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const read = () => void window.led.getAutostart().then(setEnabled, onError)
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [onError])

  const toggle = async () => {
    setBusy(true)
    try {
      setEnabled(await window.led.setAutostart(!enabled))
    } catch (e) {
      onError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card row">
      <div>
        <span className="label">{t.autostart.title}</span>
        <div className="hint">{t.autostart.hint}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled === true}
        aria-label={t.autostart.title}
        className={`switch ${enabled ? 'switch-on' : ''}`}
        disabled={enabled === null || busy}
        onClick={toggle}
      >
        <span className="switch-knob" />
      </button>
    </section>
  )
}
