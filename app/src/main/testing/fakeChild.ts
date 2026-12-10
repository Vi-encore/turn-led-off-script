import { EventEmitter } from 'node:events'
import { PROTOCOL_VERSION } from '@shared/protocol'
import type { ChildLike } from '../serviceClient'

/**
 * A synchronous stand-in for a ChildProcess. Everything happens immediately,
 * so tests do not depend on stream timing.
 */
export class FakeChild extends EventEmitter implements ChildLike {
  readonly written: string[] = []
  stdinEnded = false
  killed = false
  readonly stdout = new EventEmitter()
  readonly stderr = new EventEmitter()
  readonly stdin = Object.assign(new EventEmitter(), {
    write: (chunk: string) => {
      this.written.push(chunk)
      return true
    },
    end: () => {
      this.stdinEnded = true
    },
  })

  /** Requests the client wrote, parsed. */
  get requests(): { id: number; cmd: string; params?: Record<string, unknown> }[] {
    return this.written.map((l) => JSON.parse(l))
  }

  lastRequest(cmd?: string) {
    const all = cmd ? this.requests.filter((r) => r.cmd === cmd) : this.requests
    return all[all.length - 1]
  }

  sendLine(line: string): void {
    this.stdout.emit('data', Buffer.from(line + '\n'))
  }

  send(message: object): void {
    this.sendLine(JSON.stringify(message))
  }

  ready(protocol = PROTOCOL_VERSION): void {
    this.send({ event: 'ready', data: { protocol } })
  }

  respond(id: number, result: unknown): void {
    this.send({ id, ok: true, result })
  }

  fail(id: number, code: string, message = code): void {
    this.send({ id, ok: false, error: { code, message } })
  }

  stderrLine(line: string): void {
    this.stderr.emit('data', Buffer.from(line + '\n'))
  }

  exit(code: number | null = 1): void {
    this.emit('exit', code, null)
  }

  kill(): boolean {
    this.killed = true
    this.emit('exit', null, 'SIGTERM')
    return true
  }
}
