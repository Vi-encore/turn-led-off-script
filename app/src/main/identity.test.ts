import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hasUserDataDir, pinnedUserData } from './identity'

describe('pinnedUserData', () => {
  it('pins %APPDATA%\\led-strip-app for the development and the installed app', () => {
    expect(pinnedUserData('C:\\Users\\U\\AppData\\Roaming', ['LED Strip.exe', '--hidden'])).toBe(
      join('C:\\Users\\U\\AppData\\Roaming', 'led-strip-app'),
    )
  })

  it('keeps an explicit --user-data-dir, in both spellings', () => {
    expect(pinnedUserData('C:\\R', ['electron.exe', 'app', '--user-data-dir=D:\\scratch\\ud'])).toBeNull()
    expect(hasUserDataDir(['electron.exe', '--user-data-dir', 'D:\\ud'])).toBe(true)
    expect(hasUserDataDir(['electron.exe', '--user-data-directory'])).toBe(false)
  })
})
