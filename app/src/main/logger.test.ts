import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFileLog } from './logger'

let dir: string
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'led-log-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('createFileLog', () => {
  it('appends timestamped lines', () => {
    const log = createFileLog(dir)
    log('hello')
    log('Стрічка')
    const lines = readFileSync(join(dir, 'app.log'), 'utf8').trim().split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2}T.* Стрічка$/)
  })

  it('rotates past the size limit and keeps only two old files', () => {
    const log = createFileLog(dir, { maxBytes: 100 })
    for (let i = 0; i < 20; i++) log(`line ${i} ${'x'.repeat(40)}`)
    expect(existsSync(join(dir, 'app.log.1'))).toBe(true)
    expect(existsSync(join(dir, 'app.log.2'))).toBe(true)
    expect(existsSync(join(dir, 'app.log.3'))).toBe(false)
    expect(readFileSync(join(dir, 'app.log'), 'utf8')).toContain('line 19')
  })
})
