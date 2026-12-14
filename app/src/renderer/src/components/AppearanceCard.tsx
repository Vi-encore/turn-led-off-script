import { useCallback, useEffect, useRef, useState } from 'react'
import { HexColorPicker } from 'react-colorful'
import type { AccentSetting, AppearanceInfo, AppearancePatch, ThemeSetting } from '@shared/appearance'
import { THEME_SETTINGS } from '@shared/appearance'
import { useI18n } from '../i18n/I18nProvider'
import { ACCENT_PRESETS, applyAccent } from '../lib/accent'

/** How long the custom picker must rest before the color is saved. */
export const SAVE_DELAY_MS = 300

interface Props {
  onError(error: unknown): void
}

/**
 * Theme and accent color. A change is shown in this window at once; the
 * main process saves it, applies the theme and tells the other window.
 * A drag in the custom picker is previewed here on every move and saved
 * once it settles: one settings write per drag, not dozens a second.
 */
export function AppearanceCard({ onError }: Props) {
  const { t } = useI18n()
  const [info, setInfo] = useState<AppearanceInfo | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  // The color under the picker while it is dragged, ahead of the saved one.
  const [draft, setDraft] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<string | null>(null)

  useEffect(() => {
    let live = true
    const off = window.led.onAppearance((i) => live && setInfo(i))
    window.led.getAppearance().then((i) => live && setInfo((cur) => cur ?? i), onError)
    return () => {
      live = false
      off()
    }
  }, [onError])

  const save = useCallback(
    async (patch: AppearancePatch) => {
      try {
        setInfo(await window.led.setAppearance(patch))
      } catch (e) {
        onError(e)
        // Back to what is really saved.
        const real = await window.led.getAppearance().catch(() => null)
        if (real) {
          setInfo(real)
          applyAccent(real.resolvedAccent)
        }
      }
    },
    [onError],
  )

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const hex = pending.current
    pending.current = null
    if (hex) void save({ accent: hex as AccentSetting }).finally(() => setDraft(null))
  }, [save])

  // Leaving the page mid-drag still saves the last color.
  useEffect(() => flush, [flush])

  if (!info) return null

  const pickAccent = (accent: AccentSetting, preview: string) => {
    flush()
    setPickerOpen(false)
    applyAccent(preview)
    void save({ accent })
  }

  const dragCustom = (hex: string) => {
    setDraft(hex)
    applyAccent(hex)
    pending.current = hex
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }

  const isPreset = ACCENT_PRESETS.some((p) => p.hex === info.accent)
  const customSelected = info.accent !== 'system' && !isPreset
  const customColor = draft ?? (customSelected ? info.accent : info.resolvedAccent)

  return (
    <section className="card">
      <span className="label">{t.appearance.title}</span>

      <div className="row">
        <label htmlFor="theme">{t.appearance.theme}</label>
        <select
          id="theme"
          className="select"
          value={info.theme}
          onChange={(e) => void save({ theme: e.target.value as ThemeSetting })}
        >
          {THEME_SETTINGS.map((theme) => (
            <option key={theme} value={theme}>
              {t.appearance.themes[theme]}
            </option>
          ))}
        </select>
      </div>

      <div className="stack-tight">
        <span id="accent-label">{t.appearance.accent}</span>
        <div className="accent-swatches" role="radiogroup" aria-labelledby="accent-label">
          <button
            type="button"
            role="radio"
            aria-checked={info.accent === 'system'}
            className="accent-system"
            disabled={info.systemAccent === null}
            title={info.systemAccent === null ? t.appearance.windowsAccentNone : undefined}
            onClick={() => pickAccent('system', info.systemAccent!)}
          >
            <span className="accent-dot" style={{ background: info.systemAccent ?? 'transparent' }} />
            {t.appearance.windowsAccent}
          </button>
          {ACCENT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={info.accent === p.hex}
              aria-label={t.appearance.presets[p.id]}
              title={t.appearance.presets[p.id]}
              className="accent-swatch"
              style={{ background: p.hex }}
              onClick={() => pickAccent(p.hex as AccentSetting, p.hex)}
            />
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={customSelected}
            aria-expanded={pickerOpen}
            aria-label={t.appearance.custom}
            title={t.appearance.custom}
            className="accent-swatch accent-custom"
            style={customSelected ? { background: customColor } : undefined}
            onClick={() => setPickerOpen((open) => !open)}
          />
        </div>
        {info.systemAccent === null && <div className="hint">{t.appearance.windowsAccentNone}</div>}
      </div>

      {pickerOpen && (
        <div className="picker" aria-label={t.appearance.custom}>
          <HexColorPicker color={customColor} onChange={dragCustom} />
        </div>
      )}
    </section>
  )
}
