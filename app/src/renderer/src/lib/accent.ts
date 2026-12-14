import { isHexColor, onAccentColor } from '@shared/appearance'

/**
 * Paint the page with an accent: `--accent` for highlights and
 * `--on-accent` for text and marks on top of it. Everything else in
 * styles.css derives from these two.
 */
export function applyAccent(hex: string, root: HTMLElement = document.documentElement): void {
  if (!isHexColor(hex)) return
  root.style.setProperty('--accent', hex)
  root.style.setProperty('--on-accent', onAccentColor(hex))
}

/**
 * Keep this page in step with the appearance: the accent from the page
 * query at once (so the first frame is right), then every broadcast.
 * The theme needs nothing here: the main process sets it for Chromium,
 * and `prefers-color-scheme` in the CSS follows.
 */
export function followAppearance(search: string): void {
  const fromQuery = new URLSearchParams(search).get('accent')
  if (fromQuery) applyAccent(fromQuery)
  let gotEvent = false
  window.led.onAppearance((info) => {
    gotEvent = true
    applyAccent(info.resolvedAccent)
  })
  // The accent may have changed between building the URL and now.
  window.led.getAppearance().then(
    (info) => !gotEvent && applyAccent(info.resolvedAccent),
    () => {},
  )
}

export interface AccentPreset {
  id: 'violet' | 'blue' | 'cyan' | 'teal' | 'green' | 'orange' | 'red' | 'pink'
  hex: string
}

/**
 * The preset swatches. Only the hex is saved, so this list may change later.
 * Each is dark enough for white text on it (it wins the contrast check in
 * onAccentColor) and still stands out on the dark theme's cards.
 */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'violet', hex: '#6c5ce7' },
  { id: 'blue', hex: '#2a74d6' },
  { id: 'cyan', hex: '#0b84a5' },
  { id: 'teal', hex: '#0d8577' },
  { id: 'green', hex: '#24884a' },
  { id: 'orange', hex: '#c95c14' },
  { id: 'red', hex: '#d83a50' },
  { id: 'pink', hex: '#c43b91' },
]
