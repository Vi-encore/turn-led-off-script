import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServiceStatus } from '@shared/api'
import type { ServiceConfig } from '@shared/protocol'
import { Supervisor } from './supervisor'
import { FakeChild } from './testing/fakeChild'
import { sampleState } from './testing/samples'

const config: ServiceConfig = {
  strips: [{ address: '12:34:56:78:9A:BC', group: null, night_light: true, off_with_pc: true, connected: true }],
  groups: [],
}

function setup(options: { spawnThrows?: boolean } = {}) {
  const children: FakeChild[] = []
  const statuses: ServiceStatus[] = []
  const onState = vi.fn()
  const supervisor = new Supervisor({
    spawn: () => {
      if (options.spawnThrows) throw new Error('python not found')
      const child = new FakeChild()
      children.push(child)
      return child
    },
    config: () => config,
    onStatus: (s) => statuses.push(s),
    onState,
    log: () => {},
  })
  const current = () => children[children.length - 1]
  return { supervisor, children, statuses, onState, current }
}

/** Let promise callbacks (then/catch) run. */
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Supervisor start', () => {
  it('starts one process and is ready after the ready event', async () => {
    const { supervisor, children, current } = setup()
    supervisor.start()
    expect(children).toHaveLength(1)
    expect(supervisor.status.kind).toBe('starting')
    current().ready()
    expect(supervisor.status.kind).toBe('ready')
  })

  it('sends the strips with configure after ready and takes its state', async () => {
    const { supervisor, current, onState } = setup()
    supervisor.start()
    current().ready()
    const req = current().lastRequest('configure')!
    expect(req.params).toEqual(config)
    current().respond(req.id, sampleState())
    await flush()
    expect(onState).toHaveBeenCalledWith(sampleState())
    expect(supervisor.state).toEqual(sampleState())
  })

  it('holds other requests until configure is answered', async () => {
    const { supervisor, current } = setup()
    supervisor.start()
    current().ready()
    const power = supervisor.request('power', { on: true, target: { all: true } })
    await flush()
    expect(current().lastRequest('power')).toBeUndefined()
    current().respond(current().lastRequest('configure')!.id, sampleState())
    await flush()
    const req = current().lastRequest('power')!
    current().respond(req.id, sampleState())
    await expect(power).resolves.toEqual(sampleState())
  })

  it('configures again after every restart', async () => {
    const { supervisor, current } = setup()
    supervisor.start()
    current().ready()
    current().exit(1)
    await vi.advanceTimersByTimeAsync(1000)
    current().ready()
    expect(current().lastRequest('configure')!.params).toEqual(config)
  })

  it('reconfigure sends the current strips while ready', async () => {
    const { supervisor, current } = setup()
    supervisor.start()
    supervisor.reconfigure() // not ready yet: nothing to send to
    expect(current().lastRequest('configure')).toBeUndefined()
    current().ready()
    current().respond(current().lastRequest('configure')!.id, sampleState())
    await flush()
    supervisor.reconfigure()
    await flush()
    expect(current().requests.filter((r) => r.cmd === 'configure')).toHaveLength(2)
  })

  it('rejects requests while starting', async () => {
    const { supervisor } = setup()
    supervisor.start()
    await expect(supervisor.request('power', { on: true, target: { all: true } })).rejects.toMatchObject({ code: 'service_unavailable' })
  })

  it('marks a wrong protocol version as failed and never restarts', async () => {
    const { supervisor, children, current } = setup()
    supervisor.start()
    current().ready(1)
    expect(supervisor.status).toMatchObject({ kind: 'failed' })
    expect(current().killed).toBe(true)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(children).toHaveLength(1)
  })
})

describe('Supervisor crash recovery', () => {
  it('restarts with delays 1, 2, 4 ... capped at 30 s', async () => {
    const { supervisor, children, current, statuses } = setup()
    supervisor.start()
    const delays: number[] = []
    for (let i = 0; i < 7; i++) {
      current().exit(1)
      const status = statuses[statuses.length - 1]
      expect(status.kind).toBe('restarting')
      if (status.kind === 'restarting') delays.push(status.retryInMs)
      await vi.advanceTimersByTimeAsync(delays[delays.length - 1])
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000])
    expect(children).toHaveLength(8)
  })

  it('resets the delay after 60 s of healthy running', async () => {
    const { supervisor, current, statuses } = setup()
    supervisor.start()
    current().exit(1)
    await vi.advanceTimersByTimeAsync(1000)
    current().exit(1) // second quick crash: 2 s
    expect(statuses.at(-1)).toMatchObject({ retryInMs: 2000 })
    await vi.advanceTimersByTimeAsync(2000)
    current().ready()
    await vi.advanceTimersByTimeAsync(60_000)
    current().exit(1)
    expect(statuses.at(-1)).toMatchObject({ retryInMs: 1000 })
  })

  it('includes the last stderr line in the error', () => {
    const { supervisor, current } = setup()
    supervisor.start()
    current().stderrLine('ModuleNotFoundError: No module named bleak')
    current().exit(1)
    expect(supervisor.status).toMatchObject({
      kind: 'restarting',
      error: 'exit code 1: ModuleNotFoundError: No module named bleak',
    })
  })

  it('treats a spawn that throws like a crash', () => {
    const { supervisor } = setup({ spawnThrows: true })
    supervisor.start()
    expect(supervisor.status).toMatchObject({ kind: 'restarting', error: 'python not found' })
  })
})

