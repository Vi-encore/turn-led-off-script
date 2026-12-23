import type { ServiceStatus } from '@shared/api'
import type { CommandName, Commands, LedState, Rgb } from '@shared/protocol'
import {
  pickMonitor,
  sameTarget,
  type CaptureLook,
  type MonitorInfo,
  type ScreenSyncInfo,
  type ScreenSyncPatch,
  type ScreenSyncSettings,
  type SyncTarget,
} from '@shared/screenSync'
import type { Target } from '@shared/protocol'
import { ServiceError } from './serviceClient'

/** A running capture of one monitor; captureWindow.ts opens the real one. */
export interface ScreenCapture {
  setLook(look: CaptureLook): void
  close(): void
}

export interface CaptureOptions {
  monitor: MonitorInfo
  look: CaptureLook
  onColor(color: Rgb): void
  /**
   * The capture is over and will send nothing more. `retry`: the monitor and
   * the page are still there, so opening it again may work.
   */
  onFailure(reason: string, retry?: boolean): void
}

export interface ScreenSyncDeps {
  request<C extends CommandName>(cmd: C, params?: Commands[C]['params'], timeoutMs?: number): Promise<Commands[C]['result']>
  /** The last state the service reported. */
  state(): LedState | null
  monitors(): MonitorInfo[]
  settings(): ScreenSyncSettings
  saveSettings(settings: ScreenSyncSettings): void
  openCapture(options: CaptureOptions): ScreenCapture
  onChange(info: ScreenSyncInfo): void
  log(message: string): void
}

/** Windows gives the first frame in under a second; without one by now, something is wrong. */
export const FIRST_COLOR_TIMEOUT_MS = 5000
/**
 * Windows also ends a capture for a moment's reason, and when the session is
 * locked, sometimes before it tells about the lock. So a capture that worked
 * is opened again a few times before this counts as a failure.
 */
export const RETRY_DELAY_MS = 1000
export const MAX_RETRIES = 5
/** The service answers a color at once; do not wait the usual 20 s for a lost answer. */
const COLOR_TIMEOUT_MS = 3000

/**
 * Whether a strip follows the screen, and everything that starts or ends it.
 *
 * `target` is set from the moment the user switches sync on. The service has
 * the last word: when its state no longer has our stream (sleep, a removed
 * strip, a split group), or the service itself is gone, sync is off. So those
 * cases need no code of their own here.
 */
export class ScreenSync {
  private target: SyncTarget | null = null
  /** The service confirmed our stream; before that its state says nothing about us. */
  private confirmed = false
  private captureFailed = false
  private capture: ScreenCapture | null = null
  /** The monitor being captured, also between two tries; null while nothing is. */
  private monitorId: string | null = null
  private firstColorTimer: ReturnType<typeof setTimeout> | undefined
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  /** Openings since the last color; null before the first color of this sync. */
  private retries: number | null = null
  /** Changes with every start and stop, so a late answer knows it is late. */
  private run = 0
  private sending = false
  private waiting: Rgb | null = null

  constructor(private readonly deps: ScreenSyncDeps) {}

  get info(): ScreenSyncInfo {
    const monitors = this.deps.monitors()
    const { mode, displayId, warmth } = this.deps.settings()
    return {
      target: this.target,
      mode,
      warmth,
      monitors,
      displayId: pickMonitor(monitors, displayId)?.id ?? null,
      captureFailed: this.captureFailed,
    }
  }

  get syncing(): SyncTarget | null {
    return this.target
  }

  /** Follow the screen with this strip or group; another one that did stops. */
  async start(target: SyncTarget): Promise<void> {
    if (sameTarget(target, this.target)) return
    const run = this.reset(target)
    this.captureFailed = false
    this.publish()
    try {
      await this.deps.request('stream_start', { target })
    } catch (e) {
      if (run === this.run) {
        this.reset(null)
        this.publish()
        // A stream of the previous target may still run, and a start that
        // timed out may still happen: neither would get any colors.
        this.stopStream()
      }
      throw e
    }
    if (run !== this.run) return // stopped or moved meanwhile
    this.confirmed = true
    // The service may have ended the stream right after its answer.
    if (!this.streamIsOurs(this.deps.state())) return this.ended('the service ended it')
    this.deps.log(`screen sync on, mode ${this.deps.settings().mode}`)
    this.open()
  }

  stop(reason = 'switched off'): void {
    if (!this.target) return
    this.ended(reason)
    this.stopStream()
  }

  /** The user switched strips off: a strip that is off has nothing to follow. */
  onPowerOff(target: Target): void {
    if (this.target && ('all' in target || sameTarget(target, this.target))) this.stop('the strip was turned off')
  }

  onState(state: LedState): void {
    if (this.target && this.confirmed && !this.streamIsOurs(state)) this.ended('the service ended it')
  }

