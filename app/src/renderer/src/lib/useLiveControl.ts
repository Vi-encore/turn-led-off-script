import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { throttle } from './throttle'

export interface LiveControlOptions {
  throttleMs?: number
  /** How long after the last change the control keeps showing its own value. */
  holdMs?: number
  onError?(error: unknown): void
}

/**
 * A control (color picker, slider) that sends its value live while the user
 * drags it.
 *
 * During a drag the control shows its own local value, not the one from the
 * service: responses and `state` events for older values are still arriving,
 * and applying them would make the handle jump backwards. Shortly after the
 * drag ends the control goes back to showing the service's value, which by
 * then is the final one.
 */
export function useLiveControl<T>(
  remote: T,
  send: (value: T) => Promise<unknown>,
  { throttleMs = 60, holdMs = 500, onError }: LiveControlOptions = {},
): [T, (value: T) => void] {
  const [local, setLocal] = useState<{ value: T } | null>(null)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sendRef = useRef(send)
  const onErrorRef = useRef(onError)
  sendRef.current = send
  onErrorRef.current = onError

  const throttledSend = useMemo(
    () =>
      throttle((value: T) => {
        sendRef.current(value).catch((e) => {
          onErrorRef.current?.(e)
          setLocal(null) // show the real value again
        })
      }, throttleMs),
    [throttleMs],
  )

  useEffect(
    () => () => {
      throttledSend.cancel()
      if (holdTimer.current) clearTimeout(holdTimer.current)
    },
    [throttledSend],
  )

  const change = useCallback(
    (value: T) => {
      setLocal({ value })
      throttledSend(value)
      if (holdTimer.current) clearTimeout(holdTimer.current)
      holdTimer.current = setTimeout(() => setLocal(null), holdMs)
    },
    [throttledSend, holdMs],
  )

  return [local ? local.value : remote, change]
}