describe('Supervisor stop', () => {
  it('sends shutdown, closes stdin and waits for exit without killing', async () => {
    const { supervisor, current } = setup()
    supervisor.start()
    current().ready()
    const child = current()
    const stopped = supervisor.stop()
    expect(child.lastRequest('shutdown')).toBeDefined()
    expect(child.stdinEnded).toBe(true)
    child.exit(0)
    await stopped
    expect(child.killed).toBe(false)
    expect(supervisor.status.kind).toBe('stopped')
  })

  it('kills the process after 3 s if it does not exit', async () => {
    const { supervisor, current } = setup()
    supervisor.start()
    current().ready()
    const child = current()
    const stopped = supervisor.stop()
    await vi.advanceTimersByTimeAsync(3000)
    await stopped
    expect(child.killed).toBe(true)
  })

  it('does not restart after stop', async () => {
    const { supervisor, children } = setup()
    supervisor.start()
    const stopped = supervisor.stop()
    children[0].exit(0)
    await stopped
    await vi.advanceTimersByTimeAsync(60_000)
    expect(children).toHaveLength(1)
  })

  it('cancels a pending restart', async () => {
    const { supervisor, children, current } = setup()
    supervisor.start()
    current().exit(1)
    await supervisor.stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(children).toHaveLength(1)
  })

  it('never kills during Windows session end', async () => {
    const { supervisor, current } = setup()
    supervisor.start()
    current().ready()
    const child = current()
    await supervisor.stop({ sessionEnding: true })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(child.stdinEnded).toBe(true)
    expect(child.killed).toBe(false)
  })
})

describe('Supervisor during Windows session end', () => {
  it('does not restart a service that dies after restarts were paused', async () => {
    const { supervisor, children, current } = setup()
    supervisor.start()
    current().ready()
    supervisor.pauseRestarts()
    current().exit(0x40010004) // terminated by Windows
    await vi.advanceTimersByTimeAsync(60_000)
    expect(children).toHaveLength(1)
    expect(supervisor.status.kind).toBe('stopped')
  })

  it('cancels a restart scheduled just before the pause', async () => {
    const { supervisor, children, current } = setup()
    supervisor.start()
    current().exit(1) // the service died a moment before the app heard about the shutdown
    supervisor.pauseRestarts()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(children).toHaveLength(1)
  })

  it('starts the service again when the session did not end after all', async () => {
    const { supervisor, children, current } = setup()
    supervisor.start()
    supervisor.pauseRestarts()
    current().exit(1)
    supervisor.resumeRestarts()
    expect(children).toHaveLength(2)
    expect(supervisor.status.kind).toBe('starting')
  })

  it('resume does nothing while the service is still running', () => {
    const { supervisor, children, current } = setup()
    supervisor.start()
    current().ready()
    supervisor.pauseRestarts()
    supervisor.resumeRestarts()
    expect(children).toHaveLength(1)
    expect(supervisor.status.kind).toBe('ready')
  })
})

describe('Supervisor when Windows terminates the service', () => {
  it.each([0x40010004, 0xc000013a])('waits 60 s before restarting after exit code %i', async (code) => {
    const { supervisor, children, current } = setup()
    supervisor.start()
    current().ready()
    current().exit(code)
    expect(supervisor.status).toMatchObject({ kind: 'restarting', retryInMs: 60_000, reason: 'terminated_by_windows' })
    await vi.advanceTimersByTimeAsync(59_000)
    expect(children).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(children).toHaveLength(2)
  })

  it('does not count it as a crash for the backoff', async () => {
    const { supervisor, current, statuses } = setup()
    supervisor.start()
    current().exit(0x40010004)
    await vi.advanceTimersByTimeAsync(60_000)
    current().exit(1)
    expect(statuses.at(-1)).toMatchObject({ retryInMs: 1000 })
  })
})
