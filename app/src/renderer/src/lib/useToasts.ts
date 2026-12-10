import { useCallback, useEffect, useRef, useState } from 'react'

export interface Toast {
  id: number
  text: string
}

/** Short messages that disappear on their own after `ttlMs`. */
export function useToasts(ttlMs = 4000) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const show = useCallback(
    (text: string) => {
      const id = nextId.current++
      // The same message twice in a row (e.g. while dragging) is shown once.
      setToasts((list) => (list.some((t) => t.text === text) ? list : [...list, { id, text }]))
      const timer = setTimeout(() => {
        timers.current.delete(timer)
        setToasts((list) => list.filter((t) => t.id !== id))
      }, ttlMs)
      timers.current.add(timer)
    },
    [ttlMs],
  )

  return { toasts, show }
}
