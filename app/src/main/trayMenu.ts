import type { MenuItemConstructorOptions } from 'electron'
import type { ServiceStatus } from '@shared/api'
import type { LedState } from '@shared/protocol'
import type { TrayText } from './trayText'

export const APP_NAME = 'LED Strip'

/** Everything the tray menu depends on. */
export interface TrayView {
  serviceReady: boolean
  connected: boolean
  power: boolean | null
  sync: boolean | null
  autostart: boolean
}

export interface TrayActions {
  openWindow(): void
  setPower(on: boolean): void
  setSync(enabled: boolean): void
  setAutostart(enabled: boolean): void
  quit(): void
}

export function trayView(status: ServiceStatus, state: LedState | null, autostart: boolean): TrayView {
  return {
    serviceReady: status.kind === 'ready',
    connected: status.kind === 'ready' && state?.connection === 'connected',
    power: state?.power ?? null,
    sync: state?.night_light.sync ?? null,
    autostart,
  }
}

/**
 * The right-click menu as plain data, so it can be tested without Electron.
 * Electron's Windows tray shows the menu given to setContextMenu by itself,
 * so the caller rebuilds it whenever the view or the language changes.
 */
export function buildTrayMenu(t: TrayText, view: TrayView, actions: TrayActions): MenuItemConstructorOptions[] {
  const on = view.power === true
  return [
    { label: t.openWindow, click: () => actions.openWindow() },
    { type: 'separator' },
    {
      label: on ? t.turnOff : t.turnOn,
      enabled: view.connected,
      click: () => actions.setPower(!on),
    },
    {
      label: t.nightLightSync,
      type: 'checkbox',
      checked: view.sync === true,
      enabled: view.serviceReady && view.sync !== null,
      click: () => actions.setSync(view.sync !== true),
    },
    { type: 'separator' },
    {
      label: t.startWithWindows,
      type: 'checkbox',
      checked: view.autostart,
      click: () => actions.setAutostart(!view.autostart),
    },
    { label: t.quit, click: () => actions.quit() },
  ]
}

/** "LED Strip — strip is on". Windows cuts tooltips at 127 characters. */
export function trayTooltip(t: TrayText, status: ServiceStatus, state: LedState | null): string {
  let what: string
  if (status.kind !== 'ready') what = t.tooltip.serviceDown
  else if (state?.connection === 'no_device') what = t.tooltip.noDevice
  else if (state?.connection !== 'connected') what = t.tooltip.connecting
  else what = state.power ? t.tooltip.on : t.tooltip.off
  return `${APP_NAME} — ${what}`.slice(0, 127)
}
