import { useState } from 'react'
import type { ScreenSyncInfo } from '@shared/screenSync'
import { useI18n } from '../i18n/I18nProvider'
import { toHex, toObject } from '../lib/color'
import { connectionTone } from '../lib/status'
import type { TabView } from '../lib/tabView'
import type { useControls } from '../lib/useControls'
import { BrightnessControl } from './BrightnessControl'
import { ColorControl } from './ColorControl'
import { PowerSwitch } from './PowerToggle'
import { followsScreen, ScreenSyncCard } from './ScreenSyncCard'

/**
 * The tray panel with several tabs: one row per tab with its power switch;
 * a row expands to its brightness, color and screen color.
 */
export function PopupTabList({
  views,
  serviceReady,
  screenSync,
  statusOf,
  onError,
}: {
  views: TabView[]
  serviceReady: boolean
  screenSync: ScreenSyncInfo | null
  statusOf: ReturnType<typeof useControls>['statusOf']
  onError(e: unknown): void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState<string | null>(null)
  return (
    <ul className="list popup-list">
      {views.map((v) => {
        const status = statusOf(v)
        const disabled = !serviceReady || !status.controlsEnabled
        const expanded = open === v.key
        return (
          <li key={v.key} className="card popup-row">
            <div className="row">
              <button
                type="button"
                className="list-row grow"
                aria-expanded={expanded}
                aria-label={t.members.adjust(v.name)}
                onClick={() => setOpen(expanded ? null : v.key)}
              >
                <span className={`dot dot-${connectionTone(v.connection)}`} aria-hidden="true" />
                <span className="grow">
                  {v.name}
                  <span className="hint"> · {status.text}</span>
                </span>
                {v.power !== false && v.color && <span className="swatch small" style={{ background: toHex(toObject(v.color)) }} />}
              </button>
              <PowerSwitch target={v.target} power={v.power} disabled={disabled} label={`${t.power}: ${v.name}`} onError={onError} />
            </div>
            {expanded && (
              <div className="list-detail">
                <BrightnessControl
                  target={v.target}
                  brightness={v.brightness}
                  mixed={v.mixedBrightness}
                  disabled={disabled}
                  compact
                  onError={onError}
                />
                <ColorControl
                  target={v.target}
                  color={v.color}
                  mixed={v.mixedColor}
                  disabled={disabled}
                  followsScreen={followsScreen(screenSync, v)}
                  compact
                  onError={onError}
                />
                <ScreenSyncCard view={v} info={screenSync} controlsEnabled={!disabled} compact onError={onError} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
