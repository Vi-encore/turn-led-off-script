import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Supervisor } from './supervisor'
import { resolvePython, serviceArgs, spawnService } from './serviceProcess'

describe('serviceArgs', () => {
  it('passes nothing extra by default, so .env still works', () => {
    expect(serviceArgs({ address: null, nightLightSync: true, language: 'auto', trayHintShown: false })).toEqual(['-m', 'service'])
  })

  it('passes the address and the sync flag', () => {
    expect(serviceArgs({ address: '12:34:56:78:9A:BC', nightLightSync: false, language: 'auto', trayHintShown: false })).toEqual([
      '-m',
      'service',
      '--address',
      '12:34:56:78:9A:BC',
      '--no-night-light-sync',
    ])
  })
})

describe('resolvePython', () => {
  it('defaults to the repo .venv and honors LED_SERVICE_PYTHON', () => {
    expect(resolvePython('C:\\repo', {})).toBe(join('C:\\repo', '.venv', 'Scripts', 'python.exe'))
    expect(resolvePython('C:\\repo', { LED_SERVICE_PYTHON: 'D:\\py.exe' })).toBe('D:\\py.exe')
  })

  it('throws a readable error when python is missing', () => {
    expect(() =>
      spawnService({ repoRoot: '.', python: 'Z:\\nope\\python.exe', settings: { address: null, nightLightSync: true, language: 'auto', trayHintShown: false } }),
    ).toThrow(/Python not found at/)
  })
})

// Integration: the real Python service, with a fake strip address so no
// Bluetooth device is touched. Skipped when the repo has no .venv.
const repoRoot = resolve(import.meta.dirname, '../../..')
const python = resolvePython(repoRoot)

describe.skipIf(!existsSync(python))('real service', () => {
  it('starts, answers get_state and shuts down cleanly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'led-int-'))
    let exitedProcess: { exitCode: number | null } | null = null
    const supervisor = new Supervisor({
      spawn: () => {
        const child = spawnService({
          repoRoot,
          python,
          settings: { address: '00:11:22:33:44:55', nightLightSync: false, language: 'auto', trayHintShown: false },
          extraArgs: ['--no-power-events', '--data-dir', dir, '--log-dir', dir],
        })
        exitedProcess = child as unknown as { exitCode: number | null }
        return child
      },
      onStatus: () => {},
      onState: () => {},
      log: () => {},
    })
    try {
      supervisor.start()
      const deadline = Date.now() + 20_000
      while (supervisor.status.kind !== 'ready' && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
      expect(supervisor.status.kind).toBe('ready')

      const state = await supervisor.request('get_state')
      expect(state.address).toBe('00:11:22:33:44:55')
      expect(state.night_light.sync).toBe(false)

      await supervisor.stop()
      expect(exitedProcess!.exitCode).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
