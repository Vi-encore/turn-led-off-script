import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ServiceClient, ServiceError, type ClientHandlers } from './serviceClient'
import { FakeChild } from './testing/fakeChild'
import { sampleState } from './testing/samples'

function setup() {
  const child = new FakeChild()
  const handlers: ClientHandlers = {
    onReady: vi.fn(),
    onState: vi.fn(),
    onFatal: vi.fn(),
    onExit: vi.fn(),
    onStderr: vi.fn(),
    log: vi.fn(),
  }
  const client = new ServiceClient(child, handlers)
  return { child, handlers, client }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('ServiceClient handshake', () => {
  it('refuses requests before ready', async () => {
    const { client, child } = setup()
    await expect(client.request('get_state')).rejects.toMatchObject({ code: 'service_unavailable' })
    expect(child.written).toEqual([])
  })

  it('becomes ready on a v1 ready event', () => {
    const { client, child, handlers } = setup()
    child.ready()
    expect(client.ready).toBe(true)
    expect(handlers.onReady).toHaveBeenCalledOnce()
  })

  it('reports an unsupported protocol as fatal and stays unusable', async () => {
    const { client, child, handlers } = setup()
    child.ready(1)
    expect(handlers.onFatal).toHaveBeenCalledWith(expect.stringContaining('version 1'))
    expect(client.ready).toBe(false)
  })
})

describe('ServiceClient requests', () => {
  it('writes one JSON line per request with params', () => {
    const { client, child } = setup()
    child.ready()
    void client.request('power', { on: true, target: { all: true } })
    expect(child.written).toEqual(['{"id":1,"cmd":"power","params":{"on":true,"target":{"all":true}}}\n'])
  })

  it('matches out-of-order responses by id', async () => {
    const { client, child } = setup()
    child.ready()
    const scan = client.request('scan', { seconds: 5 })
    const power = client.request('power', { on: true, target: { all: true } })
    const powerId = child.lastRequest('power')!.id
    const scanId = child.lastRequest('scan')!.id
    child.respond(powerId, sampleState({ strips: [] }))
    child.respond(scanId, [])
    await expect(power).resolves.toMatchObject({ strips: [] })
    await expect(scan).resolves.toEqual([])
  })

  it('turns an error response into a ServiceError with the code', async () => {
    const { client, child } = setup()
    child.ready()
    const p = client.request('power', { on: true, target: { all: true } })
    child.fail(child.lastRequest()!.id, 'not_connected', 'Strip is not connected')
    const err = await p.catch((e) => e)
    expect(err).toBeInstanceOf(ServiceError)
    expect(err).toMatchObject({ code: 'not_connected', message: 'Strip is not connected' })
  })

  it('times out and ignores the late response', async () => {
    const { client, child, handlers } = setup()
    child.ready()
    const p = client.request('power', { on: true, target: { all: true } }, 20_000)
    const assertion = expect(p).rejects.toMatchObject({ code: 'timeout' })
    vi.advanceTimersByTime(20_000)
    await assertion
    child.respond(child.lastRequest()!.id, sampleState())
    expect(handlers.log).toHaveBeenCalledWith(expect.stringContaining('ignored response'))
  })

  it('rejects pending requests when the process exits', async () => {
    const { client, child, handlers } = setup()
    child.ready()
    const p = client.request('scan', { seconds: 5 })
    child.exit(1)
    await expect(p).rejects.toMatchObject({ code: 'service_unavailable' })
    expect(handlers.onExit).toHaveBeenCalledWith('exit code 1', 1)
    expect(client.ready).toBe(false)
  })

  it('treats a spawn error as an exit, once', () => {
    const { child, handlers } = setup()
    child.emit('error', new Error('spawn python.exe ENOENT'))
    child.exit(-2)
    expect(handlers.onExit).toHaveBeenCalledOnce()
    expect(handlers.onExit).toHaveBeenCalledWith('spawn python.exe ENOENT', null)
  })
})

describe('ServiceClient output handling', () => {
  it('forwards state events', () => {
    const { child, handlers } = setup()
    child.ready()
    child.send({ event: 'state', data: sampleState({ strips: [] }) })
    expect(handlers.onState).toHaveBeenCalledWith(expect.objectContaining({ strips: [] }))
  })

  it('logs and skips garbage lines, then keeps working', () => {
    const { child, handlers } = setup()
    child.sendLine('Traceback (most recent call last):')
    child.ready()
    expect(handlers.log).toHaveBeenCalledWith(expect.stringContaining('Traceback'))
    expect(handlers.onReady).toHaveBeenCalledOnce()
  })

  it('passes stderr lines through, never as protocol messages', () => {
    const { child, handlers } = setup()
    child.stderrLine('{"event": "ready", "data": {"protocol": 1}}')
    expect(handlers.onStderr).toHaveBeenCalledOnce()
    expect(handlers.onReady).not.toHaveBeenCalled()
  })
})
