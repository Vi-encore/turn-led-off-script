import { BrightnessControl } from './components/BrightnessControl'
import { ColorControl } from './components/ColorControl'
import { DevicePanel } from './components/DevicePanel'
import { NightLightRow } from './components/NightLightRow'
import { PowerToggle } from './components/PowerToggle'
import { StatusHeader } from './components/StatusHeader'
import { describeStatus, errorMessage } from './lib/status'
import { useLed } from './lib/useLed'
import { useToasts } from './lib/useToasts'

export function App() {
  const { service, state } = useLed()
  const { toasts, show } = useToasts()
  const status = describeStatus(service, state)
  const disabled = !status.controlsEnabled
  const serviceReady = service.kind === 'ready'
  const onError = (e: unknown) => show(errorMessage(e))

  return (
    <main className="app">
      <StatusHeader status={status} />
      <PowerToggle power={state?.power ?? null} disabled={disabled} onError={onError} />
      <ColorControl color={state?.color ?? null} disabled={disabled} onError={onError} />
      <BrightnessControl brightness={state?.brightness ?? null} disabled={disabled} onError={onError} />
      <NightLightRow nightLight={state?.night_light ?? null} serviceReady={serviceReady} onError={onError} />
      <DevicePanel address={state?.address ?? null} serviceReady={serviceReady} onError={onError} />
      <div className="toasts" aria-live="assertive">
        {toasts.map((t) => (
          <div key={t.id} className="toast" role="alert">
            {t.text}
          </div>
        ))}
      </div>
    </main>
  )
}
