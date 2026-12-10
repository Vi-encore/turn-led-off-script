import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, SettingsStore } from './settings'

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'led-settings-'))
  file = join(dir, 'sub', 'settings.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('SettingsStore', () => {
  it('uses defaults when there is no file', () => {
    expect(new SettingsStore(file).load()).toEqual(DEFAULT_SETTINGS)
  })

  it('saves and loads back', () => {
    new SettingsStore(file).update({ address: '12:34:56:78:9a:bc', nightLightSync: false })
    expect(new SettingsStore(file).load()).toEqual({ address: '12:34:56:78:9A:BC', nightLightSync: false, language: 'auto', trayHintShown: false })
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })

  it('remembers the language choice', () => {
    new SettingsStore(file).update({ language: 'en' })
    expect(new SettingsStore(file).load().language).toBe('en')
  })

  it('falls back to defaults for a broken file', () => {
    new SettingsStore(file).update({})
    writeFileSync(file, '{not json')
    const logs: string[] = []
    expect(new SettingsStore(file, (m) => logs.push(m)).load()).toEqual(DEFAULT_SETTINGS)
    expect(logs[0]).toContain('unreadable')
  })

  it('drops invalid fields individually', () => {
    new SettingsStore(file).update({})
    writeFileSync(file, JSON.stringify({ address: 'not-a-mac', nightLightSync: false, language: 'de' }))
    expect(new SettingsStore(file).load()).toEqual({ address: null, nightLightSync: false, language: 'auto', trayHintShown: false })
  })

  it('writes readable JSON', () => {
    new SettingsStore(file).update({ nightLightSync: false })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ address: null, nightLightSync: false, language: 'auto', trayHintShown: false })
  })
})
