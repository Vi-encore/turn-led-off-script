import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LedState, Rgb, Target } from '@shared/protocol'
import { DEFAULT_SCREEN_SYNC, type MonitorInfo, type ScreenSyncInfo, type SyncTarget } from '@shared/screenSync'
import { FIRST_COLOR_TIMEOUT_MS, MAX_RETRIES, RETRY_DELAY_MS, ScreenSync, type CaptureOptions } from './screenSync'
import { ServiceError } from './serviceClient'
import { SAMPLE_ADDRESS, sampleState } from './testing/samples'

const TABLE: SyncTarget = { strip: SAMPLE_ADDRESS }
const DESK: SyncTarget = { group: 'desk' }
const monitor = (id: string, primary = false): MonitorInfo => ({ id, name: id, width: 100, height: 100, primary })

interface Sent {
  cmd: string
  params?: { target?: Target; r?: number }
  answer(): Promise<void>
  fail(code: 'not_connected' | 'timeout'): Promise<void>
}

const flush = () => vi.advanceTimersByTimeAsync(0)

/** A fake service that answers only when the test says so. */
function setup() {
  let state: LedState = sampleState()
  let settings = { ...DEFAULT_SCREEN_SYNC }
  const monitors = [monitor('1', true), monitor('2')]
  const sent: Sent[] = []
  const infos: ScreenSyncInfo[] = []
  const captures: (CaptureOptions & { setLook: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> })[] = []
  const sync = new ScreenSync({
    request: ((cmd: string, params?: Sent['params']) =>
      new Promise((resolve, reject) => {
        sent.push({
          cmd,
          params,
          answer: () => {
            // Like the service: the state event goes out before the answer.
            if (cmd === 'stream_start') report(params!.target!)
            if (cmd === 'stream_stop') report(null)
            resolve(cmd === 'stream_color' ? null : state)
            return flush() as unknown as Promise<void>
          },
          fail: (code) => {
            reject(new ServiceError(code, code))
            return flush() as unknown as Promise<void>
          },
        })
      })) as never,
    state: () => state,
    monitors: () => monitors,
    settings: () => settings,
    saveSettings: (s) => (settings = s),
    openCapture: (options) => {
      const capture = { ...options, setLook: vi.fn(), close: vi.fn() }
      captures.push(capture)
      return capture
    },
    onChange: (info) => infos.push(info),
    log: () => {},
  })
  function report(stream: Target | null): void {
    state = sampleState({ stream })
    sync.onState(state)
  }
  const commands = () => sent.map((s) => s.cmd)
  const last = () => sent[sent.length - 1]
  const startOn = async (target: SyncTarget) => {
    const done = sync.start(target)
    await last().answer()
    await done
  }
  return { sync, sent, infos, captures, monitors, report, commands, last, startOn }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('ScreenSync start and stop', () => {
  it('opens the capture only after the service has started the stream', async () => {
    const { sync, captures, last } = setup()
    const done = sync.start(TABLE)
    expect(sync.info.target).toEqual(TABLE)
    expect(captures).toHaveLength(0)
    await last().answer()
    await done
    expect(captures).toHaveLength(1)
    expect(captures[0].monitor.id).toBe('1')
  })

  it('closes the capture and stops the stream', async () => {
    const { sync, captures, commands, startOn } = setup()
    await startOn(TABLE)
    sync.stop()
    expect(captures[0].close).toHaveBeenCalled()
    expect(commands()).toEqual(['stream_start', 'stream_stop'])
    expect(sync.info.target).toBeNull()
  })

  it('stays off when stopped before the service answered', async () => {
    const { sync, sent, captures } = setup()
    const done = sync.start(TABLE)
    sync.stop()
    await sent[0].answer()
    await done
    expect(captures).toHaveLength(0)
    expect(sync.info.target).toBeNull()
  })

  it('moves to another target', async () => {
    const { sync, captures, commands, startOn } = setup()
    await startOn(TABLE)
    await startOn(DESK)
    expect(captures[0].close).toHaveBeenCalled()
    expect(captures).toHaveLength(2)
    expect(sync.info.target).toEqual(DESK)
    expect(commands()).toEqual(['stream_start', 'stream_start'])
  })

  it('reports a refused start and leaves no stream of the previous target behind', async () => {
    const { sync, last, commands, startOn } = setup()
    await startOn(TABLE)
    const done = sync.start(DESK)
    const refused = expect(done).rejects.toMatchObject({ code: 'not_connected' })
    await last().fail('not_connected')
    await refused
    expect(sync.info.target).toBeNull()
    expect(commands()).toEqual(['stream_start', 'stream_start', 'stream_stop'])
  })
})

describe('ScreenSync ending by itself', () => {
  it('ends when the service ends the stream (sleep, removed strip, split group)', async () => {
    const { sync, captures, report, startOn } = setup()
    await startOn(TABLE)
    report(null)
    expect(sync.info).toMatchObject({ target: null, captureFailed: false })
    expect(captures[0].close).toHaveBeenCalled()
  })

  it('does not come on when the stream ended right after the start', async () => {
    const { sync, sent, captures, report } = setup()
    const done = sync.start(TABLE)
    void sent[0].answer()
    report(null) // in the same chunk of output, before the answer is handled
    await done
    expect(sync.info.target).toBeNull()
    expect(captures).toHaveLength(0)
  })

  it('ends when the service is gone, also while starting', async () => {
    const { sync, captures, startOn } = setup()
    await startOn(TABLE)
    sync.onStatus({ kind: 'restarting', error: 'x', retryInMs: 1 })
    expect(sync.info.target).toBeNull()
    expect(captures[0].close).toHaveBeenCalled()
  })

  it('stays on when a strip only loses its connection', async () => {
    const { sync, startOn } = setup()
    await startOn(TABLE)
    const state = sampleState({ stream: TABLE })
    state.strips[0].connection = 'disconnected'
    sync.onState(state)
    expect(sync.info.target).toEqual(TABLE)
  })

  it.each([
    ['the target', TABLE, true],
    ['all strips', { all: true } as Target, true],
    ['another target', DESK, false],
  ])('turning off %s', async (_name, off, ends) => {
    const { sync, startOn } = setup()
    await startOn(TABLE)
    sync.onPowerOff(off)
    expect(sync.info.target === null).toBe(ends)
  })

  it('says so when the capture fails, until the next start', async () => {
    const { sync, captures, commands, startOn } = setup()
    await startOn(TABLE)
    captures[0].onFailure('monitor unplugged')
    expect(sync.info).toMatchObject({ target: null, captureFailed: true })
    expect(commands()).toContain('stream_stop')
    void sync.start(TABLE)
    expect(sync.info.captureFailed).toBe(false)
  })

  it('fails when no picture arrives, but not after the first color', async () => {
    const { sync, captures, startOn } = setup()
    await startOn(TABLE)
    captures[0].onColor([1, 1, 1])
    await vi.advanceTimersByTimeAsync(FIRST_COLOR_TIMEOUT_MS)
    expect(sync.info.target).toEqual(TABLE)
    sync.stop()
    await startOn(TABLE)
    await vi.advanceTimersByTimeAsync(FIRST_COLOR_TIMEOUT_MS)
    expect(sync.info).toMatchObject({ target: null, captureFailed: true })
  })
})

describe('ScreenSync when Windows ends the capture', () => {
  it('opens it again and goes on', async () => {
    const { sync, captures, commands, startOn } = setup()
    await startOn(TABLE)
    captures[0].onColor([1, 1, 1])
    captures[0].onFailure('ended', true)
    expect(captures[0].close).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
    expect(captures).toHaveLength(2)
    expect(sync.info).toMatchObject({ target: TABLE, captureFailed: false })
    expect(commands()).not.toContain('stream_stop')
  })

  it('gives up after a few times', async () => {
    const { sync, captures, startOn } = setup()
    await startOn(TABLE)
    captures[0].onColor([1, 1, 1])
    for (let i = 0; i <= MAX_RETRIES; i++) {
      expect(sync.info.target).toEqual(TABLE)
      captures[i].onFailure('ended', true)
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
    }
    expect(captures).toHaveLength(MAX_RETRIES + 1)
    expect(sync.info).toMatchObject({ target: null, captureFailed: true })
  })

  it('does not retry a capture that never worked', async () => {
    const { sync, captures, startOn } = setup()
    await startOn(TABLE)
    captures[0].onFailure('refused', true)
    expect(sync.info.captureFailed).toBe(true)
  })

  it('ends without an error when the lock is reported after the capture ended', async () => {
    const { sync, captures, startOn } = setup()
    await startOn(TABLE)
    captures[0].onColor([1, 1, 1])
    captures[0].onFailure('ended', true)
    sync.stop('the session was locked')
    await vi.advanceTimersByTimeAsync(10 * RETRY_DELAY_MS)
    expect(captures).toHaveLength(1)
    expect(sync.info).toMatchObject({ target: null, captureFailed: false })
  })
})

describe('ScreenSync colors', () => {
  it('has one color on its way and only the newest one behind it', async () => {
    const { sent, captures, startOn } = setup()
    await startOn(TABLE)
    const colors = () => sent.filter((s) => s.cmd === 'stream_color')
    for (let r = 1; r <= 5; r++) captures[0].onColor([r, 0, 0] as Rgb)
    expect(colors().map((s) => s.params!.r)).toEqual([1])
    await colors()[0].answer()
    expect(colors().map((s) => s.params!.r)).toEqual([1, 5])
    await colors()[1].fail('timeout')
    captures[0].onColor([6, 0, 0])
    expect(colors().map((s) => s.params!.r)).toEqual([1, 5, 6])
  })

  it('ignores a closed capture', async () => {
    const { sync, sent, captures, startOn } = setup()
    await startOn(TABLE)
    sync.stop()
    captures[0].onColor([1, 0, 0])
    captures[0].onFailure('late')
    expect(sent.some((s) => s.cmd === 'stream_color')).toBe(false)
    expect(sync.info.captureFailed).toBe(false)
  })
})

describe('ScreenSync settings', () => {
  it('changes the mode and the warmth of the running capture', async () => {
    const { sync, captures, startOn } = setup()
    await startOn(TABLE)
    sync.update({ mode: 'fast' })
    expect(captures[0].setLook).toHaveBeenCalledWith({ mode: 'fast', warmth: DEFAULT_SCREEN_SYNC.warmth })
    sync.update({ warmth: 80 })
    expect(captures[0].setLook).toHaveBeenLastCalledWith({ mode: 'fast', warmth: 80 })
    expect(captures).toHaveLength(1)
    expect(sync.info.mode).toBe('fast')
  })

  it('switches the monitor without stopping the stream', async () => {
    const { sync, captures, commands, startOn } = setup()
    await startOn(TABLE)
    sync.update({ displayId: '2' })
    expect(captures[0].close).toHaveBeenCalled()
    expect(captures[1].monitor.id).toBe('2')
    expect(commands()).toEqual(['stream_start'])
  })

  it('tells the page again about a change made while it was opening', async () => {
    const { sync, captures, startOn } = setup()
    await startOn(TABLE)
    sync.update({ mode: 'fast' })
    captures[0].setLook.mockClear()
    captures[0].onColor([1, 1, 1])
    captures[0].onColor([2, 2, 2])
    expect(captures[0].setLook).toHaveBeenCalledOnce()
    expect(captures[0].setLook).toHaveBeenCalledWith({ mode: 'fast', warmth: DEFAULT_SCREEN_SYNC.warmth })
  })

  it('returns to the picked monitor when it is connected again', async () => {
    const { sync, captures, monitors, startOn } = setup()
    sync.update({ displayId: '2' })
    const second = monitors.pop()!
    await startOn(TABLE)
    expect(captures[0].monitor.id).toBe('1')
    monitors.push(second)
    sync.onMonitorsChanged()
    expect(captures[0].close).toHaveBeenCalled()
    expect(captures[1].monitor.id).toBe('2')
    sync.onMonitorsChanged()
    expect(captures).toHaveLength(2)
  })

  it.each(['the capture', 'Windows'])('ends when the followed monitor is unplugged and %s tells first', async (teller) => {
    const { sync, captures, monitors, startOn } = setup()
    sync.update({ displayId: '2' })
    await startOn(TABLE)
    captures[0].onColor([1, 1, 1])
    if (teller === 'Windows') {
      monitors.pop()
      sync.onMonitorsChanged()
      captures[0].onFailure('the monitor was unplugged')
    } else {
      captures[0].onFailure('ended', true)
      monitors.pop()
      sync.onMonitorsChanged()
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
    }
    expect(captures).toHaveLength(1)
    expect(sync.info).toMatchObject({ target: null, captureFailed: true })
  })

  it('uses the primary monitor while the remembered one is unplugged', async () => {
    const { sync, captures, monitors, startOn } = setup()
    sync.update({ displayId: '2' })
    monitors.pop()
    expect(sync.info.displayId).toBe('1')
    await startOn(TABLE)
    expect(captures[0].monitor.id).toBe('1')
  })
})
