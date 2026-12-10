import { deflateSync } from 'node:zlib'
import type { ServiceStatus } from '@shared/api'
import type { LedState, Rgb } from '@shared/protocol'

/**
 * What the tray icon shows. Only these few looks exist, so the icon is
 * redrawn when the look changes, not on every state event.
 * `dot`: some strip the user did not release is unreachable.
 */
export type IconLook = { kind: 'on'; color: Rgb; dot: boolean } | { kind: 'off'; dot: boolean } | { kind: 'offline' }

/** Lit strips that differ in color share one white bulb. */
export const MIXED_COLOR: Rgb = [255, 255, 255]

export function iconLook(status: ServiceStatus, state: LedState | null): IconLook {
  if (status.kind !== 'ready' || !state) return { kind: 'offline' }
  const connected = state.strips.filter((s) => s.connection === 'connected')
  if (connected.length === 0) return { kind: 'offline' }
  const dot = state.strips.some((s) => s.connection !== 'connected' && s.connection !== 'released')
  const colors = connected.filter((s) => s.power === true && s.color).map((s) => s.color as Rgb)
  if (colors.length === 0) return { kind: 'off', dot }
  const same = colors.every((c) => sameColor(c, colors[0]))
  return { kind: 'on', color: same ? colors[0] : MIXED_COLOR, dot }
}

function sameColor(a: Rgb, b: Rgb): boolean {
  return a.every((c, i) => c === b[i])
}

export function sameLook(a: IconLook, b: IconLook): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'offline' || b.kind === 'offline') return true
  if (a.dot !== b.dot) return false
  return a.kind !== 'on' || (b.kind === 'on' && sameColor(a.color, b.color))
}

/**
 * The strip color at full strength: brightness is shown by the strip, the
 * icon only needs the hue. A dim (2, 0, 0) still becomes a visible red.
 * Black means "nothing to show", so it stays a light grey.
 */
export function iconColor([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b)
  if (max === 0) return [200, 200, 200]
  const k = 255 / max
  return [Math.round(r * k), Math.round(g * k), Math.round(b * k)]
}

/*
 * The icon is a light bulb, described as signed distance functions in a
 * 0..1 square: negative inside a shape, positive outside, the value is the
 * distance to its edge. Unions are `min`, an outline is "inside, but closer
 * to the edge than the stroke width". Each pixel is sampled 4x4 times and
 * the share of samples that hit the shape becomes its opacity, which gives
 * smooth edges at 16 px without a graphics library.
 */

/** Union of two shapes with a rounded joint of size `k` ("smooth minimum"). */
function smoothUnion(a: number, b: number, k: number): number {
  const h = Math.min(Math.max(0.5 + (0.5 * (b - a)) / k, 0), 1)
  return b + (a - b) * h - k * h * (1 - h)
}

/** The glass: a round top flowing into a neck that narrows towards the base. */
function glass(x: number, y: number): number {
  // As big as the square allows: the colored glass is what the user looks at.
  const top = Math.hypot(x - 0.5, y - 0.385) - 0.365
  const t = Math.min(Math.max((y - 0.56) / 0.24, 0), 1) // 0 at the top of the neck, 1 at its bottom
  const halfWidth = 0.21 - 0.065 * t
  const neck = Math.max(Math.abs(x - 0.5) - halfWidth, 0.56 - y, y - 0.8)
  return smoothUnion(top, neck, 0.1)
}

/** The "some strip is unreachable" dot, top right, over the glass edge. */
const DOT = { x: 0.8, y: 0.2, r: 0.17 }
const DOT_COLOR: Rgb = [245, 166, 35]

/** The screw base under the glass. */
function base(x: number, y: number): number {
  return Math.max(Math.abs(x - 0.5) - 0.12, Math.abs(y - 0.915) - 0.06)
}

const SAMPLES = 4

/**
 * Draws the icon as RGBA pixels. `ink` is the outline color, chosen by the
 * caller to contrast with the taskbar. When a strip is on, the glass is
 * filled with its color inside the outline; off: outline only; offline:
 * a faded outline. An amber dot marks an unreachable strip.
 */
export function drawIcon(size: number, look: IconLook, ink: Rgb): Uint8Array {
  const px = new Uint8Array(size * size * 4)
  const fill = look.kind === 'on' ? iconColor(look.color) : null
  const opacity = look.kind === 'offline' ? 0.45 : 1
  const dot = look.kind !== 'offline' && look.dot
  // About 1.25 px at 16 px: thin enough to leave room for the color,
  // thick enough not to vanish in the tray.
  const stroke = Math.max(1.25 / size, 0.07)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inkHits = 0
      let fillHits = 0
      let dotHits = 0
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const nx = (x + (sx + 0.5) / SAMPLES) / size
          const ny = (y + (sy + 0.5) / SAMPLES) / size
          const g = glass(nx, ny)
          if (dot && Math.hypot(nx - DOT.x, ny - DOT.y) <= DOT.r) dotHits++
          else if (base(nx, ny) <= 0 || (g <= 0 && g > -stroke)) inkHits++
          else if (g <= -stroke && fill) fillHits++
        }
      }
      const total = SAMPLES * SAMPLES
      const covered = inkHits + fillHits + dotHits
      if (covered === 0) continue
      // Mix ink, fill and dot by how many samples hit each.
      const rgb = ink.map((c, i) =>
        Math.round((c * inkHits + (fill ? fill[i] : 0) * fillHits + DOT_COLOR[i] * dotHits) / covered),
      ) as Rgb
      const i = (y * size + x) * 4
      px[i] = rgb[0]
      px[i + 1] = rgb[1]
      px[i + 2] = rgb[2]
      px[i + 3] = Math.round((covered / total) * opacity * 255)
    }
  }
  return px
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  typeAndData.copy(out, 4)
  out.writeUInt32BE(crc32(typeAndData), 8 + data.length)
  return out
}

/**
 * The smallest PNG writer that works: 8-bit RGBA, no filtering, one IDAT.
 * Enough for a 32 px icon, and it saves adding an image library.
 */
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bits per channel
  header[9] = 6 // RGBA
  // compression, filter and interlace methods: all 0
  const rows = Buffer.alloc(height * (width * 4 + 1))
  for (let y = 0; y < height; y++) {
    rows[y * (width * 4 + 1)] = 0 // filter "none" for this row
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(rows, y * (width * 4 + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', new Uint8Array(0)),
  ])
}

/** 16 px at 100 % display scaling, 24 px at 150 %, 32 px at 200 %. */
export const ICON_SCALES = [
  { scaleFactor: 1, size: 16 },
  { scaleFactor: 1.5, size: 24 },
  { scaleFactor: 2, size: 32 },
] as const

export function iconPngs(look: IconLook, ink: Rgb): { scaleFactor: number; png: Buffer }[] {
  return ICON_SCALES.map(({ scaleFactor, size }) => ({
    scaleFactor,
    png: encodePng(size, size, drawIcon(size, look, ink)),
  }))
}
