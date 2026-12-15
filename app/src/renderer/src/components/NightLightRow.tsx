import { flagsOp, type Tab } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'
import { useBusyAction } from '../lib/useBusyAction'
import { SwitchCard } from './SwitchCard'

interface Props {
  /** Whether Windows Night Light is on now; null while unknown. */
  active: boolean | null
  /** The tab whose checkbox this is, and its value. */
  tab: Tab | null
  enabled: boolean
  serviceReady: boolean
  onError(error: unknown): void
}

export function NightLightRow({ active, tab, enabled, serviceReady, onError }: Props) {
  const { t } = useI18n()
  const { busy, run } = useBusyAction(onError)
  return (
    <SwitchCard
      title={t.nightLight.title}
      hint={t.nightLight.now(active)}
      checked={enabled}
      busy={busy}
      disabled={!serviceReady || !tab}
      onToggle={() => void run(() => window.led.changeStrips(flagsOp(tab!, { nightLight: !enabled })))}
    />
  )
}
