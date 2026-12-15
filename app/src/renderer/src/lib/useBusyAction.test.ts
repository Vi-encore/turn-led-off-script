// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useBusyAction } from './useBusyAction'

describe('useBusyAction', () => {
  it('is busy while the action runs, then not', async () => {
    const onError = vi.fn()
    const { result } = renderHook(() => useBusyAction<string>(onError))
    let finish!: () => void
    let running!: Promise<void>
    act(() => {
      running = result.current.run(() => new Promise<void>((done) => (finish = done)), 'AA')
    })
    expect(result.current.busy).toBe(true)
    expect(result.current.busyKey).toBe('AA')
    await act(async () => {
      finish()
      await running
    })
    expect(result.current.busy).toBe(false)
    expect(result.current.busyKey).toBeNull()
    expect(onError).not.toHaveBeenCalled()
  })

  it('reports a failure and is no longer busy', async () => {
    const onError = vi.fn()
    const { result } = renderHook(() => useBusyAction(onError))
    const failure = { code: 'not_connected', message: 'x' }
    await act(() => result.current.run(() => Promise.reject(failure)))
    expect(onError).toHaveBeenCalledWith(failure)
    expect(result.current.busy).toBe(false)
  })
})
