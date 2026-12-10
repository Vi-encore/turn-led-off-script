import { useEffect, useState } from 'react'
import { BrightnessControl } from './components/BrightnessControl'
import { ColorControl } from './components/ColorControl'
import { NightLightRow } from './components/NightLightRow'
import { PowerSwitch, PowerToggle } from './components/PowerToggle'
import { StatusHeader } from './components/StatusHeader'
import { Toasts } from './components/Toasts'
import { I18nProvider, useI18n } from './i18n/I18nProvider'
import { toHex, toObject } from './lib/color'
import { connectionTone } from './lib/status'
import type { TabView } from './lib/tabView'
import { useControls } from './lib/useControls'

/**
 * The tray panel. It is a separate window of the same page (`?view=popup`),
 * so it gets the same state events and stays in sync with the main window.
 * One tab: the quick controls as before. Several: a list of rows that expand.
 */
export function Popup() {
  return (
    <I18nProvider>
      <PopupPanel />
    </I18nProvider>
  )
}

function PopupPanel() {
  const { t, state, views, toasts, onError, serviceReady, statusOf } = useControls()

  // Escape hides the panel (see LedApi.hidePopup for why not window.close()).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && void window.led.hidePopup()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const single = views.length <= 1
  const view = views[0] ?? null
  const status = statusOf(view)
  const disabled = !status.controlsEnabled

  return (
    <main className="app">
      {single ? (
        <>
          <StatusHeader status={status} />
          <PowerToggle target={view?.target ?? null} power={view?.power ?? null} disabled={disabled} onError={onError} />
          <BrightnessControl
            target={view?.target ?? null}
            brightness={view?.brightness ?? null}
            mixed={view?.mixedBrightness}
            disabled={disabled}
            onError={onError}
          />
          <ColorControl
            target={view?.target ?? null}
            color={view?.color ?? null}
            mixed={view?.mixedColor}
            disabled={disabled}
            onError={onError}
          />
          <NightLightRow
            active={state?.night_light.active ?? null}
            tab={view?.tab ?? null}
            enabled={view?.nightLight ?? false}
            serviceReady={serviceReady}
            onError={onError}
          />
        </>
      ) : (
        <>
          {!serviceReady && <StatusHeader status={status} />}
          <TabList views={views} serviceReady={serviceReady} statusOf={statusOf} onError={onError} />
        </>
      )}
      <button type="button" className="button wide" onClick={() => void window.led.showMainWindow().catch(onError)}>
        {t.popup.openWindow}
      </button>
      <Toasts toasts={toasts} />
    </main>
  )
}

function TabList({
  views,
  serviceReady,
  statusOf,
  onError,
}: {
  views: TabView[]
  serviceReady: boolean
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
                <ColorControl target={v.target} color={v.color} mixed={v.mixedColor} disabled={disabled} compact onError={onError} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
