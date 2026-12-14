# Design

## Context

- `styles.css` defines every color as a variable on `:root` and switches the dark values with `@media (prefers-color-scheme: dark)`. The accent is `--accent: #6c5ce7`. Text on the accent is a fixed `#fff` (`.tab-selected`, `.button.primary`).
- The main window and the tray panel load the same page (`?view=main` / `?view=popup`). The panel window is created at start and kept hidden, so it is alive to receive broadcasts.
- Both windows get `backgroundColor` from `nativeTheme.shouldUseDarkColors` to avoid a white flash.
- The tray icon picks its outline ink from `nativeTheme.shouldUseDarkColorsForSystemIntegratedUI` and redraws on `nativeTheme` `updated`.
- The language setting already shows the pattern this change copies: a value in `settings.json`, `get`/`set` IPC handlers in `ipc.ts`, an "info" object that holds both the setting and what it resolves to, and a broadcast to every window on change.

## Goals / Non-Goals

**Goals:**
- Theme and accent settings as described in the specs, applied live to both windows.
- No flash of the old accent or the wrong theme when a window opens.
- Keep `styles.css` as the single place for colors; the change only feeds it values.

**Non-Goals:**
- Separate accent tones for light and dark theme, or a full generated palette from the accent. One color is used in both themes; the existing `color-mix()` rules already derive tints from it.
- Coloring the tray icon (see the tray delta spec).
- Theming the native tray menu or the window frame; Windows draws them.

## Decisions

### 1. Theme through `nativeTheme.themeSource`

Setting `nativeTheme.themeSource` to `'system'`, `'light'` or `'dark'` makes Chromium report that value for `prefers-color-scheme` in every window, and makes `nativeTheme.shouldUseDarkColors` return it. So the existing media query, the window `backgroundColor` and any later window all follow with no change to the CSS.

Alternative: a `data-theme` attribute on `<html>` with CSS rules for it. That needs the dark values twice (media query for "system", attribute for "dark") or a script to resolve "system" in each window. `themeSource` is one line in the main process.

The main process sets `themeSource` from the settings before any window is created, and again on every change.

### 2. Settings shape: two flat fields

```ts
type ThemeSetting = 'system' | 'light' | 'dark'
type AccentSetting = 'system' | `#${string}`   // '#rrggbb', lower case
// AppSettings gains: theme: ThemeSetting; accent: AccentSetting
// defaults: theme 'system', accent '#6c5ce7'
```

Flat, like `language`. A preset is not stored as "preset N", only as its hex: the presets are a renderer list, and the UI marks a swatch selected when the hex matches. This keeps the settings valid if the preset list changes later. A custom color is any other hex. `sanitize()` keeps only valid values and falls back to the defaults, so older files load unchanged (spec: settings from an earlier version).

### 3. The Windows accent is resolved in the main process

`systemPreferences.getAccentColor()` returns the Windows accent as `rrggbbaa`. The main process turns it into `#rrggbb` (or `null` when it is empty or throws), and listens to `systemPreferences` `accent-color-changed` to broadcast again. The renderer never asks Windows itself.

IPC mirrors the language API:

```ts
interface AppearanceInfo {
  theme: ThemeSetting
  accent: AccentSetting
  /** The color to use now: the custom/preset hex, the Windows accent, or the default violet. */
  resolvedAccent: string
  /** What "as in Windows" stands for now, for its swatch; null if Windows gives none. */
  systemAccent: string | null
}
getAppearance(): Promise<AppearanceInfo>
setAppearance(patch: { theme?: ThemeSetting; accent?: AccentSetting }): Promise<AppearanceInfo>
onAppearance(listener): () => void
```

The handler validates the patch (theme in the list, accent `'system'` or `/^#[0-9a-f]{6}$/`) like the other handlers do.

### 4. The renderer writes two CSS variables

On load and on every `onAppearance`, the page sets `--accent` and `--on-accent` on `document.documentElement`. `--on-accent` is `#fff` or `#1c1c1f`, whichever has the higher WCAG contrast ratio against the accent (a small pure function with tests). `styles.css` replaces the fixed `#fff` on the accent with `var(--on-accent)`, and declares `--on-accent: #fff` next to the default `--accent` so the page is right before the script runs.

### 5. No flash on open

The theme needs nothing more: `themeSource` is set before windows exist (decision 1). For the accent, `loadView` adds the resolved accent to the page query (`?view=main&accent=%236c5ce7`), and the renderer applies it synchronously in `main.tsx` before React renders. Later changes arrive by broadcast. Alternative: `ipcRenderer.sendSync` in the preload; it blocks the renderer and adds a sync channel only for this.

### 6. Custom color: preview while dragging, save when the drag settles

Dragging the picker fires many changes per second. The card applies each value to its own page at once (decision 4), and calls `setAppearance` debounced (300 ms after the last change). So one settings write and one broadcast per drag, and the other window catches up at the end. Alternative: throttled IPC like the strip color; it would write `settings.json` several times a second for no visible gain, since the other window is usually hidden.

### 7. The card

An "Appearance" card under the language card:
- theme: a `<select>` styled like the language one;
- accent: a row of round swatches: "as in Windows" (filled with `systemAccent`, with a small Windows mark; disabled with a hint when it is `null`), the 8 presets, and a "custom" swatch that opens a `HexColorPicker` (`react-colorful`, already a dependency) under the row. The selected swatch gets a ring.

Presets (final hex values tuned during implementation for contrast in both themes): violet `#6c5ce7` (default), blue, cyan, teal, green, orange, red, pink.

## Risks / Trade-offs

- [`themeSource` might also change `shouldUseDarkColorsForSystemIntegratedUI`, so the tray outline would follow the app theme instead of the taskbar] → Check it in the running app (light theme on a dark taskbar). If it does, read the taskbar mode from the registry (`HKCU\...\Themes\Personalize\SystemUsesLightTheme`) for the tray ink instead.
- [A custom accent close to the background (very light in light theme) makes switches hard to see] → Accepted: the user chose that color. The presets are checked in both themes; the `--on-accent` rule keeps labels readable.
- [`accent-color-changed` may not fire on every Windows build] → Also re-read the accent on `nativeTheme` `updated` and when a window is shown; reading is cheap.
- [One accent for both themes can look too bright on dark] → Accepted as a non-goal; can be added later without changing the settings format.

## Migration Plan

No migration step: missing fields fall back to the defaults, which match today's look. Rollback to an older version ignores the two new fields (the old `sanitize()` drops unknown keys on the next save).
