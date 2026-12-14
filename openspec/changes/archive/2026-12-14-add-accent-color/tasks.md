# Tasks

## 1. Shared types and settings

- [x] 1.1 Add `ThemeSetting`, `AccentSetting`, `AppearanceInfo`, the `getAppearance` / `setAppearance` / `onAppearance` methods and their channels to `app/src/shared/api.ts`; verify with `npm run typecheck`
- [x] 1.2 Add `theme` and `accent` to `AppSettings` with defaults `'system'` and `'#6c5ce7'`, sanitized in `sanitize()` (accent lower-cased, invalid values fall back); verify with new cases in `settings.test.ts`: defaults for a file without the fields, invalid values replaced, strips and language kept
- [x] 1.3 Add a pure `parseWindowsAccent('rrggbbaa') -> '#rrggbb' | null` and `resolveAccent(setting, systemAccent)` (falls back to the default violet); verify with unit tests, including an empty or malformed Windows value

## 2. Main process

- [x] 2.1 Add `getAppearance` / `setAppearance` handlers in `ipc.ts` with input checks, saving the settings and calling an `onAppearanceChanged` hook; verify with `ipc.test.ts` cases for a valid patch, a bad theme and a bad hex
- [x] 2.2 In `index.ts`: set `nativeTheme.themeSource` from the settings before creating windows and on every change; read the Windows accent with `systemPreferences.getAccentColor()`; on `accent-color-changed`, `nativeTheme` `updated` and window show, re-read it and broadcast when the resolved info changed; verify with `npm run typecheck` and by switching the Windows accent while `npm run dev` runs (scratch user data dir)
- [x] 2.3 Pass the resolved accent in the page query from `loadView`; expose the three methods in the preload; verify the preload exposes only these new members (`npm test`)
- [x] 2.4 Check that the tray outline still follows the taskbar when the app theme is light on a dark taskbar (and the reverse); if `themeSource` leaks into `shouldUseDarkColorsForSystemIntegratedUI`, read the taskbar mode from the registry instead and cover that with a test

## 3. Renderer

- [x] 3.1 Add a pure `onAccentColor(hex)` (white or dark ink by WCAG contrast) with tests for a pale yellow, a dark blue and the default violet
- [x] 3.2 Apply `--accent` and `--on-accent` from the page query in `main.tsx` before the first render, and from `onAppearance` afterwards; replace the fixed `#fff` on accent backgrounds in `styles.css` with `var(--on-accent)` and declare its default; verify both windows open with the saved accent and no violet flash
- [x] 3.3 Build the "Appearance" card (theme select, Windows swatch, 8 presets, custom swatch with `HexColorPicker`, local preview and 300 ms debounced save) and add it to the main window; verify with a component test: picking a preset calls `setAppearance` with its hex, the selected swatch is marked, dragging calls `setAppearance` once after it settles
- [x] 3.4 Add uk and en texts for the card; verify with `messages.test.ts` (both languages have the same keys)
- [x] 3.5 Tune the preset hex values so switches and the selected tab read well in both themes; verify by eye in `npm run dev` with light and dark theme

## 4. Docs

- [x] 4.1 Add a "Theme and accent color" part to `docs/app/walkthrough.md` explaining `themeSource`, the Windows accent API and events, the CSS variables and the no-flash query, and why the tray outline stays neutral; verify the section matches the code
- [x] 4.2 Mention the theme and accent settings in README; verify the wording matches the UI texts

## 5. Integration checks

- [x] 5.1 Run `npm test`, `npm run typecheck` and `openspec validate --specs --strict`; all pass
- [x] 5.2 In `npm run dev` with a scratch `--user-data-dir`: walk through every scenario of the control-window and tray deltas (light/dark/system, preset, custom drag, Windows accent change, restart keeps settings, tray panel follows, tray outline unchanged)

## Workflow follow-up

- The author builds with `npm run dist` and installs the new installer to get the change in the installed app.
- Archive the change after the PR is merged.
