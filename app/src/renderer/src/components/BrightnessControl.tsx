import { useId } from 'react'
import type { Target } from '@shared/protocol'
import { useI18n } from '../i18n/I18nProvider'
import { useLiveControl } from '../lib/useLiveControl'

interface Props {
  /** What the control acts on; null disables it. */
  target: Target | null
  brightness: number | null
  /** A group whose strips have different brightness. */
  mixed?: boolean
  disabled: boolean
  /** Smaller, without a card: inside a list row. */
  compact?: boolean
  onError(error: unknown): void
}

export function BrightnessControl({ target, brightness, mixed = false, disabled, compact = false, onError }: Props) {
  const { t } = useI18n()
  // Several sliders can be on screen (a group and its strips): each needs its own id.
  const id = useId()
  const [value, change] = useLiveControl<number>(brightness ?? 100, (level) => window.led.setBrightness(target!, level), {
    onError,
  })

  return (
    <section className={`${compact ? 'compact' : 'card'} ${disabled ? 'is-disabled' : ''}`}>
      <label className="row" htmlFor={id}>
        <span className="label">{t.brightness}</span>
        <span className="value">{mixed && brightness === null ? t.mixed : `${value}%`}</span>
      </label>
      <input
        id={id}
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
