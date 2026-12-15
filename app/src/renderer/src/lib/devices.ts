import type { ScanResult } from '@shared/protocol'

/** Sorts a device without an RSSI after every device with one. */
const NO_SIGNAL_DBM = -999

/** The RSSI each of the 4 bars needs, weakest first. */
const BAR_LIMITS_DBM = [-90, -80, -70, -60]

/** Likely strips first, then by signal strength (closer first). */
export function sortDevices(devices: ScanResult[]): ScanResult[] {
  return [...devices].sort(
    (a, b) => Number(b.likely_strip) - Number(a.likely_strip) || (b.rssi ?? NO_SIGNAL_DBM) - (a.rssi ?? NO_SIGNAL_DBM),
  )
}

/** 0-4 bars from RSSI: about -60 dBm and better is a strip in the same room. */
export function signalBars(rssi: number | null): number {
  if (rssi === null) return 0
  return BAR_LIMITS_DBM.filter((limit) => rssi >= limit).length
}
