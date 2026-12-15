import { describe, expect, it } from 'vitest'
import { isAppUrl } from './appUrl'

const built = 'file:///C:/Users/me/AppData/Local/Programs/LED%20Strip/resources/app.asar/out/renderer/index.html'
const dev = 'http://localhost:5173/'

describe('isAppUrl', () => {
  it('accepts the built page with its query and hash', () => {
    expect(isAppUrl(`${built}?view=popup&accent=%236c5ce7#x`, built)).toBe(true)
  })

  it('ignores the case and the encoding of the Windows path', () => {
    const other = 'file:///c:/users/me/appdata/local/programs/LED Strip/resources/app.asar/out/renderer/INDEX.html'
    expect(isAppUrl(other, built)).toBe(true)
  })

  it('refuses another file', () => {
    expect(isAppUrl('file:///C:/Users/me/Downloads/page.html', built)).toBe(false)
    expect(isAppUrl(built.replace('index.html', 'other.html'), built)).toBe(false)
  })

  it('accepts any page of the dev server, and only that origin', () => {
    expect(isAppUrl('http://localhost:5173/?view=main', dev)).toBe(true)
    expect(isAppUrl('http://localhost:5174/', dev)).toBe(false)
    expect(isAppUrl('https://example.com/', dev)).toBe(false)
  })

  it('refuses other schemes and broken URLs', () => {
    expect(isAppUrl('https://example.com/', built)).toBe(false)
    expect(isAppUrl('about:blank', built)).toBe(false)
    expect(isAppUrl('about:blank', dev)).toBe(false)
    expect(isAppUrl('not a url', built)).toBe(false)
  })
})
