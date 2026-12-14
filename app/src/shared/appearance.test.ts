import { describe, expect, it } from 'vitest'
import {
  DARK_INK,
  DEFAULT_ACCENT,
  LIGHT_INK,
  onAccentColor,
  parseAccentSetting,
  parseWindowsAccent,
  resolveAccent,
} from './appearance'

describe('parseWindowsAccent', () => {
  it('drops the alpha and adds #', () => {
    expect(parseWindowsAccent('0078D4FF')).toBe('#0078d4')
  })

  it('accepts a value without alpha', () => {
    expect(parseWindowsAccent('0078d4')).toBe('#0078d4')
  })

  it.each(['', 'zzzzzzff', '0078d', 42, null, undefined])('gives null for %j', (value) => {
    expect(parseWindowsAccent(value)).toBeNull()
  })
})

describe('resolveAccent', () => {
  it('uses a picked color as it is', () => {
    expect(resolveAccent('#2fb36d', '#0078d4')).toBe('#2fb36d')
  })

  it('follows Windows with "system"', () => {
    expect(resolveAccent('system', '#0078d4')).toBe('#0078d4')
  })

  it('falls back to the default violet when Windows gives none', () => {
    expect(resolveAccent('system', null)).toBe(DEFAULT_ACCENT)
  })
})

describe('parseAccentSetting', () => {
  it('lower-cases a hex color', () => {
    expect(parseAccentSetting('#AABBCC')).toBe('#aabbcc')
  })

  it('keeps "system"', () => {
    expect(parseAccentSetting('system')).toBe('system')
  })

  it.each(['red', '#abc', '#aabbccdd', 7, null])('rejects %j', (value) => {
    expect(parseAccentSetting(value)).toBeNull()
  })
})

describe('onAccentColor', () => {
  it('puts dark ink on a pale yellow', () => {
    expect(onAccentColor('#fff3a0')).toBe(DARK_INK)
  })

  it('puts light ink on a dark blue', () => {
    expect(onAccentColor('#1a3a8a')).toBe(LIGHT_INK)
  })

  it('keeps white on the default violet, as before', () => {
    expect(onAccentColor(DEFAULT_ACCENT)).toBe(LIGHT_INK)
  })
})
