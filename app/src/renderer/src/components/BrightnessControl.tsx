import { useI18n } from '../i18n/I18nProvider'
import { useLiveControl } from '../lib/useLiveControl'

interface Props {
  brightness: number | null
  disabled: boolean
  onError(error: unknown): void
}

export function BrightnessControl({ brightness, disabled, onError }: Props) {
  const { t } = useI18n()
  const [value, change] = useLiveControl<number>(brightness ?? 100, (level) => window.led.setBrightness(level), {
    onError,
  })

  return (
    <section className={`card ${disabled ? 'is-disabled' : ''}`}>
      <label className="row" htmlFor="brightness">
        <span className="label">{t.brightness}</span>
        <span className="value">{value}%</span>
      </label>
      <input
        id="brightness"
        aria-label={t.brightness}
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => change(Number(e.target.value))}
      />
    </section>
  )
}
