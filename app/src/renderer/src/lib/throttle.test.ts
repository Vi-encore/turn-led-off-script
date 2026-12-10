import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { throttle } from './throttle'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('throttle', () => {
  it('sends the first call at once, then at most every ms, ending with the last value', () => {
    const fn = vi.fn()
    const t = throttle(fn, 60)
    // A 300 ms drag with an input event every 10 ms: values 0..29.
    for (let i = 0; i < 30; i++) {
      t(i)
      vi.advanceTimersByTime(10)
    }
    vi.advanceTimersByTime(100)
    const values = fn.mock.calls.map((c) => c[0])
    expect(values[0]).toBe(0)
    expect(values[values.length - 1]).toBe(29)
    expect(values.length).toBeLessThanOrEqual(7) // ~300 ms / 60 ms + first + last
    expect(values.length).toBeGreaterThanOrEqual(5)
  })

  it('cancel drops a pending trailing call', () => {
    const fn = vi.fn()
    const t = throttle(fn, 60)
    t(1)
    t(2)
    t.cancel()
    vi.advanceTimersByTime(100)
    expect(fn.mock.calls).toEqual([[1]])
  })
})
