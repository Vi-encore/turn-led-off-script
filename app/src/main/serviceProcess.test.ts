import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Supervisor } from './supervisor'
import { resolvePython, serviceArgs, spawnService } from './serviceProcess'

describe('serviceArgs', () => {
  it('passes no strip: the app sends its strips with configure', () => {
    expect(serviceArgs()).toEqual(['-m', 'service'])
    expect(serviceArgs(['--no-power-events'])).toEqual(['-m', 'service', '--no-power-events'])
  })
})

describe('resolvePython', () => {
  it('defaults to the repo .venv and honors LED_SERVICE_PYTHON', () => {
    expect(resolvePython('C:\\repo', {})).toBe(join('C:\\repo', '.venv', 'Scripts', 'python.exe'))
    expect(resolvePython('C:\\repo', { LED_SERVICE_PYTHON: 'D:\\py.exe' })).toBe('D:\\py.exe')
  })

  it('throws a readable error when python is missing', () => {
    expect(() =>
      spawnService({ repoRoot: '.', python: 'Z:\\nope\\python.exe' }),
    ).toThrow(/Python not found at/)
  })
})

// Integration: the real Python service, with a fake strip address so no
// Bluetooth device is touched. Skipped when the repo has no .venv.
const repoRoot = resolve(import.meta.dirname, '../../..')
const python = resolvePython(repoRoot)

describe.skipIf(!existsSync(python))('real service', () => {
  it('starts, takes the configuration, answers get_state and shuts down cleanly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'led-int-'))
    let exitedProcess: { exitCode: number | null } | null = null
    const supervisor = new Supervisor({
      spawn: () => {
        const child = spawnService({
          repoRoot,
          python,
          extraArgs: ['--no-power-events', '--data-dir', dir, '--log-dir', dir],
        })
        exitedProcess = child as unknown as { exitCode: number | null }
        return child
      },
      config: () => ({
        strips: [{ address: '00:11:22:33:44:55', group: null, night_light: false, off_with_pc: true, connected: false }],
        groups: [],
      }),
      onStatus: () => {},
      onState: () => {},
      log: () => {},
    })
    try {
      supervisor.start()
      const deadline = Date.now() + 20_000
      while (supervisor.status.kind !== 'ready' && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
      expect(supervisor.status.kind).toBe('ready')

      // Released, so nothing touches Bluetooth during the test.
      const state = await supervisor.request('get_state')
      expect(state.strips).toEqual([
        { address: '00:11:22:33:44:55', connection: 'released', power: null, color: null, brightness: null, group: null },
      ])

      await supervisor.stop()
      expect(exitedProcess!.exitCode).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
