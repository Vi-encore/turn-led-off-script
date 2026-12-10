import { useState } from 'react'
import type { LedState } from '@shared/protocol'

interface Props {
  nightLight: LedState['night_light'] | null
  serviceReady: boolean
  onError(error: unknown): void
}

export function NightLightRow({ nightLight, serviceReady, onError }: Props) {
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
        <span className="label">Синхронізація з нічником</span>
        <div className="hint">
          Нічник зараз: {nightLight ? (nightLight.active ? 'увімкнений' : 'вимкнений') : '—'}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={sync}
        aria-label="Синхронізація з нічником"
        className={`switch ${sync ? 'switch-on' : ''}`}
        disabled={!serviceReady || !nightLight || busy}
        onClick={toggle}
      >
        <span className="switch-knob" />
      </button>
    </section>
  )
}
