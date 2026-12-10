import type { StatusView } from '../lib/status'

export function StatusHeader({ status }: { status: StatusView }) {
  return (
    <header className="status" role="status" aria-live="polite">
      <span className={`dot dot-${status.tone}`} aria-hidden="true" />
      <div>
        <div className="status-text">{status.text}</div>
        {status.detail && <div className="status-detail">{status.detail}</div>}
      </div>
    </header>
  )
}
