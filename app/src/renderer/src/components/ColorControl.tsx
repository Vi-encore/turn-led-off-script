import { RgbColorPicker } from 'react-colorful'
import type { Rgb } from '@shared/protocol'
import { toHex, toObject, type RgbObject } from '../lib/color'
import { useI18n } from '../i18n/I18nProvider'
import { useLiveControl } from '../lib/useLiveControl'

interface Props {
  color: Rgb | null
  disabled: boolean
  onError(error: unknown): void
}

export function ColorControl({ color, disabled, onError }: Props) {
  const { t } = useI18n()
  const [value, change] = useLiveControl<RgbObject>(
    toObject(color),
    ({ r, g, b }) => window.led.setColor(r, g, b),
    { onError },
  )

  return (
    <section className={`card ${disabled ? 'is-disabled' : ''}`} aria-disabled={disabled}>
      <div className="row">
        <span className="label">{t.color}</span>
        <span className="swatch" style={{ background: toHex(value) }} aria-label={toHex(value)} />
      </div>
      {/* react-colorful has no `disabled` prop: an inert wrapper blocks input
          and keeps it out of keyboard focus while the strip is not connected. */}
      <div className="picker" inert={disabled}>
        <RgbColorPicker color={value} onChange={change} />
      </div>
    </section>
  )
}
