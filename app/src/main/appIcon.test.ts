import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { APP_ICON_SIZES, appIcon, encodeIco } from './appIcon'

/** The directory of an .ico file: size, byte length and offset of each image. */
function readIco(ico: Buffer) {
  expect(ico.readUInt16LE(0)).toBe(0)
  expect(ico.readUInt16LE(2)).toBe(1)
  const count = ico.readUInt16LE(4)
  return Array.from({ length: count }, (_, n) => {
    const e = 6 + 16 * n
    return { size: ico[e] || 256, length: ico.readUInt32LE(e + 8), offset: ico.readUInt32LE(e + 12) }
  })
}

/** Width and height from a PNG's IHDR, after checking the signature, and that its pixel data inflates. */
function pngSize(png: Buffer): number[] {
  expect(png.subarray(1, 4).toString('ascii')).toBe('PNG')
  const idat = png.indexOf('IDAT')
  inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)))
  return [png.readUInt32BE(16), png.readUInt32BE(20)]
}

describe('app icon', () => {
  it('lists every size, each a PNG of that size, laid out one after another', () => {
    const ico = appIcon()
    const dir = readIco(ico)
    expect(dir.map((d) => d.size)).toEqual([...APP_ICON_SIZES])
    let expected = 6 + 16 * dir.length
    for (const d of dir) {
      expect(d.offset).toBe(expected)
      expect(pngSize(ico.subarray(d.offset, d.offset + d.length))).toEqual([d.size, d.size])
      expected += d.length
    }
    expect(ico.length).toBe(expected)
  })

  it('writes 256 as 0 in the directory', () => {
    const png = Buffer.from('x')
    expect(encodeIco([{ size: 256, png }])[6]).toBe(0)
  })

  it('the committed resources/icon.ico is up to date (npm run icon)', () => {
    const committed = readFileSync(resolve(import.meta.dirname, '../../resources/icon.ico'))
    expect(committed.equals(appIcon())).toBe(true)
  })
})
