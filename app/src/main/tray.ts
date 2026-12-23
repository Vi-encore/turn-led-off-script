import { BrowserWindow, Menu, nativeImage, nativeTheme, screen, Tray, type NativeImage } from 'electron'
import type { ServiceStatus } from '@shared/api'
import type { LedState, Rgb } from '@shared/protocol'
import { popupPosition, popupSize } from './popupPosition'
import { iconLook, iconPngs, sameLook, type IconLook } from './trayIcon'
import { buildTrayMenu, trayTooltip, trayView, type TrayActions } from './trayMenu'
import type { TrayText } from './trayText'
import type { SyncTarget } from '@shared/screenSync'
import type { StripsSettings } from '@shared/strips'

export const POPUP_SIZE = { width: 320, height: 560 }

/** A click that arrives this soon after the panel hid on blur is the click that blurred it. */
const BLUR_CLICK_GUARD_MS = 300

export interface TrayDeps {
  text(): TrayText
  status(): ServiceStatus
  state(): LedState | null
  autostart(): boolean
  /** What follows the screen, or null. */
  syncing(): SyncTarget | null
  /** Names for the tooltip, tabs for the menu. */
  strips(): StripsSettings
  actions: TrayActions
  /** Creates the (hidden) panel window and starts loading it. */
  createPopup(): BrowserWindow
  log(message: string): void
}

/**
 * The tray icon, its menu and its panel. Decisions (look, menu items,
 * position) come from pure functions; this class only applies them.
 */
export class TrayController {
  private readonly tray: Tray
  private look: IconLook | null = null
  private menuKey = ''
  private tooltip = ''
  private popup: BrowserWindow | null = null
  private popupHiddenAt = 0

  constructor(private readonly deps: TrayDeps) {
    this.tray = new Tray(nativeImage.createEmpty())
    this.tray.on('click', () => this.togglePopup())
    // The taskbar switched between light and dark: redraw the ring in the other ink.
    nativeTheme.on('updated', () => {
      this.look = null
      this.refresh()
    })
    this.refresh()
  }

  /** Apply the current state; cheap to call on every event, only changes are applied. */
  refresh(): void {
    const status = this.deps.status()
    const state = this.deps.state()
    const text = this.deps.text()
    const strips = this.deps.strips()

    const look = iconLook(status, state)
    if (!this.look || !sameLook(this.look, look)) {
      this.look = look
      this.tray.setImage(this.icon(look))
    }

    const tooltip = trayTooltip(text, status, state, strips, this.deps.syncing())
    if (tooltip !== this.tooltip) {
      this.tooltip = tooltip
      this.tray.setToolTip(tooltip)
    }

    // Rebuild the menu only when something it shows changed, not on every
    // brightness event while a slider is dragged.
    const view = trayView(status, state, strips, this.deps.autostart(), this.deps.syncing())
    const key = JSON.stringify([view, text.openWindow])
    if (key !== this.menuKey) {
      this.menuKey = key
      this.tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenu(text, view, this.deps.actions)))
    }
  }

  togglePopup(): void {
    if (this.popup && !this.popup.isDestroyed() && this.popup.isVisible()) {
      this.hidePopup()
      return
    }
    if (Date.now() - this.popupHiddenAt < BLUR_CLICK_GUARD_MS) return
    if (!this.popup) {
      const popup = (this.popup = this.deps.createPopup())
      popup.on('blur', () => {
        if (!popup.isVisible()) return
        popup.hide()
        this.popupHiddenAt = Date.now()
      })
      popup.once('ready-to-show', () => this.showPopup())
      // If it is ever destroyed anyway, the next click creates a new one.
      popup.on('closed', () => {
        if (this.popup === popup) this.popup = null
      })
      return
    }
    this.showPopup()
  }

  hidePopup(): void {
    if (this.popup && !this.popup.isDestroyed() && this.popup.isVisible()) this.popup.hide()
  }

  /** The one-time "still running in the tray" notification. */
  showHint(): void {
    const { hint } = this.deps.text()
    this.tray.displayBalloon({ iconType: 'info', title: hint.title, content: hint.body })
  }

  destroy(): void {
    this.popup?.destroy()
    this.tray.destroy()
  }

  private showPopup(): void {
    const popup = this.popup
    if (!popup || popup.isDestroyed()) return
    const trayBounds = this.tray.getBounds()
    const center = { x: trayBounds.x + trayBounds.width / 2, y: trayBounds.y + trayBounds.height / 2 }
    const { workArea } = screen.getDisplayNearestPoint(center)
    const size = popupSize(workArea, POPUP_SIZE)
    popup.setBounds({ ...popupPosition(trayBounds, workArea, size), ...size })
    popup.show()
    popup.focus()
  }

  private icon(look: IconLook): NativeImage {
    // The ring must contrast with the taskbar, whose theme can differ from
    // the apps' theme in Windows settings.
    const ink: Rgb = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? [235, 235, 240] : [40, 40, 48]
    const image = nativeImage.createEmpty()
    for (const { scaleFactor, png } of iconPngs(look, ink)) image.addRepresentation({ scaleFactor, buffer: png })
    return image
  }
}
