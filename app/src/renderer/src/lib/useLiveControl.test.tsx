// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLiveControl } from './useLiveControl'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useLiveControl', () => {
  it('shows the local value during a drag, ignoring older remote values', () => {
    const send = vi.fn(async () => {})
    const { result, rerender } = renderHook(({ remote }) => useLiveControl(remote, send), {
      initialProps: { remote: 100 },
    })
    act(() => result.current[1](40))
    rerender({ remote: 90 }) // a stale state event arrives mid-drag
    expect(result.current[0]).toBe(40)
  })

  it('returns to the remote value after the hold time', () => {
    const send = vi.fn(async () => {})
    const { result, rerender } = renderHook(({ remote }) => useLiveControl(remote, send, { holdMs: 500 }), {
      initialProps: { remote: 100 },
    })
    act(() => result.current[1](20))
    rerender({ remote: 20 })
    act(() => vi.advanceTimersByTime(500))
    expect(result.current[0]).toBe(20)
    rerender({ remote: 75 }) // e.g. changed from somewhere else later
    expect(result.current[0]).toBe(75)
  })

  it('sends the final value of a drag', () => {
    const send = vi.fn(async (_v: number) => {})
    const { result } = renderHook(() => useLiveControl<number>(100, send, { throttleMs: 60 }))
    act(() => {
      for (let v = 100; v >= 20; v -= 10) {
        result.current[1](v)
        vi.advanceTimersByTime(10)
      }
    })
    act(() => vi.advanceTimersByTime(100))
    expect(send.mock.calls.at(-1)?.[0]).toBe(20)
    expect(send.mock.calls.length).toBeLessThan(9)
  })

  it('reports errors and shows the remote value again', async () => {
    const onError = vi.fn()
    const send = vi.fn(async () => {
      throw new Error('nope')
    })
    const { result } = renderHook(() => useLiveControl(100, send, { onError }))
    await act(async () => result.current[1](10))
    expect(onError).toHaveBeenCalled()
    expect(result.current[0]).toBe(100)
  })
})
