# Tasks

## 1. Service: several strips

- [x] 1.1 `state_store.py`: per-strip color/brightness (`{"strips": {...}}`), old format assigned to the first configured strip, removed strips dropped on save; verify with pytest (both formats, corrupt file, removal)
- [x] 1.2 `led.py`: manual release (`released` state, no reconnecting, `not_connected` at once) and a shared connect semaphore passed in from outside; verify with pytest (release/connect again, two connections never connect at the same time)
- [x] 1.3 Strips registry: configuration model and validation (unknown group, bad address, duplicate address), applying only the difference, resolving targets (strip, joined group, all) and effective flags, group summary (`on`/`off`/`partial`, `mixed`); verify with pytest on fake connections (unchanged strip not reconnected, split group rejected as target, summary cases)
- [x] 1.4 `identify`: blink a configured strip and restore its power; blink a scanned strip over a temporary connection with a 15 s limit; verify with pytest on a fake client (order of writes, disconnect afterwards, `not_connected` on timeout)
- [x] 1.5 Protocol v2 in `protocol.py`/`app.py`: `configure`, `target` on power/color/brightness (`all` for power), `identify`, per-strip and per-group `state`, version 2 in `ready`; verify with pytest (every scenario of the service-protocol delta)
- [x] 1.6 Night Light, startup power-on, shutdown/sleep and wake per effective flags, skipping released strips, power-off to all strips in parallel within 5 s; verify with pytest (each scenario of the night-light-sync and power-events deltas)
- [x] 1.7 `__main__.py`: implicit one-strip configuration from `--address`/`.env` applied when no `configure` arrives within 2 s, remove `--no-night-light-sync`; verify with pytest and by running `python -m service` with a fake address in a terminal
- [x] 1.8 Update `docs/service/walkthrough.md` (registry, connect turns, protocol v2 messages, configuration, per-strip memory) and the README protocol examples; verify the examples by typing them into a running service with a fake address

## 2. App main process

- [x] 2.1 `settings.ts`: new format (strips, groups, flags), migration from `address`/`nightLightSync` with a one-time `settings.v1.json` copy, validation and dropping of broken entries; verify with unit tests (the user's real old file shape, empty address, unknown group reference)
- [x] 2.2 Settings operations: add/rename/remove strip, move between groups (copying group flags on leaving), create/rename/delete group, join/split, connect switches, Night Light and "turn off with the PC" checkboxes; verify with unit tests for each operation
- [x] 2.3 Service client and supervisor: expect protocol 2, send `configure` after every `ready` and after every settings change, before other commands; drop the `--no-night-light-sync` argument; verify with unit tests (order after restart) and the existing real-service test updated to protocol 2
- [x] 2.4 Shared API, preload and IPC for targets, `identify`, settings operations and the full state; verify IPC tests
- [x] 2.5 Tray icon from the service summary (fill, white for mixed colors, faded, dot), tooltip naming unreachable strips, menu with "all on/off" and the single-tab Night Light item; verify with unit tests (icon look for each case, both languages)
- [x] 2.6 Update `docs/app/walkthrough.md` (settings format and migration, configure flow, icon rules); verify links

## 3. Window and panel

- [x] 3.1 Tabs: no tabs for one strip, otherwise groups and separate strips in list order; controls act on the selected tab, group toggle shows partial; verify with component tests
- [x] 3.2 Group tab: member list with status and per-strip color/brightness, group color shows mixed; verify with component tests
- [x] 3.3 "My strips" section: strip rows (status, group selector, connection switch, blink/rename/remove), group rows (checkboxes, join/split, connection switch, rename/delete), released-strip note, "Strip N" for empty names; verify with component tests
- [x] 3.4 Add-strip dialog: scan without already added strips, signal bars, blink, name, group, add; nothing found and scan again; verify with component tests
- [x] 3.5 Tray panel: single-tab view as today, list view with expandable rows for several tabs; verify with component tests and that it fits 320×500
- [x] 3.6 Texts in uk and en for everything above; verify the i18n completeness test

## 4. Integration checks

- [x] 4.1 Isolated run with a copy of the user's settings shape and two fake addresses: migration result, tabs, groups, release and connect, no errors in app.log and service.log, no process left after quit
- [x] 4.2 With the user, on the real strip: migration keeps the strip connected with Night Light as before, blink works, release lets the phone connect and connect again works, tray icon and panel follow the strip, autostart after sign-in still connects
- [x] 4.3 Update README (several strips, groups, release) and `npm run build` for autostart; verify `npm run typecheck`, vitest and pytest all pass

## Workflow follow-up

- Archive the change once the user has checked it on the real strip.
