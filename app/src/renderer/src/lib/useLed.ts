import { useEffect, useState } from 'react'
import type { ServiceStatus } from '@shared/api'
import type { LedState } from '@shared/protocol'
import type { ScreenSyncInfo } from '@shared/screenSync'
import type { StripsSettings } from '@shared/strips'

/**
 * Live view of the service: its health and the strip state.
 *
 * Subscribe first, then ask for the current values: an event that arrives
 * in between is not lost, and the fetched values only fill in what no event
 * has provided yet.
 */
export function useLed(): {
  service: ServiceStatus
  state: LedState | null
  strips: StripsSettings | null
  screenSync: ScreenSyncInfo | null
} {
  const [service, setService] = useState<ServiceStatus>({ kind: 'starting' })
  const [state, setState] = useState<LedState | null>(null)
  const [strips, setStrips] = useState<StripsSettings | null>(null)
  const [screenSync, setScreenSync] = useState<ScreenSyncInfo | null>(null)

  useEffect(() => {
    let gotStatus = false
    let gotState = false
    let gotStrips = false
    let gotScreenSync = false
    const offStatus = window.led.onServiceStatus((s) => {
      gotStatus = true
      setService(s)
    })
    const offState = window.led.onState((s) => {
      gotState = true
      setState(s)
    })
    const offStrips = window.led.onStrips((s) => {
      gotStrips = true
      setStrips(s)
    })
    const offScreenSync = window.led.onScreenSync((s) => {
      gotScreenSync = true
      setScreenSync(s)
    })
    void window.led.getScreenSync().then((s) => !gotScreenSync && setScreenSync(s))
    void window.led.getStrips().then((s) => !gotStrips && setStrips(s))
    void window.led.getServiceStatus().then((s) => !gotStatus && setService(s))
    void window.led.getState().then((s) => !gotState && s && setState(s))
    return () => {
      offStatus()
      offState()
      offStrips()
      offScreenSync()
    }
  }, [])

  return { service, state, strips, screenSync }
}
