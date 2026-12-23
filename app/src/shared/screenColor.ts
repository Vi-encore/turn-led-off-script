/**
 * From the pixels of a frame to the color of the strip. Pure math, without
 * Electron or the DOM, so it is tested with plain arrays and would survive a
 * change of the way the screen is captured.
 */
import type { Rgb } from './protocol'

/** A part of the frame, in pixels. */
export interface Region {
  x: number
  y: number
  width: number
  height: number
}

/** The strip's lowest level: a black scene dims it but does not turn it off. */
export const MIN_LEVEL = 0.08
/** Weight of a pixel without any color, so that a grey picture has a color too. */
const GREY_WEIGHT = 0.02
/** More color than this adds no more weight: a small vivid icon of a game must not win over the whole scene. */
const MAX_VIVID = 0.5
/** Added to every channel (as light, 0-1): keeps noise in a nearly black picture from becoming a vivid color. */
const NEUTRAL = 0.002
/** How much purer a vivid color gets; colors paler than FAINT stay as they are. */
const PURER = 0.7
const FAINT = 0.25
const FULL = 0.65

/**
 * What the strip needs to look white. Its green and blue diodes are stronger
 * than its red ones, so equal numbers give a bluish light. How much stronger
 * differs from strip to strip, so the user sets it: 0 (equal numbers) to 100.
 */
export function stripWhite(warmth: number): Rgb {
  return [1, 0.5 ** (warmth / 100), 0.2 ** (warmth / 100)]
}

/**
 * How much light a monitor gives for a channel value (the sRGB curve). The
 * strip's light simply grows with the number, so without this a yellowish
 * wall, 200/180/140, would come out nearly white.
 */
const LIGHT = Array.from({ length: 256 }, (_, v) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
/** Even a still picture is sent this often: the strip never confirms a color, one may be lost. */
export const REPEAT_MS = 1000

/**
 * One color for a region of an RGBA frame.
 *
 * A plain average of a film frame is nearly always grey-brown. So the hue
 * comes from an average in which a pixel counts by how colorful it is (the
 * difference between its strongest and weakest channel), and the brightness
 * from the plain average of the strongest channels. The hue is worked out in
 * light, not in channel values, made purer the more vivid it is, and
 * corrected for the strip's own white.
 */
export function regionColor(pixels: ArrayLike<number>, frameWidth: number, region: Region, white: Rgb): Rgb {
  let r = 0
  let g = 0
  let b = 0
  let weights = 0
  let level = 0
  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x; x < region.x + region.width; x++) {
      const i = (y * frameWidth + x) * 4
      const pr = pixels[i]
      const pg = pixels[i + 1]
      const pb = pixels[i + 2]
      const max = Math.max(pr, pg, pb)
      const weight = GREY_WEIGHT + Math.min(MAX_VIVID, (max - Math.min(pr, pg, pb)) / 255)
      r += LIGHT[pr] * weight
      g += LIGHT[pg] * weight
      b += LIGHT[pb] * weight
      weights += weight
      level += max / 255
    }
  }
  const hue = purer([r, g, b].map((sum) => sum / weights + NEUTRAL)).map((c, i) => c * white[i])
  const brightness = Math.max(MIN_LEVEL, level / (region.width * region.height))
  const scale = (255 * brightness) / Math.max(...hue)
  return [hue[0] * scale, hue[1] * scale, hue[2] * scale]
}

/**
 * Move a vivid color away from white. Light spread on a wall looks paler
 * than the same color on the screen. Nearly neutral colors are left alone:
 * a slightly cool white must not turn blue.
 */
function purer(light: number[]): number[] {
  const max = Math.max(...light)
  const vivid = Math.min(1, Math.max(0, (1 - Math.min(...light) / max - FAINT) / (FULL - FAINT)))
  return light.map((c) => (c / max) ** (1 + PURER * vivid))
}

/**
 * One step from the shown color towards the wanted one. It depends on the
 * time passed, not on the number of steps, so uneven frames look the same.
 */
export function smooth(shown: Rgb, wanted: Rgb, elapsedMs: number, smoothingMs: number): Rgb {
  const part = 1 - Math.exp(-elapsedMs / smoothingMs)
  return [0, 1, 2].map((i) => shown[i] + (wanted[i] - shown[i]) * part) as Rgb
}

/** Decides which colors are sent: smooths, skips repeats, repeats a still color once a second. */
export class ColorFeed {
  private wanted: Rgb | null = null
  private shown: Rgb | null = null
  private stepAt = 0
  private sent = ''
  private sentAt = 0

  constructor(public smoothingMs: number) {}

  /** The color of a new frame. */
  want(color: Rgb): void {
    this.wanted = color
  }

  /** Called about 30 times a second: the color to send now, or null. */
  next(now: number): Rgb | null {
    if (!this.wanted) return null
    this.shown = this.shown ? smooth(this.shown, this.wanted, now - this.stepAt, this.smoothingMs) : this.wanted
    this.stepAt = now
    const color = this.shown.map(Math.round) as Rgb
    const key = color.join()
    if (key === this.sent && now - this.sentAt < REPEAT_MS) return null
    this.sent = key
    this.sentAt = now
    return color
  }
}
