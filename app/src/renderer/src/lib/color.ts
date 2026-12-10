import type { Rgb } from '@shared/protocol'

export interface RgbObject {
  r: number
  g: number
  b: number
}

export const DEFAULT_COLOR: RgbObject = { r: 255, g: 255, b: 255 }

export const toObject = (c: Rgb | null): RgbObject => (c ? { r: c[0], g: c[1], b: c[2] } : DEFAULT_COLOR)

export const sameColor = (a: RgbObject, b: RgbObject) => a.r === b.r && a.g === b.g && a.b === b.b

export const toHex = ({ r, g, b }: RgbObject) =>
  '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
