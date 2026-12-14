/**
 * Theme and accent color: types and the pure rules both processes share.
 * The main process stores and resolves them; the window only paints.
 */

export const THEME_SETTINGS = ['system', 'light', 'dark'] as const
/** `system` follows the Windows app mode (light/dark). */
export type ThemeSetting = (typeof THEME_SETTINGS)[number]

/** `system` follows the Windows accent color; otherwise a `#rrggbb` color. */
export type AccentSetting = 'system' | `#${string}`

/** Today's violet: the accent until the user picks another one. */
export const DEFAULT_ACCENT = '#6c5ce7'

export interface AppearanceInfo {
  theme: ThemeSetting
  accent: AccentSetting
  /** The color to paint with now: the picked color, the Windows accent, or the default. */
  resolvedAccent: string
  /** What "as in Windows" stands for right now; null if Windows gives no accent. */
  systemAccent: string | null
}

export interface AppearancePatch {
  theme?: ThemeSetting
  accent?: AccentSetting
}

const HEX_RE = /^#[0-9a-f]{6}$/i

export function isHexColor(value: unknown): value is `#${string}` {
  return typeof value === 'string' && HEX_RE.test(value)
}

export function isThemeSetting(value: unknown): value is ThemeSetting {
  return (THEME_SETTINGS as readonly unknown[]).includes(value)
}

/** A valid accent setting, lower-cased, or null. */
export function parseAccentSetting(value: unknown): AccentSetting | null {
  if (value === 'system') return 'system'
  return isHexColor(value) ? (value.toLowerCase() as AccentSetting) : null
}

/**
 * Electron gives the Windows accent as `rrggbbaa` (no `#`, with alpha).
 * Returns `#rrggbb`, or null when the value is empty or malformed.
 */
export function parseWindowsAccent(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const m = /^([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(value.trim())
  return m ? `#${m[1].toLowerCase()}` : null
}

export function resolveAccent(setting: AccentSetting, systemAccent: string | null): string {
  if (setting === 'system') return systemAccent ?? DEFAULT_ACCENT
  return setting
}

/** The two inks for text and marks on an accent background. */
export const LIGHT_INK = '#ffffff'
export const DARK_INK = '#1c1c1f'

/** WCAG relative luminance of a `#rrggbb` color. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Light or dark ink, whichever contrasts more with the accent (WCAG ratio). */
export function onAccentColor(accent: string): string {
  return contrast(accent, LIGHT_INK) >= contrast(accent, DARK_INK) ? LIGHT_INK : DARK_INK
}
