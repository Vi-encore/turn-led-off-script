import { sameTarget, SYNC_MODES, type ScreenSyncInfo } from '@shared/screenSync'
import type { TabView } from '../lib/tabView'
import { useI18n } from '../i18n/I18nProvider'
import { useBusyAction } from '../lib/useBusyAction'
import { useLiveControl } from '../lib/useLiveControl'
import { Switch } from './Switch'

interface Props {
  view: TabView | null
  /** null until the main process has told. */
  info: ScreenSyncInfo | null
  /** At least one strip of the tab is connected. */
  controlsEnabled: boolean
  /** Also show the mode, the monitor and the white tone; the tray panel has only the switch. */
  settings?: boolean
  /** Without a card: inside a list row. */
  compact?: boolean
  onError(error: unknown): void
}

/** Whether this tab's strips follow the screen now. */
export const followsScreen = (info: ScreenSyncInfo | null, view: TabView | null) =>
  !!view && !!info?.target && sameTarget(info.target, view.target)

/**
 * The "screen color" switch of a tab. Only one strip or group can follow the
 * screen, so switching it on in another tab moves it there. The mode, the
 * monitor and the white tone belong to the app, not to the strip, and show
 * while it is on.
 */
export function ScreenSyncCard({ view, info, controlsEnabled, settings = false, compact = false, onError }: Props) {
  const { t } = useI18n()
  const { busy, run } = useBusyAction(onError)
  const on = followsScreen(info, view)
  const target = view?.target
  const [warmth, setWarmth] = useLiveControl<number>(info?.warmth ?? 0, (value) => window.led.changeScreenSync({ warmth: value }), { onError })
  const toggle = () => {
    if (on) return void run(() => window.led.setScreenSync(null))
    if (target && !('all' in target)) void run(() => window.led.setScreenSync(target))
  }

  return (
    <section className={compact ? 'compact' : 'card'}>
      <div className="row">
        <div>
          <span className="label">{t.screenSync.title}</span>
          {info?.captureFailed ? (
            <div className="hint note" role="alert">
              {t.screenSync.failed}
            </div>
          ) : (
            !compact && <div className="hint">{t.screenSync.hint}</div>
          )}
        </div>
        <Switch
          checked={on}
          label={t.screenSync.title}
          busy={busy}
          disabled={!info || !view || (!on && !controlsEnabled)}
          onToggle={toggle}
        />
      </div>

      {settings && on && info && (
        <>
          <div className="row">
            <span id="screen-mode">{t.screenSync.mode}</span>
            <div className="segments" role="radiogroup" aria-labelledby="screen-mode">
              {SYNC_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={info.mode === mode}
                  className="segment"
                  onClick={() => void window.led.changeScreenSync({ mode }).catch(onError)}
                >
                  {t.screenSync.modes[mode]}
                </button>
              ))}
            </div>
          </div>
          <div className="stack-tight">
            <label htmlFor="screen-warmth">{t.screenSync.warmth}</label>
            <input
              id="screen-warmth"
              type="range"
              min={0}
              max={100}
              step={1}
              value={warmth}
              onChange={(e) => setWarmth(Number(e.target.value))}
            />
            <div className="row hint" aria-hidden="true">
              <span>{t.screenSync.cooler}</span>
              <span>{t.screenSync.warmer}</span>
            </div>
          </div>
          {info.monitors.length > 1 && (
            <div className="row">
              <label htmlFor="screen-monitor">{t.screenSync.monitor}</label>
              <select
                id="screen-monitor"
                className="select"
                value={info.displayId ?? ''}
                onChange={(e) => void window.led.changeScreenSync({ displayId: e.target.value }).catch(onError)}
              >
                {info.monitors.map((m, i) => (
                  <option key={m.id} value={m.id}>
                    {`${i + 1}: ${m.name || `${m.width}×${m.height}`}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      )}
    </section>
  )
}
