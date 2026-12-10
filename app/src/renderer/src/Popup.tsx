import { useEffect } from 'react'
import { BrightnessControl } from './components/BrightnessControl'
import { ColorControl } from './components/ColorControl'
import { NightLightRow } from './components/NightLightRow'
import { PowerToggle } from './components/PowerToggle'
import { StatusHeader } from './components/StatusHeader'
import { Toasts } from './components/Toasts'
import { I18nProvider } from './i18n/I18nProvider'
import { useControls } from './lib/useControls'

/**
 * The tray panel: the same controls as the main window, fewer of them.
 * It is a separate window of the same page (`?view=popup`), so it gets the
 * same state events and stays in sync with the main window.
 */
export function Popup() {
  return (
    <I18nProvider>
      <PopupPanel />
    </I18nProvider>
  )
}

function PopupPanel() {
  const { t, state, status, toasts, onError, disabled, serviceReady } = useControls()

  // Escape hides the panel (see LedApi.hidePopup for why not window.close()).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && void window.led.hidePopup()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <main className="app">
      <StatusHeader status={status} />
      <PowerToggle power={state?.power ?? null} disabled={disabled} onError={onError} />
      <BrightnessControl brightness={state?.brightness ?? null} disabled={disabled} onError={onError} />
      <ColorControl color={state?.color ?? null} disabled={disabled} onError={onError} />
      <NightLightRow nightLight={state?.night_light ?? null} serviceReady={serviceReady} onError={onError} />
      <button type="button" className="button wide" onClick={() => void window.led.showMainWindow().catch(onError)}>
        {t.popup.openWindow}
      </button>
      <Toasts toasts={toasts} />
    </main>
  )
}
