import { useState } from 'react'
import type { StripsOp, Tab } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'

interface Props {
  /** Whether Windows Night Light is on now; null while unknown. */
  active: boolean | null
  /** The tab whose checkbox this is, and its value. */
  tab: Tab | null
  enabled: boolean
  serviceReady: boolean
  onError(error: unknown): void
}

/** The operation that sets a tab's checkboxes: a group's, or a separate strip's. */
export function flagsOp(tab: Tab, flags: { nightLight?: boolean; offWithPc?: boolean }): StripsOp {
  return tab.kind === 'group' ? { op: 'setGroupFlags', id: tab.id, ...flags } : { op: 'setStripFlags', address: tab.address, ...flags }
}

export function NightLightRow({ active, tab, enabled, serviceReady, onError }: Props) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)

  const toggle = async () => {
    if (!tab) return
    setBusy(true)
    try {
      await window.led.changeStrips(flagsOp(tab, { nightLight: !enabled }))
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
        <div className="hint">{t.nightLight.now(active)}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={t.nightLight.title}
        className={`switch ${enabled ? 'switch-on' : ''}`}
        disabled={!serviceReady || !tab || busy}
        onClick={toggle}
      >
        <span className="switch-knob" />
      </button>
    </section>
  )
}
