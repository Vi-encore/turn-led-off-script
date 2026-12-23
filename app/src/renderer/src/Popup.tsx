import { useEffect } from 'react'
import { PopupTabList } from './components/PopupTabList'
import { StatusHeader } from './components/StatusHeader'
import { TabControls } from './components/TabControls'
import { Toasts } from './components/Toasts'
import { I18nProvider } from './i18n/I18nProvider'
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
  const { t, state, screenSync, views, toasts, onError, serviceReady, statusOf } = useControls()

  // Escape hides the panel (see LedApi.hidePopup for why not window.close()).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && void window.led.hidePopup()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const single = views.length <= 1
  const view = views[0] ?? null
  const status = statusOf(view)

  return (
    <main className="app">
      {single ? (
        <>
          <StatusHeader status={status} />
          <TabControls
            view={view}
            nightLightActive={state?.night_light.active ?? null}
            controlsEnabled={status.controlsEnabled}
            serviceReady={serviceReady}
            screenSync={screenSync}
            order="popup"
            onError={onError}
          />
        </>
      ) : (
        <>
          {!serviceReady && <StatusHeader status={status} />}
          <PopupTabList views={views} serviceReady={serviceReady} screenSync={screenSync} statusOf={statusOf} onError={onError} />
        </>
      )}
      <button type="button" className="button wide" onClick={() => void window.led.showMainWindow().catch(onError)}>
        {t.popup.openWindow}
      </button>
      <Toasts toasts={toasts} />
    </main>
  )
}
