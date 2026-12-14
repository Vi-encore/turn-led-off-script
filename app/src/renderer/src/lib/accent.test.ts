// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { DARK_INK, LIGHT_INK } from '@shared/appearance'
import { appearanceInfo, installFakeLed } from '../testing/fakeLed'
import { ACCENT_PRESETS, applyAccent, followAppearance } from './accent'

const root = document.documentElement
const prop = (name: string) => root.style.getPropertyValue(name)

afterEach(() => root.removeAttribute('style'))

describe('applyAccent', () => {
  it('sets the accent and a readable ink on it', () => {
    applyAccent('#fff3a0')
    expect(prop('--accent')).toBe('#fff3a0')
    expect(prop('--on-accent')).toBe(DARK_INK)
    applyAccent('#1a3a8a')
    expect(prop('--on-accent')).toBe(LIGHT_INK)
  })

  it('ignores a value that is not a color', () => {
    applyAccent('red;}')
    expect(prop('--accent')).toBe('')
  })
})

describe('ACCENT_PRESETS', () => {
  it.each(ACCENT_PRESETS.map((p) => [p.id, p.hex]))('%s keeps white text on it', (_id, hex) => {
    applyAccent(hex)
    expect(prop('--on-accent')).toBe(LIGHT_INK)
  })
})

describe('followAppearance', () => {
  it('paints the accent from the page query before asking', () => {
    installFakeLed()
    followAppearance('?view=main&accent=%232f9e55')
    expect(prop('--accent')).toBe('#2f9e55')
  })

  it('then follows broadcasts', () => {
    const fake = installFakeLed()
    followAppearance('?view=popup')
    fake.emitAppearance(appearanceInfo({ accent: 'system' }))
    expect(prop('--accent')).toBe('#0078d4')
  })
})
