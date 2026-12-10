import { useState } from 'react'
import type { LedState } from '@shared/protocol'
import { useI18n } from '../i18n/I18nProvider'

interface Props {
  nightLight: LedState['night_light'] | null
  serviceReady: boolean
  onError(error: unknown): void
}

export function NightLightRow({ nightLight, serviceReady, onError }: Props) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const sync = nightLight?.sync ?? false

  const toggle = async () => {
    setBusy(true)
    try {
      await window.led.setNightLightSync(!sync)
    } catch (e) {
      onError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card row">
      <div>
        <span className="label">{t.nightLight.title}</span>
        <div className="hint">{t.nightLight.now(nightLight ? nightLight.active : null)}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={sync}
        aria-label={t.nightLight.title}
        className={`switch ${sync ? 'switch-on' : ''}`}
        disabled={!serviceReady || !nightLight || busy}
        onClick={toggle}
      >
        <span className="switch-knob" />
      </button>
    </section>
  )
}
