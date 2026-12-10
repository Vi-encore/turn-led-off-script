# Proposal

## Why

The app controls exactly one strip: one address in the settings, one connection in the service, one set of controls in the window and the tray. The user plans to add more strips to the room, wants to control them both together and one by one, and wants to release a strip from the PC for a while (so a phone can connect to it) without forgetting it. The packaged `.exe` comes next, so the settings and protocol format should change now, before there is an installed version to migrate.

## What Changes

- **Several strips.** The user adds strips from a dialog that lists nearby devices with signal strength, can make a strip blink to tell it apart from a neighbor's, and gives it a name. Strips can be renamed and removed. With one strip (the default) the window and the tray look as they do today.
- **Groups.** The user can create, rename and delete groups and put each strip in one group or none. A group has one power state, one Night Light setting, one "turn off with the PC" setting and one connection switch. Color and brightness set on the group go to every strip in it; afterwards any strip can be adjusted on its own, and the group then shows its color as "mixed". A group can be split for a while: its strips keep their state and are controlled one by one until the group is joined again. Deleting a group leaves its strips as they are, ungrouped.
- **Per-strip memory.** The service remembers color and brightness for every strip separately.
- **Night Light per group or strip.** A checkbox on every group and every ungrouped strip decides whether Night Light turns it on and off; off by default for new ones. The existing strip keeps the current sync setting.
- **"Turn off with the PC" per group or strip.** On by default. Shutdown and sleep turn off only what has it checked.
- **Manual connect/disconnect.** Every strip (and every group, for all its strips) has a "connected" switch. A disconnected strip is released by the PC and stays released, also after a restart, until the user connects it again. Night Light and "turn off with the PC" do not act on it, and the window says so.
- **Window.** One tab per group and per ungrouped strip. A "My strips" section manages strips, groups and the checkboxes.
- **Tray.** Left click opens a list of groups and ungrouped strips, each with its status, color, power and a way to expand its controls. The icon is filled while any strip is on, takes the strips' color when they share one (white when they differ), fades when no strip is connected, and shows a dot when some strip is unreachable. The menu turns everything on or off.
- **BREAKING (internal):** service protocol version 2. Commands take an optional `target` (a strip or a group); the app sends the strip and group configuration to the service. The app's `settings.json` replaces `address` and `nightLightSync` with lists of strips and groups, migrated automatically. No external client depends on protocol v1.
- Out of scope: automatic connect-on-demand, groups inside groups, more than one group per strip, the packaged `.exe`.

## Capabilities

### New Capabilities

- `strip-groups`: groups of strips — membership, shared power, group color with per-strip adjustments, splitting and joining, deleting.

### Modified Capabilities

- `led-control`: several strips at once, each with its own connection, state and remembered color/brightness; manual connect/disconnect; blinking to identify a strip.
- `device-discovery`: "Selecting the strip" becomes adding, renaming and removing strips.
- `night-light-sync`: the sync setting moves from one global switch to each group and ungrouped strip, off by default.
- `power-events`: shutdown and sleep turn off only groups and strips with "turn off with the PC", and skip disconnected ones; waking turns on only those with Night Light.
- `service-protocol`: protocol version 2 — targets, the configuration command, per-strip state in events, startup configuration.
- `service-host`: the app passes the strip and group configuration to the service and expects protocol 2.
- `control-window`: tabs per group and strip, "My strips" management, the add-strip dialog, per-target controls and statuses.
- `tray`: the list panel, the combined icon and the menu for several strips.

## Impact

- `service/`: `app.py` (a set of strips and groups instead of one `LedConnection`), `led.py` (manual disconnect, blink), `state_store.py` (per-strip state), `protocol.py` (v2), `__main__.py` (configuration file argument), night-light and power-event handling per target.
- `app/src/main/`: `settings.ts` (new format and migration), `serviceProcess.ts`/`supervisor.ts` (startup configuration, protocol 2), `ipc.ts`, `tray*.ts`, `index.ts`.
- `app/src/shared/api.ts`, preload, `app/src/renderer/` (tabs, "My strips", add dialog, popup list, i18n texts in uk and en).
- Tests on both sides, `docs/service/walkthrough.md`, `docs/app/walkthrough.md`, README.
