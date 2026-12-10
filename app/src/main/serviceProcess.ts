import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AppSettings } from './settings'
import type { ChildLike } from './serviceClient'

/**
 * Where the Python interpreter lives. In development that is the repo's
 * .venv; LED_SERVICE_PYTHON overrides it. python.exe, not pythonw.exe:
 * pythonw has no stdin/stdout, so the service could not talk to us.
 */
export function resolvePython(repoRoot: string, env: NodeJS.ProcessEnv = process.env): string {
  return env.LED_SERVICE_PYTHON || join(repoRoot, '.venv', 'Scripts', 'python.exe')
}

export function serviceArgs(settings: AppSettings, extra: string[] = []): string[] {
  const args = ['-m', 'service']
  if (settings.address) args.push('--address', settings.address)
  if (!settings.nightLightSync) args.push('--no-night-light-sync')
  return [...args, ...extra]
}

export function spawnService(options: {
  repoRoot: string
  python: string
  settings: AppSettings
  extraArgs?: string[]
}): ChildLike {
  if (!existsSync(options.python)) {
    // A clear message for the window instead of a bare "spawn ENOENT".
    throw new Error(`Python not found at ${options.python} (create .venv or set LED_SERVICE_PYTHON)`)
  }
  return spawn(options.python, serviceArgs(options.settings, options.extraArgs), {
    cwd: options.repoRoot, // `-m service` finds the package relative to the working directory
    stdio: 'pipe',
    windowsHide: true, // no console window flashing up
    env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
  })
}