  onStatus(status: ServiceStatus): void {
    if (this.target && status.kind !== 'ready') this.ended('the service is not running')
  }

  /**
   * A monitor was connected or unplugged. The picked monitor may be back, or
   * another one may be the primary now: follow the one the window shows. If
   * the followed monitor itself is gone, the capture reports that.
   */
  onMonitorsChanged(): void {
    if (this.monitorId && this.isThere(this.monitorId)) this.followPicked()
    this.publish()
  }

  update(patch: ScreenSyncPatch): void {
    const before = this.info
    this.deps.saveSettings({ ...this.deps.settings(), ...patch })
    const now = this.info
    if (this.followPicked()) {
      // The new capture starts with the new settings.
    } else if (now.mode !== before.mode || now.warmth !== before.warmth) {
      this.capture?.setLook({ mode: now.mode, warmth: now.warmth })
    }
    this.publish()
  }

  private streamIsOurs(state: LedState | null): boolean {
    return !!state?.stream && sameTarget(state.stream, this.target)
  }

  private isThere(monitorId: string): boolean {
    return this.deps.monitors().some((m) => m.id === monitorId)
  }

  /** Move a running capture to the monitor in effect, if it is on another one. */
  private followPicked(): boolean {
    if (!this.monitorId || this.info.displayId === this.monitorId) return false
    this.open()
    return true
  }

  /** Open the capture of the chosen monitor, in place of a running one. */
  private open(): void {
    this.closeCapture()
    const { mode, displayId, warmth } = this.deps.settings()
    const monitor = pickMonitor(this.deps.monitors(), displayId)
    if (!monitor) return this.fail('Windows reports no monitor')

    this.monitorId = monitor.id
    let current = true
    let first = true
    const capture = this.deps.openCapture({
      monitor,
      look: { mode, warmth },
      onColor: (color) => {
        if (!current) return
        clearTimeout(this.firstColorTimer)
        this.retries = 0
        if (first) {
          first = false
          // The page hears changes only once its capture runs; one made
          // while it was opening is lost, so tell it again.
          const now = this.deps.settings()
          if (now.mode !== mode || now.warmth !== warmth) capture.setLook({ mode: now.mode, warmth: now.warmth })
        }
        this.send(color)
      },
      onFailure: (reason, retry = false) => {
        if (!current) return
        if (!retry || this.retries === null || this.retries >= MAX_RETRIES) return this.fail(reason)
        this.retries++
        this.deps.log(`screen capture ended (${reason}), opening it again`)
        this.closeCapture()
        this.retryTimer = setTimeout(() => {
          // Unplugging a monitor ends its capture too, and this may be
          // reported first: do not move to another monitor unasked.
          if (this.isThere(monitor.id)) this.open()
          else this.fail('the monitor was unplugged')
        }, RETRY_DELAY_MS)
      },
    })
    this.capture = {
      setLook: (look) => capture.setLook(look),
      close: () => {
        current = false
        capture.close()
      },
    }
    this.firstColorTimer = setTimeout(() => this.fail('no picture arrived'), FIRST_COLOR_TIMEOUT_MS)
  }

  private closeCapture(): void {
    clearTimeout(this.firstColorTimer)
    clearTimeout(this.retryTimer)
    this.waiting = null
    this.capture?.close()
    this.capture = null
  }

  private fail(reason: string): void {
    this.captureFailed = true
    this.stop(`capture failed: ${reason}`)
  }

  /** At most one color on its way and only the newest one behind it. */
  private send(color: Rgb): void {
    if (this.sending) {
      this.waiting = color
      return
    }
    this.sending = true
    const [r, g, b] = color
    this.deps
      .request('stream_color', { r, g, b }, COLOR_TIMEOUT_MS)
      .catch((e: unknown) => {
        // These two come with a state or a status that ends the sync.
        const code = e instanceof ServiceError ? e.code : null
        if (code !== 'no_stream' && code !== 'service_unavailable') {
          this.deps.log(`screen color not sent: ${(e as Error).message}`)
        }
      })
      .finally(() => {
        this.sending = false
        const next = this.waiting
        this.waiting = null
        if (next) this.send(next)
      })
  }

  private stopStream(): void {
    this.deps.request('stream_stop').catch((e: Error) => this.deps.log(`stopping the stream failed: ${e.message}`))
  }

  private ended(reason: string): void {
    this.reset(null)
    this.deps.log(`screen sync off: ${reason}`)
    this.publish()
  }

  private reset(target: SyncTarget | null): number {
    this.closeCapture()
    this.target = target
    this.confirmed = false
    this.monitorId = null
    this.retries = null
    return ++this.run
  }

  private publish(): void {
    this.deps.onChange(this.info)
  }
}
