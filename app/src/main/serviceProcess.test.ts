import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ServiceError } from './serviceClient'
import { Supervisor } from './supervisor'
import { packagedServicePath, resolvePython, resolveService, serviceArgs, spawnService, type ServiceCommand } from './serviceProcess'

describe('serviceArgs', () => {
  it('passes no strip: the app sends its strips with configure', () => {
    expect(serviceArgs()).toEqual(['-m', 'service'])
  })
})

describe('resolvePython', () => {
  it('defaults to the repo .venv and honors LED_SERVICE_PYTHON', () => {
    expect(resolvePython('C:\\repo', {})).toBe(join('C:\\repo', '.venv', 'Scripts', 'python.exe'))
    expect(resolvePython('C:\\repo', { LED_SERVICE_PYTHON: 'D:\\py.exe' })).toBe('D:\\py.exe')
  })
})

describe('resolveService', () => {
  it('runs the bundled exe from its own folder when packaged', () => {
    const s = resolveService({ isPackaged: true, resourcesPath: 'C:\\Apps\\LED Strip\\resources', repoRoot: 'C:\\x', env: {} })
    expect(s.command).toBe(join('C:\\Apps\\LED Strip\\resources', 'led-service', 'led-service.exe'))
    expect(s.args).toEqual([])
    expect(s.cwd).toBe(join('C:\\Apps\\LED Strip\\resources', 'led-service'))
  })

  it('ignores LED_SERVICE_PYTHON when packaged', () => {
    const s = resolveService({ isPackaged: true, resourcesPath: 'R', repoRoot: 'C:\\x', env: { LED_SERVICE_PYTHON: 'D:\\py.exe' } })
    expect(s.command).toBe(packagedServicePath('R'))
  })

  it('runs python -m service from the repo in development', () => {
    const s = resolveService({ isPackaged: false, resourcesPath: 'R', repoRoot: 'C:\\repo', env: {} })
    expect(s).toMatchObject({
      command: join('C:\\repo', '.venv', 'Scripts', 'python.exe'),
      args: ['-m', 'service'],
      cwd: 'C:\\repo',
    })
  })

  it('throws a readable error naming the missing program', () => {
    const packaged = resolveService({ isPackaged: true, resourcesPath: 'Z:\\nope', repoRoot: '.', env: {} })
    expect(() => spawnService(packaged)).toThrow(/Service not found at Z:\\nope/)
    const dev = resolveService({ isPackaged: false, resourcesPath: '', repoRoot: '.', env: { LED_SERVICE_PYTHON: 'Z:\\nope\\python.exe' } })
    expect(() => spawnService(dev)).toThrow(/Python not found at Z:\\nope\\python.exe/)
  })
})

// Integration: the real service, with a released fake strip so no Bluetooth
// device is touched. Skipped when the program does not exist: the .venv for
// development, dist/led-service for the packaged exe (packaging/build_service.py).
const repoRoot = resolve(import.meta.dirname, '../../..')
const devService = resolveService({ isPackaged: false, resourcesPath: '', repoRoot })
const exeService = resolveService({ isPackaged: true, resourcesPath: join(repoRoot, 'dist'), repoRoot })

async function startConfigureStop(service: ServiceCommand): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'led-int-'))
  let exitedProcess: { exitCode: number | null } | null = null
  const supervisor = new Supervisor({
    spawn: () => {
      const child = spawnService(service, ['--no-power-events', '--data-dir', dir, '--log-dir', dir])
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

    expect(state.stream).toBeNull()
    // The stream commands exist and answer as ScreenSync expects.
    await expect(supervisor.request('stream_color', { r: 1, g: 2, b: 3 })).rejects.toMatchObject({ code: 'no_stream' })
    await expect(
      supervisor.request('stream_start', { target: { strip: '00:11:22:33:44:55' } }),
    ).rejects.toBeInstanceOf(ServiceError)
    expect((await supervisor.request('stream_stop')).stream).toBeNull()

    await supervisor.stop()
    expect(exitedProcess!.exitCode).toBe(0)
  } finally {
    // Also after a failure: no process stays, and it lets go of its folder.
    await supervisor.stop()
    rmSync(dir, { recursive: true, force: true })
  }
}

describe.skipIf(!existsSync(devService.command))('real service (python -m service)', () => {
  it('starts, takes the configuration, answers get_state and shuts down cleanly', () => startConfigureStop(devService), 30_000)
})

describe.skipIf(!existsSync(exeService.command))('real service (built led-service.exe)', () => {
  it('starts, takes the configuration, answers get_state and shuts down cleanly', () => startConfigureStop(exeService), 30_000)
})
