import { useI18n } from '../i18n/I18nProvider'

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
