import type { Toast } from '../lib/useToasts'

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" aria-live="assertive">
      {toasts.map((t) => (
        <div key={t.id} className="toast" role="alert">
          {t.text}
        </div>
      ))}
    </div>
  )
}
