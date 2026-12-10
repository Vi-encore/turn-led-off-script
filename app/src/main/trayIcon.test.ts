import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { StripState } from '@shared/protocol'
import { sampleState, sampleStrip } from './testing/samples'
import { drawIcon, encodePng, iconColor, iconLook, iconPngs, MIXED_COLOR, sameLook } from './trayIcon'

const ready = { kind: 'ready' } as const
const WHITE = [255, 255, 255] as const

function pixel(px: Uint8Array, size: number, x: number, y: number) {
  const i = (y * size + x) * 4
  return [...px.slice(i, i + 4)]
}

describe('iconLook', () => {
  const two = (a: Partial<StripState>, b: Partial<StripState>) =>
    sampleState({ strips: [sampleStrip(a), sampleStrip({ address: '11:22:33:44:55:66', ...b })] })

  it('on with the strip color when connected and on', () => {
    expect(iconLook(ready, sampleState({ strips: [sampleStrip({ power: true, color: [255, 0, 0] })] }))).toEqual({
      kind: 'on',
      color: [255, 0, 0],
      dot: false,
    })
  })
  it('off when connected and off', () => {
    expect(iconLook(ready, sampleState({ strips: [sampleStrip({ power: false })] }))).toEqual({ kind: 'off', dot: false })
  })
  it('offline without a connection or a ready service', () => {
    expect(iconLook(ready, sampleState({ strips: [sampleStrip({ connection: 'disconnected' })] }))).toEqual({ kind: 'offline' })
    expect(iconLook(ready, sampleState({ strips: [] }))).toEqual({ kind: 'offline' })
    expect(iconLook({ kind: 'starting' }, sampleState())).toEqual({ kind: 'offline' })
    expect(iconLook(ready, null)).toEqual({ kind: 'offline' })
  })
  it('white when lit strips differ in color', () => {
    expect(iconLook(ready, two({ color: [255, 0, 0] }, { color: [255, 255, 0] }))).toEqual({ kind: 'on', color: MIXED_COLOR, dot: false })
  })
  it('the color of the lit strips when they share it, ignoring strips that are off', () => {
    expect(iconLook(ready, two({ color: [255, 0, 0] }, { color: [0, 0, 255], power: false }))).toEqual({
      kind: 'on',
      color: [255, 0, 0],
      dot: false,
    })
  })
  it('a dot when a strip is unreachable, but not for a released one', () => {
    expect(iconLook(ready, two({ color: [255, 0, 0] }, { connection: 'disconnected' }))).toEqual({
      kind: 'on',
      color: [255, 0, 0],
      dot: true,
    })
    expect(iconLook(ready, two({ power: false }, { connection: 'released' }))).toEqual({ kind: 'off', dot: false })
  })
  it('compares looks by value', () => {
    expect(sameLook({ kind: 'on', color: [1, 2, 3], dot: false }, { kind: 'on', color: [1, 2, 3], dot: false })).toBe(true)
    expect(sameLook({ kind: 'on', color: [1, 2, 3], dot: false }, { kind: 'on', color: [1, 2, 4], dot: false })).toBe(false)
    expect(sameLook({ kind: 'off', dot: false }, { kind: 'off', dot: true })).toBe(false)
    expect(sameLook({ kind: 'off', dot: false }, { kind: 'offline' })).toBe(false)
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
    const px = drawIcon(32, { kind: 'on', color: [255, 0, 0], dot: false }, WHITE as never)
    expect(pixel(px, 32, 15, 12)).toEqual([255, 0, 0, 255])
    expect(pixel(px, 32, 15, 1)).toEqual([255, 255, 255, 255])
    expect(pixel(px, 32, 15, 29)).toEqual([255, 255, 255, 255])
    expect(pixel(px, 32, 0, 0)[3]).toBe(0)
  })

  it('draws only the outline when off: empty glass', () => {
    const px = drawIcon(32, { kind: 'off', dot: false }, WHITE as never)
    expect(pixel(px, 32, 15, 12)[3]).toBe(0)
    expect(pixel(px, 32, 15, 1)).toEqual([255, 255, 255, 255])
    expect(pixel(px, 32, 15, 29)).toEqual([255, 255, 255, 255])
  })

  it('draws the amber dot top right only when asked', () => {
    // (25, 6) is inside the dot at 32 px.
    expect(pixel(drawIcon(32, { kind: 'off', dot: true }, WHITE as never), 32, 25, 6)).toEqual([245, 166, 35, 255])
    expect(pixel(drawIcon(32, { kind: 'off', dot: false }, WHITE as never), 32, 25, 6)).not.toEqual([245, 166, 35, 255])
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
    const sizes = iconPngs({ kind: 'off', dot: false }, WHITE as never).map(({ scaleFactor, png }) => [scaleFactor, png.readUInt32BE(16)])
    expect(sizes).toEqual([
      [1, 16],
      [1.5, 24],
      [2, 32],
    ])
  })
})
