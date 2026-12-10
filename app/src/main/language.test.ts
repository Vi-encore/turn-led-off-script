import { describe, expect, it } from 'vitest'
import { resolveLanguage } from './language'

describe('resolveLanguage', () => {
  it('auto: Ukrainian first gives Ukrainian', () => {
    expect(resolveLanguage('auto', ['uk', 'en-US'])).toBe('uk')
    expect(resolveLanguage('auto', ['uk-UA'])).toBe('uk')
  })

  it('auto: follows the user order, English before Ukrainian gives English', () => {
    expect(resolveLanguage('auto', ['en-US', 'uk-UA'])).toBe('en')
  })

  it('auto: skips unsupported languages', () => {
    expect(resolveLanguage('auto', ['ru-RU', 'uk-UA'])).toBe('uk')
    expect(resolveLanguage('auto', ['de-DE', 'en-GB'])).toBe('en')
  })

  it('auto: falls back to English when nothing is supported or the list is empty', () => {
    expect(resolveLanguage('auto', ['de-DE'])).toBe('en')
    expect(resolveLanguage('auto', [])).toBe('en')
  })

  it('ignores case and underscores', () => {
    expect(resolveLanguage('auto', ['UK_ua'])).toBe('uk')
  })

  it('a fixed choice wins over the system', () => {
    expect(resolveLanguage('en', ['uk-UA'])).toBe('en')
    expect(resolveLanguage('uk', ['de-DE'])).toBe('uk')
  })
})
