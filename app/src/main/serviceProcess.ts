import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ChildLike } from './serviceClient'

/** How to start the LED service: a program, its arguments and its folder. */
export interface ServiceCommand {
  command: string
  args: string[]
  cwd: string
  /** The message when `command` does not exist (shown as the restart reason). */
  missing: string
}

/**
 * Where the Python interpreter lives. In development that is the repo's
 * .venv; LED_SERVICE_PYTHON overrides it. python.exe, not pythonw.exe:
 * pythonw has no stdin/stdout, so the service could not talk to us.
 */
export function resolvePython(repoRoot: string, env: NodeJS.ProcessEnv = process.env): string {
  return env.LED_SERVICE_PYTHON || join(repoRoot, '.venv', 'Scripts', 'python.exe')
}

/**
 * No strip arguments: the app sends its strips with `configure` right after
 * `ready` (see Supervisor).
 */
export function serviceArgs(): string[] {
  return ['-m', 'service']
}

/** The packaged service: built by packaging/build_service.py, copied in by electron-builder. */
export function packagedServicePath(resourcesPath: string): string {
  return join(resourcesPath, 'led-service', 'led-service.exe')
}

/**
 * Packaged: the bundled led-service.exe, which contains its own Python.
 * Development: `python -m service` from the repo, so service code changes
 * take effect on the next start without building anything.
 */
export function resolveService(options: {
  isPackaged: boolean
  resourcesPath: string
  repoRoot: string
  env?: NodeJS.ProcessEnv
}): ServiceCommand {
  if (options.isPackaged) {
    const exe = packagedServicePath(options.resourcesPath)
    return { command: exe, args: [], cwd: dirname(exe), missing: `Service not found at ${exe} (reinstall the app)` }
  }
  const python = resolvePython(options.repoRoot, options.env)
  return {
    command: python,
    args: serviceArgs(),
    cwd: options.repoRoot, // `-m service` finds the package relative to the working directory
    missing: `Python not found at ${python} (create .venv or set LED_SERVICE_PYTHON)`,
  }
}

/** `extraArgs` is for tests (fake data and log folders). */
export function spawnService(service: ServiceCommand, extraArgs: string[] = []): ChildLike {
  if (!existsSync(service.command)) {
    // A clear message for the window instead of a bare "spawn ENOENT".
    throw new Error(service.missing)
  }
  return spawn(service.command, [...service.args, ...extraArgs], {
    cwd: service.cwd,
    stdio: 'pipe',
    windowsHide: true, // no console window flashing up
    // For `python -m service`. The packaged exe ignores PYTHON* variables;
    // the service sets UTF-8 on stderr and flushes every protocol line itself.
    env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
  })
}
