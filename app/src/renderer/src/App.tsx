import { AutostartToggle } from './components/AutostartToggle'
import { BrightnessControl } from './components/BrightnessControl'
import { ColorControl } from './components/ColorControl'
import { DevicePanel } from './components/DevicePanel'
import { LanguageSelect } from './components/LanguageSelect'
import { NightLightRow } from './components/NightLightRow'
import { PowerToggle } from './components/PowerToggle'
import { StatusHeader } from './components/StatusHeader'
import { Toasts } from './components/Toasts'
import { I18nProvider } from './i18n/I18nProvider'
import { useControls } from './lib/useControls'

export function App() {
  return (
    <I18nProvider>
      <MainWindow />
    </I18nProvider>
  )
}

function MainWindow() {
  const { state, status, toasts, onError, disabled, serviceReady } = useControls()

  return (
    <main className="app">
      <StatusHeader status={status} />
      <PowerToggle power={state?.power ?? null} disabled={disabled} onError={onError} />
      <ColorControl color={state?.color ?? null} disabled={disabled} onError={onError} />
      <BrightnessControl brightness={state?.brightness ?? null} disabled={disabled} onError={onError} />
      <NightLightRow nightLight={state?.night_light ?? null} serviceReady={serviceReady} onError={onError} />
      <DevicePanel address={state?.address ?? null} serviceReady={serviceReady} onError={onError} />
      <AutostartToggle onError={onError} />
      <LanguageSelect onError={onError} />
      <Toasts toasts={toasts} />
    </main>
  )
}
