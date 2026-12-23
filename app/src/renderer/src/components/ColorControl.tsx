import { RgbColorPicker } from 'react-colorful'
import type { Rgb, Target } from '@shared/protocol'
import { toHex, toObject, type RgbObject } from '../lib/color'
import { useI18n } from '../i18n/I18nProvider'
import { useLiveControl } from '../lib/useLiveControl'

interface Props {
  /** What the control acts on; null disables it. */
  target: Target | null
  color: Rgb | null
  /** A group whose strips have different colors. */
  mixed?: boolean
  disabled: boolean
  /** The screen sets the color now: a note takes the place of the picker. */
  followsScreen?: boolean
  /** Smaller, without a card: inside a list row. */
  compact?: boolean
  onError(error: unknown): void
}

export function ColorControl({ target, color, mixed = false, disabled, followsScreen = false, compact = false, onError }: Props) {
  const { t } = useI18n()
  const [value, change] = useLiveControl<RgbObject>(
    toObject(color),
    ({ r, g, b }) => window.led.setColor(target!, r, g, b),
    { onError },
  )
  // Until the user picks one, a group with different colors says so instead of a swatch.
  const showMixed = mixed && color === null

  return (
    <section
      className={`${compact ? 'compact' : 'card'} ${disabled ? 'is-disabled' : ''}`}
      aria-disabled={disabled}
      aria-label={compact ? t.color : undefined}
    >
      <div className="row">
        <span className="label">{t.color}</span>
        {showMixed ? (
          <span className="value">{t.mixed}</span>
        ) : (
          <span className="swatch" style={{ background: toHex(value) }} aria-label={toHex(value)} />
        )}
      </div>
      {/* react-colorful has no `disabled` prop: an inert wrapper blocks input
          and keeps it out of keyboard focus while the strip is not connected. */}
      {followsScreen ? (
        <div className="hint">{t.screenSync.colorNote}</div>
      ) : (
        <div className={`picker ${compact ? 'picker-small' : ''}`} inert={disabled}>
          <RgbColorPicker color={value} onChange={change} />
        </div>
      )}
    </section>
  )
}
