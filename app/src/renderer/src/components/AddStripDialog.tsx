import { useEffect, useState, type KeyboardEvent } from 'react'
import type { ScanResult } from '@shared/protocol'
import { MAX_NAME_LENGTH, type StripsSettings } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'

interface Props {
  strips: StripsSettings
  onClose(): void
  onError(error: unknown): void
}

type Step = { kind: 'scanning' } | { kind: 'list'; devices: ScanResult[] } | { kind: 'name'; devices: ScanResult[]; device: ScanResult }

/** Likely strips first, then by signal strength (closer first). */
export function sortDevices(devices: ScanResult[]): ScanResult[] {
  return [...devices].sort(
    (a, b) => Number(b.likely_strip) - Number(a.likely_strip) || (b.rssi ?? -999) - (a.rssi ?? -999),
  )
}

/** 0-4 bars from RSSI: about -60 dBm and better is a strip in the same room. */
export function signalBars(rssi: number | null): number {
  if (rssi === null) return 0
  return [-90, -80, -70, -60].filter((limit) => rssi >= limit).length
}

function SignalBars({ rssi }: { rssi: number | null }) {
  const { t } = useI18n()
  const bars = signalBars(rssi)
  return (
    <span className="signal" role="img" aria-label={t.add.signal(rssi)} title={t.add.signal(rssi)}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`bar ${i <= bars ? 'bar-on' : ''}`} style={{ height: `${i * 25}%` }} />
      ))}
    </span>
  )
}

/**
 * Scan, pick a device (blinking it tells two strips with the same name
 * apart), name it, optionally put it in a group, add.
 */
export function AddStripDialog({ strips, onClose, onError }: Props) {
  const { t } = useI18n()
  const [step, setStep] = useState<Step>({ kind: 'scanning' })
  const [blinking, setBlinking] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [group, setGroup] = useState('')
  const [adding, setAdding] = useState(false)

  const scan = async () => {
    setStep({ kind: 'scanning' })
    try {
      const found = await window.led.scan(5)
      const added = new Set(strips.strips.map((s) => s.address))
      setStep({ kind: 'list', devices: sortDevices(found.filter((d) => !added.has(d.address.toUpperCase()))) })
    } catch (e) {
      onError(e)
      setStep({ kind: 'list', devices: [] })
    }
  }

  useEffect(() => {
    void scan()
    // Scan once when the dialog opens; "search again" scans on request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const blink = async (address: string) => {
    setBlinking(address)
    try {
      await window.led.identify(address)
    } catch (e) {
      onError(e)
    } finally {
      setBlinking(null)
    }
  }

  const add = async (device: ScanResult) => {
    setAdding(true)
    try {
      await window.led.changeStrips({ op: 'addStrip', address: device.address, name, group: group || null })
      onClose()
    } catch (e) {
      onError(e)
      setAdding(false)
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    onClose()
  }
  const nextName = t.stripN(strips.strips.length + 1)

  return (
    <div className="overlay">
      <div className="dialog card" role="dialog" aria-modal="true" aria-label={t.add.title} onKeyDown={onKeyDown}>
        <div className="row">
          <span className="label">{t.add.title}</span>
          <button type="button" className="button small" onClick={onClose}>
            {t.add.close}
          </button>
        </div>

        {step.kind === 'scanning' && <p className="hint">{t.add.scanning}</p>}

        {step.kind === 'list' && (
          <>
            {step.devices.length === 0 ? (
              <p className="hint">{t.add.nothingFound}</p>
            ) : (
              <ul className="devices">
                {step.devices.map((d) => (
                  <li key={d.address} className={d.likely_strip ? 'likely' : ''}>
                    <div className="grow">
                      <div>{d.name || t.add.noName}</div>
                      <div className="hint mono">{d.address}</div>
                    </div>
                    <SignalBars rssi={d.rssi} />
                    <button
                      type="button"
                      className="button small"
                      disabled={blinking !== null}
                      aria-label={`${t.add.blink} ${d.name || d.address}`}
                      onClick={() => void blink(d.address)}
                    >
                      {blinking === d.address ? '…' : t.add.blink}
                    </button>
                    <button
                      type="button"
                      className="button small"
                      aria-label={t.add.chooseLabel(d.name || d.address)}
                      onClick={() => {
                        setName('')
                        setStep({ kind: 'name', devices: step.devices, device: d })
                      }}
                    >
                      {t.add.choose}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="button" onClick={() => void scan()}>
              {t.add.scanAgain}
            </button>
          </>
        )}

        {step.kind === 'name' && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              void add(step.device)
            }}
          >
            <div className="row">
              <div className="grow">
                <div>{step.device.name || t.add.noName}</div>
                <div className="hint mono">{step.device.address}</div>
              </div>
              <SignalBars rssi={step.device.rssi} />
            </div>
            <label className="field">
              <span>{t.add.name}</span>
              <input
                className="input"
                maxLength={MAX_NAME_LENGTH}
                placeholder={nextName}
                value={name}
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {strips.groups.length > 0 && (
              <label className="field">
                <span>{t.add.group}</span>
                <select className="select" value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">{t.strips.noGroup}</option>
                  {strips.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name || t.unnamedGroup}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="row-end">
              <button type="button" className="button" onClick={() => setStep({ kind: 'list', devices: step.devices })}>
                {t.add.back}
              </button>
              <button type="submit" className="button primary" disabled={adding}>
                {t.add.add}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
