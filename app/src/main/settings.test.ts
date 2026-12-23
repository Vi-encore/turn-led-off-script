import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, readEnvAddress, SettingsStore } from './settings'

const ADDR = '12:34:56:78:9A:BC'

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'led-settings-'))
  file = join(dir, 'sub', 'settings.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function writeRaw(value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}

const strip = (overrides = {}) => ({
  address: ADDR,
  name: '',
  group: null,
  nightLight: false,
  offWithPc: true,
  connected: true,
  ...overrides,
})

describe('SettingsStore', () => {
  it('uses defaults when there is no file', () => {
    expect(new SettingsStore(file).load()).toEqual(DEFAULT_SETTINGS)
  })

  it('saves and loads back', () => {
    const groups = [{ id: 'g1', name: 'Desk', joined: false, nightLight: true, offWithPc: false }]
    new SettingsStore(file).update({ strips: [strip({ address: ADDR.toLowerCase(), name: 'Table', group: 'g1' })], groups })
    const loaded = new SettingsStore(file).load()
    expect(loaded.strips).toEqual([strip({ name: 'Table', group: 'g1' })])
    expect(loaded.groups).toEqual(groups)
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })

  it('remembers the language choice', () => {
    new SettingsStore(file).update({ language: 'en' })
    expect(new SettingsStore(file).load().language).toBe('en')
  })

  it('remembers the theme and accent', () => {
    new SettingsStore(file).update({ theme: 'dark', accent: '#2FB36D' })
    const loaded = new SettingsStore(file).load()
    expect(loaded.theme).toBe('dark')
    expect(loaded.accent).toBe('#2fb36d')
  })

  it('gives a file from before the appearance settings the defaults, keeping the rest', () => {
    writeRaw({ strips: [strip({ name: 'Table' })], groups: [], language: 'en', trayHintShown: true })
    const loaded = new SettingsStore(file).load()
    expect(loaded.theme).toBe('system')
    expect(loaded.accent).toBe(DEFAULT_SETTINGS.accent)
    expect(loaded.strips).toEqual([strip({ name: 'Table' })])
    expect(loaded.language).toBe('en')
    expect(loaded.trayHintShown).toBe(true)
    expect(loaded.screenSync).toEqual(DEFAULT_SETTINGS.screenSync)
  })

  it('replaces an invalid theme or accent with the default', () => {
    writeRaw({ strips: [], groups: [], theme: 'neon', accent: 'purple' })
    const loaded = new SettingsStore(file).load()
    expect(loaded.theme).toBe(DEFAULT_SETTINGS.theme)
    expect(loaded.accent).toBe(DEFAULT_SETTINGS.accent)
  })

  it('remembers the screen color settings, and replaces invalid ones', () => {
    new SettingsStore(file).update({ screenSync: { mode: 'fast', displayId: '42', warmth: 85 } })
    expect(new SettingsStore(file).load().screenSync).toEqual({ mode: 'fast', displayId: '42', warmth: 85 })
    new SettingsStore(file).update({ screenSync: { mode: 'disco', displayId: 7, warmth: 101 } as never })
    expect(new SettingsStore(file).load().screenSync).toEqual(DEFAULT_SETTINGS.screenSync)
  })

  it('keeps "system" as the accent', () => {
    new SettingsStore(file).update({ accent: 'system' })
    expect(new SettingsStore(file).load().accent).toBe('system')
  })

  it('falls back to defaults for a broken file', () => {
    writeRaw({})
    writeFileSync(file, '{not json')
    const logs: string[] = []
    expect(new SettingsStore(file, (m) => logs.push(m)).load()).toEqual(DEFAULT_SETTINGS)
    expect(logs[0]).toContain('unreadable')
  })

  it('drops broken entries and unknown group references', () => {
    writeRaw({
      strips: [strip(), strip(), { address: 'nope' }, strip({ address: '11:22:33:44:55:66', group: 'ghost', connected: 'x' })],
      groups: [{ id: '' }, { id: 'g1' }, { id: 'g1' }],
      language: 'de',
    })
    const loaded = new SettingsStore(file).load()
    expect(loaded.strips).toEqual([strip(), strip({ address: '11:22:33:44:55:66' })])
    expect(loaded.groups.map((g) => g.id)).toEqual(['g1'])
    expect(loaded.language).toBe('auto')
  })
})

describe('migration from the first format', () => {
  it('turns the remembered strip into the first strip and keeps a copy', () => {
    writeRaw({ address: ADDR.toLowerCase(), nightLightSync: true, language: 'uk', trayHintShown: true })
    const loaded = new SettingsStore(file).load()
    expect(loaded).toEqual({
      ...DEFAULT_SETTINGS,
      strips: [strip({ nightLight: true })],
      language: 'uk',
      trayHintShown: true,
    })
    expect(JSON.parse(readFileSync(join(dirname(file), 'settings.v1.json'), 'utf8')).address).toBe(ADDR.toLowerCase())
    expect(JSON.parse(readFileSync(file, 'utf8'))).not.toHaveProperty('address')
  })

  it('keeps Night Light off when sync was off', () => {
    writeRaw({ address: ADDR, nightLightSync: false })
    expect(new SettingsStore(file).load().strips[0].nightLight).toBe(false)
  })

  it('takes the address from .env when none was remembered (the author’s real file)', () => {
    writeRaw({ address: null, nightLightSync: true, language: 'uk', trayHintShown: true })
    const loaded = new SettingsStore(file, () => {}, () => ADDR).load()
    expect(loaded.strips).toEqual([strip({ nightLight: true })])
  })

  it('ends with no strips without an address anywhere', () => {
    writeRaw({ address: null, nightLightSync: true })
    expect(new SettingsStore(file).load().strips).toEqual([])
  })

  it('does not overwrite an existing backup', () => {
    writeRaw({ address: ADDR })
    writeFileSync(join(dirname(file), 'settings.v1.json'), 'older')
    new SettingsStore(file).load()
    expect(readFileSync(join(dirname(file), 'settings.v1.json'), 'utf8')).toBe('older')
  })

  it('migrates only once', () => {
    writeRaw({ address: ADDR, nightLightSync: true })
    new SettingsStore(file).load()
    let envRead = false
    new SettingsStore(file, () => {}, () => ((envRead = true), null)).load()
    expect(envRead).toBe(false)
  })
})

describe('readEnvAddress', () => {
  it('reads MAC_ADDRESS, quoted or not, and null otherwise', () => {
    const env = join(dir, '.env')
    writeFileSync(env, '# strip\nOTHER=1\nMAC_ADDRESS="12:34:56:78:9a:bc"\n')
    expect(readEnvAddress(env)).toBe(ADDR)
    writeFileSync(env, 'MAC_ADDRESS=nope\n')
    expect(readEnvAddress(env)).toBeNull()
    expect(readEnvAddress(join(dir, 'missing'))).toBeNull()
  })
})
