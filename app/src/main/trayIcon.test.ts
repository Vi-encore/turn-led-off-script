import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { sampleState } from './testing/samples'
import { drawIcon, encodePng, iconColor, iconLook, iconPngs, sameLook } from './trayIcon'

const ready = { kind: 'ready' } as const
const WHITE = [255, 255, 255] as const

function pixel(px: Uint8Array, size: number, x: number, y: number) {
  const i = (y * size + x) * 4
  return [...px.slice(i, i + 4)]
}

describe('iconLook', () => {
  it('on with the strip color when connected and on', () => {
    expect(iconLook(ready, sampleState({ power: true, color: [255, 0, 0] }))).toEqual({ kind: 'on', color: [255, 0, 0] })
  })
  it('off when connected and off', () => {
    expect(iconLook(ready, sampleState({ power: false }))).toEqual({ kind: 'off' })
  })
  it('offline without a connection or a ready service', () => {
    expect(iconLook(ready, sampleState({ connection: 'disconnected' }))).toEqual({ kind: 'offline' })
    expect(iconLook({ kind: 'starting' }, sampleState())).toEqual({ kind: 'offline' })
    expect(iconLook(ready, null)).toEqual({ kind: 'offline' })
  })
  it('compares looks by value', () => {
    expect(sameLook({ kind: 'on', color: [1, 2, 3] }, { kind: 'on', color: [1, 2, 3] })).toBe(true)
    expect(sameLook({ kind: 'on', color: [1, 2, 3] }, { kind: 'on', color: [1, 2, 4] })).toBe(false)
    expect(sameLook({ kind: 'off' }, { kind: 'offline' })).toBe(false)
  })
})

describe('iconColor', () => {
  it('shows the hue at full strength', () => {
    expect(iconColor([2, 0, 0])).toEqual([255, 0, 0])
    expect(iconColor([100, 20, 0])).toEqual([255, 51, 0])
  })
  it('keeps black visible', () => {
    expect(iconColor([0, 0, 0])).toEqual([200, 200, 200])
  })
})

describe('drawIcon', () => {
  // At 32 px: (15, 12) is inside the glass, (15, 1) on its top outline,
  // (15, 29) on the base, (0, 0) outside everything.
  it('fills the glass with the color when on, outline and base in ink', () => {
    const px = drawIcon(32, { kind: 'on', color: [255, 0, 0] }, WHITE as never)
    expect(pixel(px, 32, 15, 12)).toEqual([255, 0, 0, 255])
    expect(pixel(px, 32, 15, 1)).toEqual([255, 255, 255, 255])
    expect(pixel(px, 32, 15, 29)).toEqual([255, 255, 255, 255])
    expect(pixel(px, 32, 0, 0)[3]).toBe(0)
  })

  it('draws only the outline when off: empty glass', () => {
    const px = drawIcon(32, { kind: 'off' }, WHITE as never)
    expect(pixel(px, 32, 15, 12)[3]).toBe(0)
    expect(pixel(px, 32, 15, 1)).toEqual([255, 255, 255, 255])
    expect(pixel(px, 32, 15, 29)).toEqual([255, 255, 255, 255])
  })

  it('fades the outline when offline', () => {
    const px = drawIcon(32, { kind: 'offline' }, WHITE as never)
    expect(pixel(px, 32, 15, 1)[3]).toBeLessThan(128)
    expect(pixel(px, 32, 15, 1)[3]).toBeGreaterThan(64)
    expect(pixel(px, 32, 15, 12)[3]).toBe(0)
  })
})

describe('encodePng', () => {
  it('writes a valid RGBA PNG that decodes back to the pixels', () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 1, 2, 3, 4])
    const png = encodePng(2, 2, rgba)
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(png.toString('ascii', 12, 16)).toBe('IHDR')
    expect(png.readUInt32BE(16)).toBe(2)
    expect(png.readUInt32BE(20)).toBe(2)
    const idatLength = png.readUInt32BE(33)
    expect(png.toString('ascii', 37, 41)).toBe('IDAT')
    const rows = inflateSync(png.subarray(41, 41 + idatLength))
    expect([...rows]).toEqual([0, ...rgba.slice(0, 8), 0, ...rgba.slice(8)])
    expect(png.toString('ascii', png.length - 8, png.length - 4)).toBe('IEND')
  })

  it('has the CRC of a known empty IEND chunk', () => {
    const png = encodePng(1, 1, new Uint8Array(4))
    expect(png.readUInt32BE(png.length - 4)).toBe(0xae426082)
  })
})

describe('iconPngs', () => {
  it('makes 16, 24 and 32 px images', () => {
    const sizes = iconPngs({ kind: 'off' }, WHITE as never).map(({ scaleFactor, png }) => [scaleFactor, png.readUInt32BE(16)])
    expect(sizes).toEqual([
      [1, 16],
      [1.5, 24],
      [2, 32],
    ])
  })
})
