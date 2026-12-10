# Design

## Context

All window text is hard-coded Ukrainian inside the React components and in `lib/status.ts`. App settings live in `settings.json`, owned by the main process (`SettingsStore`). One status string is produced in the main process in Ukrainian: the "terminated by Windows" restart reason in `supervisor.ts`. The next change adds a tray menu, which is built in the main process, not in React.

## Goals / Non-Goals

**Goals:**
- Every piece of text the user reads in the window comes from a dictionary, in Ukrainian or English.
- A forgotten translation is a build error, not a blank label.
- The main process knows the current language (the tray will need it).

**Non-Goals:**
- Translating logs or messages that come from Python.
- Plural rules, date or number formatting: the window shows none that need them.

## Decisions

### 1. Own typed dictionaries, no i18n library

A `Messages` interface lists every text. `uk.ts` and `en.ts` are each typed as `Messages`, so a missing or misspelled key fails `tsc`. Texts with values are functions, e.g. `choose: (name) => \`Вибрати ${name}\``.

Alternative: i18next / react-intl. About 40 strings, no plurals, two languages: a library adds a dependency, a loading step and string keys that the compiler cannot check. The dictionaries can be moved to a library later without touching the components' structure much.

### 2. The main process owns the setting and the choice

`settings.json` gets `language: "auto" | "uk" | "en"` (default `auto`, anything invalid becomes `auto`). The main process resolves it to `uk` or `en`:

- a fixed choice is used as is;
- `auto` takes `app.getPreferredSystemLanguages()` (the Windows display-language list, in order) and picks the first entry whose base language (`uk-UA` → `uk`) the app supports; English if none.

`auto` is resolved on every start, not saved on the first one: if the user changes the Windows language and never touched the selector, the app follows.

Alternative: decide in the renderer with `navigator.languages`. That list is Chromium's Accept-Language, which Electron derives from the system locale but which is not the full Windows list, and the tray menu (main process) would need its own copy of the logic.

### 3. "First supported language", not "Ukrainian anywhere in the list"

With the list `en-US, uk-UA` the user put English first, so the app uses English. With `ru-RU, uk-UA` Russian is unsupported and skipped, so Ukrainian wins. The rule also works unchanged if a third language is added.

### 4. Two IPC calls, no event

`getLanguage()` and `setLanguage(setting)` both return `{ setting, resolved }`. Only the window changes the language, so it updates its own state from the reply; no broadcast is needed yet. The tray change can add an event if the tray needs to change the language too.

### 5. The window renders after the language is known

`App` is wrapped in an `I18nProvider` that asks for the language first and renders nothing until the reply comes (a local IPC call, a few milliseconds). This avoids a flash of the wrong language. If the call fails, English is used. The provider sets `<html lang>` to the current language, so screen readers pronounce the text correctly.

### 6. Reason codes instead of translated text from the main process

The restart status for "Windows terminated the service" gets `reason: 'terminated_by_windows'` and an English technical `error`. The window shows a translated sentence for a known reason and the raw `error` otherwise. Error codes (`not_connected`, `timeout`, …) were already translated in the window; that table moves into the dictionaries.

### 7. Selector

A native `<select>` in its own card, labelled "Мова" / "Language". Options are written in their own language (`Українська`, `English`), so a user who landed in the wrong language can still find theirs. The "system default" option is translated and names what it resolves to, e.g. "Як у системі (Українська)".

## Risks / Trade-offs

- [A component keeps a hard-coded string] → tests render the app in English and check that the main texts are English; a review pass with `grep` for Cyrillic in `components/`.
- [`getPreferredSystemLanguages` returns an empty list on some system] → treated as "none supported", so English.
- [Changing the Windows language while the app runs is not noticed] → acceptable; it applies on the next start.
