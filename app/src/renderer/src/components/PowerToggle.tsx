import { useState } from 'react'
import { useI18n } from '../i18n/I18nProvider'

interface Props {
  power: boolean | null
  disabled: boolean
  onError(error: unknown): void
}

/**
 * Not optimistic on purpose: the toggle shows the strip's real state from
 * the service. While a request is in flight it is only marked busy, so after
 * a failure it simply stays where the strip really is.
 */
export function PowerToggle({ power, disabled, onError }: Props) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const on = power === true

  const toggle = async () => {
    setBusy(true)
    try {
      await window.led.setPower(!on)
    } catch (e) {
      onError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card row">
      <span className="label">{t.power}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={t.power}
        aria-busy={busy}
        className={`switch ${on ? 'switch-on' : ''}`}
        disabled={disabled || busy}
        onClick={toggle}
      >
        <span className="switch-knob" />
      </button>
    </section>
  )
}
