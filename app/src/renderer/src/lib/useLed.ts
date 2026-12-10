import { useEffect, useState } from 'react'
import type { ServiceStatus } from '@shared/api'
import type { LedState } from '@shared/protocol'

/**
 * Live view of the service: its health and the strip state.
 *
 * Subscribe first, then ask for the current values: an event that arrives
 * in between is not lost, and the fetched values only fill in what no event
 * has provided yet.
 */
export function useLed(): { service: ServiceStatus; state: LedState | null } {
  const [service, setService] = useState<ServiceStatus>({ kind: 'starting' })
  const [state, setState] = useState<LedState | null>(null)

  useEffect(() => {
    let gotStatus = false
    let gotState = false
    const offStatus = window.led.onServiceStatus((s) => {
      gotStatus = true
      setService(s)
    })
    const offState = window.led.onState((s) => {
      gotState = true
      setState(s)
    })
    void window.led.getServiceStatus().then((s) => !gotStatus && setService(s))
    void window.led.getState().then((s) => !gotState && s && setState(s))
    return () => {
      offStatus()
      offState()
    }
  }, [])

  return { service, state }
}
