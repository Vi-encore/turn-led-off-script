import { LineDecoder, parseJsonLine } from './lineDecoder'
import {
  asMessage,
  PROTOCOL_VERSION,
  type CommandName,
  type Commands,
  type ErrorCode,
  type LedState,
} from '@shared/protocol'

/**
 * The parts of a child process the client uses. A real ChildProcess fits,
 * and tests pass a small fake, so no Python is needed to test this file.
 */
export interface ChildLike {
  stdin: { write(chunk: string): boolean; end(): void; on(event: 'error', cb: (err: Error) => void): unknown } | null
  stdout: { on(event: 'data', cb: (chunk: Buffer) => void): unknown; on(event: 'end', cb: () => void): unknown } | null
  stderr: { on(event: 'data', cb: (chunk: Buffer) => void): unknown } | null
  kill(): boolean
  on(event: 'exit', cb: (code: number | null, signal: string | null) => void): unknown
  on(event: 'error', cb: (err: Error) => void): unknown
}

export class ServiceError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'ServiceError'
  }
}

export interface ClientHandlers {
  onReady(): void
  onState(state: LedState): void
  /** The service cannot be used at all (e.g. wrong protocol version); do not restart it. */
  onFatal(message: string): void
  /** The process is gone. `reason` is a human-readable explanation; `code` the exit code, if any. */
  onExit(reason: string, code: number | null): void
  onStderr(line: string): void
  log(message: string): void
}

interface Pending {
  resolve(result: unknown): void
  reject(error: ServiceError): void
  timer: ReturnType<typeof setTimeout>
}

export const DEFAULT_TIMEOUT_MS = 20_000

/**
 * One lifetime of the service process: handshake, requests, events.
 *
 * Requests are matched to responses by `id`, not by order, because the
 * service handles each request in its own task: a slow `scan` can finish
 * after a quick `power` that was sent later.
 */
export class ServiceClient {
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private _ready = false
  private exited = false

  constructor(
    private readonly child: ChildLike,
    private readonly handlers: ClientHandlers,
  ) {
    const out = new LineDecoder((line) => this.onLine(line))
    child.stdout?.on('data', (chunk) => out.push(chunk))
    child.stdout?.on('end', () => out.end())

    const err = new LineDecoder((line) => handlers.onStderr(line))
    child.stderr?.on('data', (chunk) => err.push(chunk))

    // Writing to a pipe whose reader has died raises EPIPE asynchronously;
    // without a listener Node would treat it as an unhandled crash.
    child.stdin?.on('error', (e) => handlers.log(`stdin error: ${e.message}`))

    child.on('exit', (code, signal) => this.handleExit(signal ? `signal ${signal}` : `exit code ${code}`, code))
    // 'error' fires e.g. when python.exe is not found (ENOENT); 'exit' may never come.
    child.on('error', (e) => this.handleExit(e.message, null))
  }

  get ready(): boolean {
    return this._ready && !this.exited
  }

  request<C extends CommandName>(
    cmd: C,
    params?: Commands[C]['params'],
    timeoutMs = DEFAULT_TIMEOUT_MS,
  ): Promise<Commands[C]['result']> {
    if (!this.ready || !this.child.stdin) {
      return Promise.reject(new ServiceError('service_unavailable', 'The LED service is not running'))
    }
    const id = this.nextId++
    const line = JSON.stringify(params === undefined ? { id, cmd } : { id, cmd, params }) + '\n'
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        // Forget the request: a late response with this id is then ignored.
        this.pending.delete(id)
        reject(new ServiceError('timeout', `The LED service did not answer "${cmd}" in time`))
      }, timeoutMs)
      this.pending.set(id, { resolve: resolve as (r: unknown) => void, reject, timer })
      this.child.stdin!.write(line)
    })
  }

  /** Close stdin: the service treats end-of-file as "client is gone" and exits. */
  endInput(): void {
    this.child.stdin?.end()
  }

  kill(): void {
    if (!this.exited) this.child.kill()
  }

  private onLine(line: string): void {
    const parsed = parseJsonLine(line)
    const message = parsed.ok ? asMessage(parsed.value) : null
    if (!message) {
      this.handlers.log(`ignored non-protocol line from service: ${line}`)
      return
    }

    if ('event' in message) {
      if (message.event === 'ready') {
        if (message.data?.protocol !== PROTOCOL_VERSION) {
          this.handlers.onFatal(
            `Unsupported service protocol version ${message.data?.protocol} (expected ${PROTOCOL_VERSION})`,
          )
          return
        }
        this._ready = true
        this.handlers.onReady()
      } else if (message.event === 'state') {
        this.handlers.onState(message.data)
      }
      return
    }

    const entry = this.pending.get(message.id)
    if (!entry) {
      this.handlers.log(`ignored response for unknown or timed-out request ${message.id}`)
      return
    }
    this.pending.delete(message.id)
    clearTimeout(entry.timer)
    if (message.ok) entry.resolve(message.result)
    else entry.reject(new ServiceError(message.error.code, message.error.message))
  }

  private handleExit(reason: string, code: number | null): void {
    if (this.exited) return
    this.exited = true
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.reject(new ServiceError('service_unavailable', 'The LED service stopped'))
    }
    this.pending.clear()
    this.handlers.onExit(reason, code)
  }
}
