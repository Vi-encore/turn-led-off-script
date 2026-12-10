import { useState, type KeyboardEvent } from 'react'
import { MAX_NAME_LENGTH } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'

interface Props {
  initial: string
  label: string
  placeholder?: string
  /** The confirm button's text; "Save" by default. */
  saveLabel?: string
  onSave(value: string): void
  onCancel(): void
}

/** A name field with save and cancel; Enter saves, Escape cancels. */
export function InlineEdit({ initial, label, placeholder, saveLabel, onSave, onCancel }: Props) {
  const { t } = useI18n()
  const [value, setValue] = useState(initial)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') onSave(value)
    if (e.key === 'Escape') {
      e.stopPropagation() // not the tray panel's "hide on Escape"
      onCancel()
    }
  }
  return (
    <div className="row inline-edit">
      <input
        className="input"
        aria-label={label}
        placeholder={placeholder}
        maxLength={MAX_NAME_LENGTH}
        value={value}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <button type="button" className="button" onClick={() => onSave(value)}>
        {saveLabel ?? t.strips.save}
      </button>
      <button type="button" className="button" onClick={onCancel}>
        {t.strips.cancel}
      </button>
    </div>
  )
}

/** A question with a destructive confirm button and cancel. */
export function Confirm({ text, confirm, onConfirm, onCancel }: { text: string; confirm: string; onConfirm(): void; onCancel(): void }) {
  const { t } = useI18n()
  return (
    <div className="confirm" role="alertdialog" aria-label={text}>
      <p className="hint">{text}</p>
      <div className="row-end">
        <button type="button" className="button danger" onClick={onConfirm}>
          {confirm}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          {t.strips.cancel}
        </button>
      </div>
    </div>
  )
}
