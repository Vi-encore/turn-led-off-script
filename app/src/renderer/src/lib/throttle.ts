/**
 * Call `fn` at most once every `ms`, always including the last call.
 *
 * While the user drags a slider, input events fire ~60 times a second.
 * Sending every one would queue dozens of requests; sending only on release
 * would make the strip lag behind. Throttling sends a steady stream, and the
 * trailing call guarantees the strip ends on the exact value where the drag
 * stopped.
 */
export function throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let last = -Infinity
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: A | null = null

  const run = () => {
    timer = null
    last = Date.now()
    const args = pending!
    pending = null
    fn(...args)
  }

  const throttled = (...args: A) => {
    pending = args
    if (timer) return
    const wait = last + ms - Date.now()
    if (wait <= 0) run()
    else timer = setTimeout(run, wait)
  }
  throttled.cancel = () => {
    if (timer) clearTimeout(timer)
    timer = null
    pending = null
  }
  return throttled
}
