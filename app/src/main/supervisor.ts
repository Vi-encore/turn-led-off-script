import type { ServiceStatus } from '@shared/api'
import type { CommandName, Commands, LedState, ServiceConfig } from '@shared/protocol'
import { ServiceClient, ServiceError, type ChildLike } from './serviceClient'

/**
 * Exit codes Windows gives a console process it terminates because the
 * session is ending (shutdown, restart, log-off) or its console was closed:
 * 0x40010004 (DBG_TERMINATE_PROCESS) and 0xC000013A (STATUS_CONTROL_C_EXIT).
 */
export const WINDOWS_TERMINATED_EXIT_CODES = [0x40010004, 0xc000013a]

/**
 * After such an exit, wait this long before restarting. If the PC is really
 * shutting down, the app is gone long before; if not (the shutdown was
 * cancelled), the service comes back.
 */
export const SESSION_END_RESTART_DELAY_MS = 60_000

export interface SupervisorOptions {
  /** Start a new service process. Called again for every restart, so it can use the latest settings. */
  spawn(): ChildLike
  /** The strips and groups to send with `configure` after every `ready` (read each time). */
  config(): ServiceConfig
  onStatus(status: ServiceStatus): void
  onState(state: LedState): void
  log(message: string): void
  minDelayMs?: number
  maxDelayMs?: number
  /** After running this long, the service counts as healthy and the backoff resets. */
  stableAfterMs?: number
  stopTimeoutMs?: number
}

/**
 * Keeps one LED service running for the whole life of the app.
 *
 * ServiceClient handles a single process; the Supervisor handles many in a
 * row: when one dies unexpectedly it starts the next one after a delay that
 * doubles on every quick crash (1 s, 2 s, 4 s ... 30 s). Without the growing
 * delay, a service that crashes on startup (say, a broken .venv) would be
 * restarted in a tight loop, flooding the log and burning CPU.
 */
export class Supervisor {
  private client: ServiceClient | null = null
  private _status: ServiceStatus = { kind: 'stopped' }
  private _state: LedState | null = null
  private attempts = 0
  private startedAt = 0
  private restartTimer: ReturnType<typeof setTimeout> | null = null
  private stopping = false
  private restartsPaused = false
  private lastStderr = ''
  /**
   * The `configure` in flight. Every other request waits for it: the
   * service must know the strips before it gets a command for one of them.
   */
  private configuring: Promise<unknown> = Promise.resolve()

  private readonly minDelayMs: number
  private readonly maxDelayMs: number
  private readonly stableAfterMs: number
  private readonly stopTimeoutMs: number

  constructor(private readonly opts: SupervisorOptions) {
    this.minDelayMs = opts.minDelayMs ?? 1_000
    this.maxDelayMs = opts.maxDelayMs ?? 30_000
    this.stableAfterMs = opts.stableAfterMs ?? 60_000
    this.stopTimeoutMs = opts.stopTimeoutMs ?? 3_000
  }

  get status(): ServiceStatus {
    return this._status
  }

  /** Last state reported by the service, or null if none yet. */
  get state(): LedState | null {
    return this._state
  }

  start(): void {
    this.stopping = false
    this.launch()
  }

  request<C extends CommandName>(
    cmd: C,
    params?: Commands[C]['params'],
    timeoutMs?: number,
  ): Promise<Commands[C]['result']> {
    if (!this.client || this._status.kind !== 'ready') {
      return Promise.reject(new ServiceError('service_unavailable', this.unavailableReason()))
    }
    const client = this.client
    return this.configuring.then(() => client.request(cmd, params, timeoutMs))
  }

  /** Send the current strips and groups again (after the user changed them). */
  reconfigure(): void {
    if (this.client && this._status.kind === 'ready') this.sendConfig(this.client)
  }

  /** `afterPrevious`: wait for a configure still in flight, then send the settings as they are then. */
  private sendConfig(client: ServiceClient, afterPrevious = true): void {
    const send = () => client.request('configure', this.opts.config())
    this.configuring = (afterPrevious ? this.configuring.then(send) : send())
      .then((state) => this.setState(state))
      .catch((e) => this.opts.log(`configure failed: ${(e as Error).message}`))
  }

