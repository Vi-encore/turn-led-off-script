import { useState } from 'react'
import type { Target } from '@shared/protocol'
import { useI18n } from '../i18n/I18nProvider'

interface SwitchProps {
  /** What the switch acts on; null disables it. */
  target: Target | null
  /** `partial`: a group with some strips on; switching it turns all on. */
  power: boolean | 'partial' | null
  disabled: boolean
  label: string
  onError(error: unknown): void
}

/**
 * Not optimistic on purpose: the switch shows the strip's real state from
 * the service. While a request is in flight it is only marked busy, so after
 * a failure it simply stays where the strip really is.
 */
export function PowerSwitch({ target, power, disabled, label, onError }: SwitchProps) {
  const [busy, setBusy] = useState(false)
  const on = power === true
  const partial = power === 'partial'

  const toggle = async () => {
    if (!target) return
    setBusy(true)
    try {
      await window.led.setPower(target, !on)
    } catch (e) {
      onError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={partial ? 'mixed' : on}
      aria-label={label}
      aria-busy={busy}
      className={`switch ${on ? 'switch-on' : ''} ${partial ? 'switch-partial' : ''}`}
      disabled={!target || disabled || busy}
      onClick={toggle}
    >
      <span className="switch-knob" />
    </button>
  )
}

export function PowerToggle(props: Omit<SwitchProps, 'label'>) {
  const { t } = useI18n()
  return (
    <section className="card row">
      <span className="label">{t.power}</span>
      <PowerSwitch {...props} label={t.power} />
    </section>
  )
}
