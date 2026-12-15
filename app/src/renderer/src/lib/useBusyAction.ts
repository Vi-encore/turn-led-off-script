import { useCallback, useState } from 'react'

export interface BusyAction<K> {
  /** An action is running. */
  busy: boolean
  /** Which action is running (the `key` given to `run`), or null. */
  busyKey: K | null
  /** Run `action`; while it runs `busy` is true; a failure goes to `onError`. */
  run(action: () => Promise<unknown>, key?: K): Promise<void>
}

/**
 * The state behind a button that calls the main process: disabled while its
 * request is in flight, an error shown as a toast, enabled again either way.
 * `key` tells apart several buttons that share one action (the "Blink"
 * button of each strip).
 */
export function useBusyAction<K = true>(onError: (error: unknown) => void): BusyAction<K> {
  const [busyKey, setBusyKey] = useState<K | null>(null)
  const run = useCallback(
    async (action: () => Promise<unknown>, key?: K) => {
      setBusyKey(key ?? (true as K))
      try {
        await action()
      } catch (e) {
        onError(e)
      } finally {
        setBusyKey(null)
      }
    },
    [onError],
  )
  return { busy: busyKey !== null, busyKey, run }
}