  /**
   * Stop the service for good: ask politely with `shutdown`, wait, then kill.
   *
   * `sessionEnding`: Windows is shutting down. The service is busy switching
   * the strip off on its own (it got WM_QUERYENDSESSION), so we must not kill
   * it; closing stdin is enough, and it exits once the strip is off.
   */
  async stop({ sessionEnding = false } = {}): Promise<void> {
    this.stopping = true
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = null
    const client = this.client
    this.setStatus({ kind: 'stopped' })
    if (!client) return

    const exited = new Promise<void>((resolve) => (this.onClientGone = resolve))
    if (client.ready) client.request('shutdown', undefined, this.stopTimeoutMs).catch(() => {})
    client.endInput()
    if (sessionEnding) return

    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<'timeout'>((resolve) => (timer = setTimeout(() => resolve('timeout'), this.stopTimeoutMs)))
    const result = await Promise.race([exited, timedOut])
    clearTimeout(timer)
    if (result === 'timeout') {
      this.opts.log('service did not exit in time, killing it')
      client.kill()
    }
  }

  private onClientGone: (() => void) | null = null

  /**
   * Windows asked whether it may end the session (shutdown, restart, log-off).
   * From now on a dying service is expected (Windows terminates it right
   * after it switched the strip off) and must not be restarted: a new
   * process could not even start while the session ends. A restart that is
   * already scheduled is cancelled.
   */
  pauseRestarts(): void {
    this.restartsPaused = true
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = null
  }

  /** The session did not end after all (e.g. shutdown cancelled): bring the service back if it is gone. */
  resumeRestarts(): void {
    if (!this.restartsPaused) return
    this.restartsPaused = false
    if (!this.client && !this.stopping) {
      this.opts.log('session did not end, starting the service again')
      this.launch()
    }
  }

  private launch(): void {
    this.restartTimer = null
    this.lastStderr = ''
    this.setStatus({ kind: 'starting' })
    this.startedAt = Date.now()

    let child: ChildLike
    try {
      child = this.opts.spawn()
    } catch (e) {
      this.handleExit(null, (e as Error).message, null)
      return
    }

    const client: ServiceClient = new ServiceClient(child, {
      onReady: () => {
        // A new process knows no strips yet: configure first. Requests made
        // from now on wait for it (see `configuring`), so marking the service
        // ready right away is safe. The answer is the full state.
        this.sendConfig(client, false)
        this.setStatus({ kind: 'ready' })
      },
      onState: (state) => this.setState(state),
      onFatal: (message) => {
        this.opts.log(message)
        this.stopping = true // never restart: a new process would fail the same way
        this.setStatus({ kind: 'failed', error: message })
        client.kill()
      },
      onExit: (reason, code) => this.handleExit(client, reason, code),
      onStderr: (line) => {
        this.lastStderr = line
        this.opts.log(`[service] ${line}`)
      },
      log: (message) => this.opts.log(message),
    })
    this.client = client
  }

  private handleExit(client: ServiceClient | null, reason: string, code: number | null): void {
    if (client && client !== this.client) return
    this.client = null
    const gone = this.onClientGone
    this.onClientGone = null
    gone?.()
    if (this.stopping) {
      this.opts.log(`service exited (${reason})`)
      return
    }
    if (this.restartsPaused) {
      this.opts.log(`service exited during session end (${reason}); not restarting`)
      this.setStatus({ kind: 'stopped' })
      return
    }

    if (code !== null && WINDOWS_TERMINATED_EXIT_CODES.includes(code)) {
      // Hardware testing: at shutdown Windows terminates the service (a
      // console program) right after it switched the strip off, and the
      // app may not hear about the shutdown before that. Restarting now
      // would start a process in a dying session.
      this.opts.log(`service was terminated by Windows (${reason}); session is probably ending`)
      this.setStatus({
        kind: 'restarting',
        error: `terminated by Windows (${reason})`,
        reason: 'terminated_by_windows',
        retryInMs: SESSION_END_RESTART_DELAY_MS,
      })
      this.restartTimer = setTimeout(() => this.launch(), SESSION_END_RESTART_DELAY_MS)
      return
    }

    if (Date.now() - this.startedAt >= this.stableAfterMs) this.attempts = 0
    const delay = Math.min(this.minDelayMs * 2 ** this.attempts, this.maxDelayMs)
    this.attempts++

    const error = this.lastStderr ? `${reason}: ${this.lastStderr}` : reason
    this.opts.log(`service exited unexpectedly (${error}); restarting in ${delay} ms`)
    this.setStatus({ kind: 'restarting', error, retryInMs: delay })
    this.restartTimer = setTimeout(() => this.launch(), delay)
  }

  private setStatus(status: ServiceStatus): void {
    this._status = status
    this.opts.onStatus(status)
  }

  private setState(state: LedState): void {
    this._state = state
    this.opts.onState(state)
  }

  private unavailableReason(): string {
    switch (this._status.kind) {
      case 'starting':
        return 'The LED service is still starting'
      case 'restarting':
      case 'failed':
        return `The LED service is not running: ${this._status.error}`
      default:
        return 'The LED service is not running'
    }
  }
}
