import { useState } from 'react'
import { stripName, type StripsSettings } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'
import { toHex, toObject } from '../lib/color'
import { connectionTone } from '../lib/status'
import type { TabView } from '../lib/tabView'
import { BrightnessControl } from './BrightnessControl'
import { ColorControl } from './ColorControl'

interface Props {
  view: TabView
  strips: StripsSettings
  serviceReady: boolean
  /** The whole group follows the screen. */
  followsScreen: boolean
  onError(error: unknown): void
}

/** The strips of a joined group, each expandable to its own color and brightness. */
export function GroupMembers({ view, strips, serviceReady, followsScreen, onError }: Props) {
  const { t } = useI18n()
  const [open, setOpen] = useState<string | null>(null)

  return (
    <section className="card">
      <span className="label">{t.members.title}</span>
      <ul className="list">
        {view.members.map((m) => {
          const name = stripName(strips, m.address, t.stripN)
          const expanded = open === m.address
          const disabled = !serviceReady || m.connection !== 'connected'
          return (
            <li key={m.address}>
              <button
                type="button"
                className="list-row"
                aria-expanded={expanded}
                aria-label={t.members.adjust(name)}
                onClick={() => setOpen(expanded ? null : m.address)}
              >
                <span className={`dot dot-${connectionTone(m.connection)}`} aria-hidden="true" />
                <span className="grow">
                  {name}
                  <span className="hint"> · {t.connection[m.connection]}</span>
                </span>
                {m.color && m.power && <span className="swatch small" style={{ background: toHex(toObject(m.color)) }} />}
                {m.brightness !== null && <span className="value">{m.brightness}%</span>}
              </button>
              {expanded && (
                <div className="list-detail">
                  <BrightnessControl
                    target={{ strip: m.address }}
                    brightness={m.brightness}
                    disabled={disabled}
                    compact
                    onError={onError}
                  />
                  <ColorControl
                    target={{ strip: m.address }}
                    color={m.color}
                    disabled={disabled}
                    followsScreen={followsScreen}
                    compact
                    onError={onError}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
