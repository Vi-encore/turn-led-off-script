import { describe, expect, it } from 'vitest'
import { popupPosition, popupSize } from './popupPosition'

const size = { width: 300, height: 400 }
// 1920x1080 screen, 48 px taskbar
const bottomWork = { x: 0, y: 0, width: 1920, height: 1032 }

describe('popupPosition', () => {
  it('taskbar at the bottom: above the icon, centered on it', () => {
    expect(popupPosition({ x: 1700, y: 1040, width: 24, height: 32 }, bottomWork, size)).toEqual({ x: 1562, y: 624 })
  })

  it('keeps the panel inside the right edge', () => {
    expect(popupPosition({ x: 1890, y: 1040, width: 24, height: 32 }, bottomWork, size).x).toBe(1920 - 300 - 8)
  })

  it('taskbar at the top: below it', () => {
    const work = { x: 0, y: 48, width: 1920, height: 1032 }
    expect(popupPosition({ x: 1700, y: 8, width: 24, height: 32 }, work, size)).toEqual({ x: 1562, y: 56 })
  })

  it('taskbar on the left: against the left edge of the work area, at the bottom', () => {
    const work = { x: 62, y: 0, width: 1858, height: 1080 }
    expect(popupPosition({ x: 20, y: 1000, width: 24, height: 24 }, work, size)).toEqual({ x: 70, y: 672 })
  })

  it('a second monitor with negative coordinates', () => {
    const work = { x: -1920, y: 0, width: 1920, height: 1032 }
    expect(popupPosition({ x: -200, y: 1040, width: 24, height: 32 }, work, size)).toEqual({ x: -338, y: 624 })
  })

  it('makes the panel lower on a small screen, fully inside the work area', () => {
    // 1920x1080 at 200% scaling
    const work = { x: 0, y: 0, width: 960, height: 492 }
    const fitted = popupSize(work, { width: 300, height: 560 })
    expect(fitted).toEqual({ width: 300, height: 476 })
    expect(popupPosition({ x: 800, y: 500, width: 24, height: 32 }, work, fitted).y).toBe(8)
    expect(popupSize(bottomWork, size)).toEqual(size)
  })

  it('empty tray bounds: bottom-right corner', () => {
    expect(popupPosition({ x: 0, y: 0, width: 0, height: 0 }, bottomWork, size)).toEqual({ x: 1612, y: 624 })
  })
})
