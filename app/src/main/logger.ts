import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

export type Log = (message: string) => void

/**
 * A tiny rotating file log: app.log, plus app.log.1 and app.log.2 as older
 * copies. When app.log grows past maxBytes it is shifted to .1 (.1 to .2,
 * the oldest dropped). Same idea as the service's RotatingFileHandler.
 *
 * Writes are synchronous: the app logs a few lines per minute, and a
 * synchronous append cannot lose the last lines if the app dies right after.
 */
export function createFileLog(
  dir: string,
  { name = 'app.log', maxBytes = 1_000_000, backups = 2, echo = false } = {},
): Log {
  const file = join(dir, name)
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    // Logging must never crash the app; we just lose the file.
  }

  const rotate = () => {
    rmSync(`${file}.${backups}`, { force: true })
    for (let i = backups - 1; i >= 1; i--) {
      if (existsSync(`${file}.${i}`)) renameSync(`${file}.${i}`, `${file}.${i + 1}`)
    }
    renameSync(file, `${file}.1`)
  }

  return (message: string) => {
    const line = `${new Date().toISOString()} ${message}\n`
    if (echo) process.stdout.write(line)
    try {
      if (existsSync(file) && statSync(file).size >= maxBytes) rotate()
      appendFileSync(file, line, 'utf8')
    } catch {
      // ignore, see above
    }
  }
}
