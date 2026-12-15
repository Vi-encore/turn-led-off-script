import type { ReactNode } from 'react'
import type { TabView } from '../lib/tabView'
import { BrightnessControl } from './BrightnessControl'
import { ColorControl } from './ColorControl'
import { NightLightRow } from './NightLightRow'
import { PowerToggle } from './PowerToggle'

interface Props {
  /** The tab shown; null when there is no strip (the controls are disabled). */
  view: TabView | null
  /** Whether Windows Night Light is on now; null while unknown. */
  nightLightActive: boolean | null
  /** Power, color and brightness can be used (see describeStatus). */
  controlsEnabled: boolean
  serviceReady: boolean
  /**
   * `window`: color before brightness, as in the main window.
   * `popup`: brightness first, the control used most from the tray.
   */
  order: 'window' | 'popup'
  /** Shown between the light controls and Night Light (a group's members). */
  children?: ReactNode
  onError(error: unknown): void
}

/** The controls of one tab: power, color, brightness and its Night Light checkbox. */
export function TabControls({ view, nightLightActive, controlsEnabled, serviceReady, order, children, onError }: Props) {
  const target = view?.target ?? null
  const disabled = !controlsEnabled
  const color = (
    <ColorControl target={target} color={view?.color ?? null} mixed={view?.mixedColor} disabled={disabled} onError={onError} />
  )
  const brightness = (
    <BrightnessControl
      target={target}
      brightness={view?.brightness ?? null}
      mixed={view?.mixedBrightness}
      disabled={disabled}
      onError={onError}
    />
  )
  return (
    <>
      <PowerToggle target={target} power={view?.power ?? null} disabled={disabled} onError={onError} />
      {order === 'window' ? color : brightness}
      {order === 'window' ? brightness : color}
      {children}
      <NightLightRow
        active={nightLightActive}
        tab={view?.tab ?? null}
        enabled={view?.nightLight ?? false}
        serviceReady={serviceReady}
        onError={onError}
      />
    </>
  )
}
