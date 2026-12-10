# Proposal

## Why

The window speaks only Ukrainian. The app should also be usable by people who do not read Ukrainian, and it should pick the right language by itself, without a setup step. The tray menu is the next change, so languages come first: the tray can then be bilingual from the start.

## What Changes

- The window text exists in two languages: Ukrainian and English.
- A new app setting, `language`: `auto` (default), `uk` or `en`.
- With `auto`, the app looks at the Windows display-language list on every start: the first language in that list the app supports wins, and English is used if none is supported.
- A language selector in the window: "system default", Ukrainian, English. A choice takes effect at once, without restarting, and is remembered.
- Error codes and service statuses are translated in the window; technical details (exit codes, Python messages) are shown as they are.
- Out of scope: service logs and the app log (they stay as they are), translating Python error messages, more languages.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `control-window`: a new requirement for the interface language (automatic choice, manual choice, remembering it).

## Impact

- `app/src/shared/api.ts`: language types, two new IPC channels.
- `app/src/main/`: `settings.ts` (new field), a language resolver, `ipc.ts`, `supervisor.ts` (a reason code instead of a Ukrainian string for the "terminated by Windows" status).
- `app/src/preload/index.ts`: two new methods on `window.led`.
- `app/src/renderer/`: message dictionaries, a language context, every component's text, a new language selector.
- Docs: README, `docs/app/walkthrough.md`.
