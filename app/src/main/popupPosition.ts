export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The panel's size, lower on a small or strongly scaled screen; the page scrolls then. */
export function popupSize(workArea: Rect, size: { width: number; height: number }, margin = 8): { width: number; height: number } {
  return { width: size.width, height: Math.min(size.height, workArea.height - 2 * margin) }
}

/**
 * Where to put the tray panel: centered on the tray icon horizontally, at
 * the edge of the work area (the screen minus the taskbar) next to the icon,
 * and always fully inside the work area.
 *
 * Taskbar at the bottom (usual): the icon is in the lower half, so the panel
 * sits on the bottom of the work area, right above the taskbar. Taskbar at
 * the top: on the top. Taskbar left or right: the horizontal clamp pushes
 * the panel against that side. If Windows reports empty tray bounds (it
 * sometimes does), fall back to the bottom-right corner.
 */
export function popupPosition(
  tray: Rect,
  workArea: Rect,
  size: { width: number; height: number },
  margin = 8,
): { x: number; y: number } {
  const minX = workArea.x + margin
  const maxX = workArea.x + workArea.width - size.width - margin
  const minY = workArea.y + margin
  const maxY = workArea.y + workArea.height - size.height - margin

  if (tray.width === 0 && tray.height === 0) return { x: Math.round(maxX), y: Math.round(maxY) }

  const x = Math.min(Math.max(tray.x + tray.width / 2 - size.width / 2, minX), maxX)
  const trayCenterY = tray.y + tray.height / 2
  const y = trayCenterY >= workArea.y + workArea.height / 2 ? maxY : minY
  return { x: Math.round(x), y: Math.round(y) }
}
