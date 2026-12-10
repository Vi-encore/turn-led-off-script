import { useState } from 'react'
import type { ScanResult } from '@shared/protocol'

interface Props {
  address: string | null
  serviceReady: boolean
  onError(error: unknown): void
}

type ScanState = { kind: 'idle' } | { kind: 'scanning' } | { kind: 'done'; devices: ScanResult[] }

/** Likely strips first, then by signal strength (closer first). */
export function sortDevices(devices: ScanResult[]): ScanResult[] {
  return [...devices].sort(
    (a, b) => Number(b.likely_strip) - Number(a.likely_strip) || (b.rssi ?? -999) - (a.rssi ?? -999),
  )
}

export function DevicePanel({ address, serviceReady, onError }: Props) {
  const [scan, setScan] = useState<ScanState>({ kind: 'idle' })
  const [choosing, setChoosing] = useState<string | null>(null)

  const runScan = async () => {
    setScan({ kind: 'scanning' })
    try {
      setScan({ kind: 'done', devices: sortDevices(await window.led.scan(5)) })
    } catch (e) {
      onError(e)
      setScan({ kind: 'idle' })
    }
  }

  const choose = async (device: ScanResult) => {
    setChoosing(device.address)
    try {
      await window.led.setDevice(device.address)
      setScan({ kind: 'idle' })
    } catch (e) {
      onError(e)
    } finally {
      setChoosing(null)
    }
  }

  return (
    <section className="card">
      <div className="row">
        <div>
          <span className="label">Пристрій</span>
          <div className="hint mono">{address ?? 'не вибрано'}</div>
        </div>
        <button type="button" className="button" disabled={!serviceReady || scan.kind === 'scanning'} onClick={runScan}>
          {scan.kind === 'scanning' ? 'Шукаю…' : scan.kind === 'done' ? 'Шукати знову' : 'Знайти стрічку'}
        </button>
      </div>

      {scan.kind === 'done' && scan.devices.length === 0 && (
        <p className="hint">Нічого не знайдено. Перевірте, чи стрічка під’єднана до живлення, і спробуйте ще раз.</p>
      )}

      {scan.kind === 'done' && scan.devices.length > 0 && (
        <ul className="devices">
          {scan.devices.map((d) => (
            <li key={d.address} className={d.likely_strip ? 'likely' : ''}>
              <div>
                <div>{d.name || 'Без назви'}</div>
                <div className="hint mono">
                  {d.address}
                  {d.rssi !== null && ` · ${d.rssi} dBm`}
                </div>
              </div>
              {d.address === address ? (
                <span className="hint">вибрана</span>
              ) : (
                <button
                  type="button"
                  className="button"
                  disabled={choosing !== null}
                  onClick={() => choose(d)}
                  aria-label={`Вибрати ${d.name || d.address}`}
                >
                  {choosing === d.address ? '…' : 'Вибрати'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
