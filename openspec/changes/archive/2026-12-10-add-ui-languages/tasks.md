# Tasks

## 1. Main process

- [x] 1.1 Add `language` (`auto` | `uk` | `en`, default `auto`) to the settings store; verify with unit tests (default, invalid value → `auto`, saved choice survives reload)
- [x] 1.2 Write `resolveLanguage(setting, systemLanguages)`; verify with unit tests (`uk` first, `en-US` before `uk-UA`, unsupported first then `uk`, empty list, fixed choice)
- [x] 1.3 Add `getLanguage` / `setLanguage` IPC channels with argument validation and expose them in the preload; verify with IPC unit tests (invalid setting → `invalid_args`, setting saved)
- [x] 1.4 Replace the Ukrainian "terminated by Windows" status text with `reason: 'terminated_by_windows'` and an English technical error; verify the supervisor tests

## 2. Window

- [x] 2.1 Add the `Messages` interface and the `uk` / `en` dictionaries, and move every window text and the error-code table into them; verify `npm run typecheck` and that no Cyrillic remains in `components/`, `App.tsx` and `lib/status.ts`
- [x] 2.2 Add `I18nProvider` / `useI18n` (wait for the language, fallback English, `<html lang>`); verify with component tests
- [x] 2.3 Add the language selector card; verify with a test that switching to English changes the texts at once and calls `setLanguage`
- [x] 2.4 Update existing tests to the provider and add an English-rendering test; verify `npm test` passes

## 3. Docs and checks

- [x] 3.1 Update README and `docs/app/walkthrough.md` (setting, resolution rule, how to add a text or a language); verify links
- [x] 3.2 Run the app: on this PC (`uk, en-US`) the window starts in Ukrainian; switching to English and restarting keeps English; "system default" brings Ukrainian back (a non-Ukrainian system is covered by the resolver unit tests)
