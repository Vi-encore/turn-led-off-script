import { useI18n } from '../i18n/I18nProvider'
import { signalBars } from '../lib/devices'

/** Signal strength as 0-4 bars, with the dBm value for screen readers. */
export function SignalBars({ rssi }: { rssi: number | null }) {
  const { t } = useI18n()
  const bars = signalBars(rssi)
  return (
    <span className="signal" role="img" aria-label={t.add.signal(rssi)} title={t.add.signal(rssi)}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`bar ${i <= bars ? 'bar-on' : ''}`} style={{ height: `${i * 25}%` }} />
      ))}
    </span>
  )
}
