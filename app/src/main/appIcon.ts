import { drawIcon, encodePng } from './trayIcon'
import type { Rgb } from '@shared/protocol'

/**
 * The app's own icon (exe, installer, Start menu, taskbar, window): the tray
 * bulb, lit in a warm color with a dark outline, so it reads on light and
 * dark backgrounds alike. `npm run icon` writes it to resources/icon.ico,
 * which is committed: building does not depend on running the script.
 */
export const APP_ICON_FILL: Rgb = [255, 176, 64]
export const APP_ICON_INK: Rgb = [48, 40, 32]

/** Windows picks one of these for each place and display scaling; 256 is the largest it uses. */
export const APP_ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256] as const

export function appIconPng(size: number): Buffer {
  return encodePng(size, size, drawIcon(size, { kind: 'on', color: APP_ICON_FILL, dot: false }, APP_ICON_INK))
}

/**
 * An .ico file holding PNG images, one per size: a 6-byte header, a 16-byte
 * directory entry per image, then the images. A width or height of 256 is
 * written as 0, as the format says.
 */
export function encodeIco(images: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // 1 = icon
  header.writeUInt16LE(images.length, 4)
  let offset = 6 + 16 * images.length
  const entries = images.map(({ size, png }) => {
    const e = Buffer.alloc(16)
    e[0] = size >= 256 ? 0 : size // width
    e[1] = size >= 256 ? 0 : size // height
    e[2] = 0 // no palette
    e[3] = 0 // reserved
    e.writeUInt16LE(1, 4) // color planes
    e.writeUInt16LE(32, 6) // bits per pixel
    e.writeUInt32LE(png.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += png.length
    return e
  })
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)])
}

export function appIcon(): Buffer {
  return encodeIco(APP_ICON_SIZES.map((size) => ({ size, png: appIconPng(size) })))
}
