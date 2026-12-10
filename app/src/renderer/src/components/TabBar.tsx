import type { KeyboardEvent } from 'react'
import { useI18n } from '../i18n/I18nProvider'
import { connectionTone } from '../lib/status'
import type { TabView } from '../lib/tabView'

interface Props {
  views: TabView[]
  selected: string
  onSelect(key: string): void
}

/** One tab per joined group and per separate strip; arrow keys move between them. */
export function TabBar({ views, selected, onSelect }: Props) {
  const { t } = useI18n()
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    const i = views.findIndex((v) => v.key === selected)
    onSelect(views[(i + step + views.length) % views.length].key)
  }
  return (
    <nav className="tabs" role="tablist" aria-label={t.tabs.label} onKeyDown={onKeyDown}>
      {views.map((v) => (
        <button
          key={v.key}
          type="button"
          role="tab"
          aria-selected={v.key === selected}
          tabIndex={v.key === selected ? 0 : -1}
          className={`tab ${v.key === selected ? 'tab-selected' : ''}`}
          onClick={() => onSelect(v.key)}
        >
          <span className={`dot dot-${connectionTone(v.connection)}`} aria-hidden="true" />
          {v.name}
        </button>
      ))}
    </nav>
  )
}
