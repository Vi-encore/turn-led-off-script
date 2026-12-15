import type { Flags } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'

interface Props {
  /** The strip's or group's name, for the checkboxes' accessible names. */
  label: string
  nightLight: boolean
  offWithPc: boolean
  onChange(flags: Flags): void
}

/** The "Night Light" and "turn off with the PC" checkboxes of a strip or group. */
export function FlagBoxes({ label, nightLight, offWithPc, onChange }: Props) {
  const { t } = useI18n()
  return (
    <div className="row-wrap flags">
      <label className="check">
        <input
          type="checkbox"
          checked={nightLight}
          aria-label={`${t.strips.nightLight}: ${label}`}
          onChange={(e) => onChange({ nightLight: e.target.checked })}
        />
        {t.strips.nightLight}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={offWithPc}
          aria-label={`${t.strips.offWithPc}: ${label}`}
          onChange={(e) => onChange({ offWithPc: e.target.checked })}
        />
        {t.strips.offWithPc}
      </label>
    </div>
  )
}
