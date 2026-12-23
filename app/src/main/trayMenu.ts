import type { MenuItemConstructorOptions } from 'electron'
import type { ServiceStatus } from '@shared/api'
import type { LedState } from '@shared/protocol'
import type { SyncTarget } from '@shared/screenSync'
import { computeTabs, stripName, tabFlags, type StripsSettings } from '@shared/strips'
import type { TrayText } from './trayText'

export const APP_NAME = 'LED Strip'

/** Everything the tray menu depends on. */
export interface TrayView {
  serviceReady: boolean
  /** At least one strip is connected, so "all on/off" can do something. */
  anyConnected: boolean
  /** At least one connected strip is on: the power item offers "off". */
  anyOn: boolean
  /** More than one strip: the power item says "all strips". */
  several: boolean
  /** Night Light of the only tab; null when there are several tabs (set them in the window). */
  nightLight: boolean | null
  /** Whether the only tab follows the screen; null when there are several tabs. */
  screenColor: boolean | null
  autostart: boolean
}

export interface TrayActions {
  openWindow(): void
  /** All strips. */
  setPower(on: boolean): void
  /** Night Light of the only tab. */
  setNightLight(enabled: boolean): void
  /** Screen color of the only tab. */
  setScreenColor(on: boolean): void
  setAutostart(enabled: boolean): void
  quit(): void
}

export function trayView(
  status: ServiceStatus,
  state: LedState | null,
  strips: StripsSettings,
  autostart: boolean,
  syncing: SyncTarget | null = null,
): TrayView {
  const ready = status.kind === 'ready'
  const connected = ready ? (state?.strips ?? []).filter((s) => s.connection === 'connected') : []
  const tabs = computeTabs(strips)
  return {
    serviceReady: ready,
    anyConnected: connected.length > 0,
    anyOn: connected.some((s) => s.power === true),
    several: strips.strips.length > 1,
    nightLight: tabs.length === 1 ? (tabFlags(strips, tabs[0])?.nightLight ?? null) : null,
    screenColor: tabs.length === 1 ? syncing !== null : null,
    autostart,
  }
}

/**
 * The right-click menu as plain data, so it can be tested without Electron.
 * Electron's Windows tray shows the menu given to setContextMenu by itself,
 * so the caller rebuilds it whenever the view or the language changes.
 */
export function buildTrayMenu(t: TrayText, view: TrayView, actions: TrayActions): MenuItemConstructorOptions[] {
  const powerLabel = view.several ? (view.anyOn ? t.turnOffAll : t.turnOnAll) : view.anyOn ? t.turnOff : t.turnOn
  const nightLight: MenuItemConstructorOptions[] =
    view.nightLight === null
      ? []
      : [
          {
            label: t.nightLightSync,
            type: 'checkbox',
            checked: view.nightLight,
            enabled: view.serviceReady,
            click: () => actions.setNightLight(!view.nightLight),
          },
        ]
  const screenColor: MenuItemConstructorOptions[] =
    view.screenColor === null
      ? []
      : [
          {
            label: t.screenColor,
            type: 'checkbox',
            checked: view.screenColor,
            enabled: view.anyConnected || view.screenColor,
            click: () => actions.setScreenColor(!view.screenColor),
          },
        ]
  return [
    { label: t.openWindow, click: () => actions.openWindow() },
    { type: 'separator' },
    { label: powerLabel, enabled: view.anyConnected, click: () => actions.setPower(!view.anyOn) },
    ...screenColor,
    ...nightLight,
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
export function trayTooltip(
  t: TrayText,
  status: ServiceStatus,
  state: LedState | null,
  strips: StripsSettings,
  syncing: SyncTarget | null = null,
): string {
  const all = state?.strips ?? []
  let what: string
  if (status.kind !== 'ready') what = t.tooltip.serviceDown
  else if (all.length === 0) what = t.tooltip.noDevice
  else if (all.length === 1) {
    const only = all[0]
    if (only.connection === 'released') what = t.tooltip.released
    else if (only.connection !== 'connected') what = t.tooltip.connecting
    else what = only.power ? t.tooltip.on : t.tooltip.off
  } else {
    const connected = all.filter((s) => s.connection === 'connected')
    const on = connected.filter((s) => s.power === true).length
    what = connected.length === 0 ? t.tooltip.connecting : on > 0 ? t.tooltip.someOn(on, all.length) : t.tooltip.allOff
    const unreachable = all.filter((s) => s.connection !== 'connected' && s.connection !== 'released')
    if (connected.length > 0 && unreachable.length > 0) {
      const names = unreachable.map((s) => stripName(strips, s.address, t.stripN)).join(', ')
      what += `; ${t.tooltip.unreachable}: ${names}`
    }
  }
  if (syncing) what += `, ${t.tooltip.screenColor}`
  return `${APP_NAME} — ${what}`.slice(0, 127)
}
