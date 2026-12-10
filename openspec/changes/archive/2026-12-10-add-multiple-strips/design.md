# Design

## Context

See proposal.md for the motivation. Today:

- The service (`service/app.py`) owns exactly one `LedConnection` (`service/led.py`). Night Light, shutdown/sleep and the startup power-on all call `self.led`.
- `state.json` holds one color and one brightness.
- The app's `settings.json` holds one `address` and one `nightLightSync` flag, and passes them to the service as `--address` and `--no-night-light-sync`.
- The protocol is version 1; the app refuses any other version.
- The PC has one Realtek Wi-Fi/Bluetooth combo adapter. It connects poorly while Bluetooth headphones play audio, and connection attempts are slow right after sign-in.

## Goals / Non-Goals

**Goals:**
- One service process controls every strip, so Night Light, sleep and shutdown are handled once and keep working without the window.
- With one strip and no groups, the window and the tray behave exactly as today.
- Existing settings and remembered color migrate without user action.

**Non-Goals:**
- Automatic connect-on-demand (connect, send, disconnect after idle). Manual connect/disconnect covers the need for now.
- Groups inside groups, a strip in several groups.
- Syncing color with the screen, the packaged `.exe`.

## Decisions

### 1. One service, a registry of strips

The service keeps a `Strips` registry: address → `LedConnection`, plus the group definitions. Every command, Night Light change and power event goes through the registry, which resolves a target to a list of connections.

*Alternative:* one service process per strip. Rejected: every process would watch Night Light and power events separately, and several processes would compete for the one Bluetooth adapter with no way to take turns.

### 2. Connection attempts take turns

All `LedConnection`s share one asyncio semaphore around the *connect* step (scan + connect). Writes to connected strips stay independent. The Realtek adapter often fails when two connects overlap, and a strip that is slow to find should not delay commands to strips that are already connected.

### 3. Configuration comes from the app through one `configure` command

The app owns the list of strips and groups (names, membership, checkboxes, connect switch) in `settings.json`, because it already owns settings and migrates them. After every `ready` the app sends `configure` with the full configuration. The service replaces its registry:
- it connects new strips;
- it disconnects removed strips and strips switched to disconnected;
- it keeps the connections of unchanged strips.

The service performs startup actions only after the first `configure`. Startup actions are the Night Light power-on.

Without a client, `--address` / `.env` makes an implicit one-strip configuration (Night Light and "turn off with the PC" checked). If no `configure` arrives within 2 seconds of `ready`, the service applies it and runs its startup actions. This keeps `python -m service` usable from a terminal. The app sends `configure` immediately, so it never hits the timeout. The `--no-night-light-sync` flag goes away: Night Light per strip is part of the configuration.

*Alternatives:*
- A long command line. Rejected: it gets long and changes on every restart.
- Letting the service read `settings.json`. Rejected: that couples the service to the app's file format.

### 4. Effective flags are resolved by the service

The configuration has three per-strip flags: Night Light, turn off with the PC and connected. A grouped strip uses the group's values; an ungrouped strip uses its own. When a strip leaves a group (moved or the group is deleted), the app copies the group's values onto the strip first, so its behavior does not change silently.

Split groups keep the group's Night Light and "turn off with the PC" values. Only power, color and brightness become per strip while split.

### 5. Targets in protocol v2

Control commands carry `"target": {"strip": "AA:…"}` or `{"group": "<id>"}`.
- `power` additionally accepts `{"all": true}` for the tray menu.
- A group target applies to every member strip. It is accepted only while the group is joined; a split group returns `invalid_params`.
- The `state` event and `get_state` return:
  - per strip: connection, power, color, brightness;
  - per group: joined, power `on`/`off`/`partial`, color and brightness or `"mixed"`;
  - Night Light.

The service computes the group summary so the window and the tray need no duplicate logic.

Group IDs are short random strings made by the app; addresses identify strips.

*Alternative:* keep v1 commands working without a target. Rejected: the only client is our own app, and "no target" is ambiguous with several strips. Version 2 is checked at `ready` as today.

### 6. Per-strip memory

`state.json` becomes `{"strips": {"AA:…": {"color": [r,g,b], "brightness": n}}}`. A group color or brightness is written to each member's entry; there is no separate group entry.
- A file in the old format (`color`/`brightness` at the top level) is assigned to the first configured strip and rewritten in the new format.
- Entries of removed strips are deleted on the next save.

### 7. Blinking

`identify {"address": …}`:
- **Configured and connected strip:** the strip turns off and on three times, then returns to its exact previous state.
- **Strip found by a scan but not configured:** the service connects temporarily (one turn of the connect semaphore, timeout 15 s), blinks, then disconnects.
- **Connection fails:** the reply is `not_connected`, for example when the strip is held by a phone.

### 8. Manual disconnect is a setting

The "connected" switch is stored in `settings.json` and sent with `configure`, so it survives restarts without extra code.
- **Disconnected strip:** has the connection state `released`; the service sends it nothing.
- **Night Light and power events:** skip disconnected strips.
- **Group switch:** sets the flag of every member strip.

### 9. Settings format and migration

```
{ "strips": [ { "address", "name", "group": id|null,
                "nightLight", "offWithPc", "connected" } ],
  "groups": [ { "id", "name", "joined", "nightLight", "offWithPc" } ],
  "language", "trayHintShown" }
```

An old file with `address` becomes:
- one strip with `name: ""`;
- its `nightLight` taken from `nightLightSync`;
- `offWithPc: true` and `connected: true`.

Empty names are shown as a localized "Strip N" / "Стрічка N", so a migrated name does not freeze in one language. An old file with `address: null` meant "the service takes `MAC_ADDRESS` from `.env`" (this is the case on the author's PC), so the migration takes that address instead; only without both does it become an empty list. The old keys are dropped on the next save.

### 10. Window and tray layout

- **One strip and no groups:** the window shows today's controls without tabs.
- **Otherwise:** one tab per joined group and one per strip outside a joined group, in settings order.
- **"My strips" section:**
  - a table with these columns: name, status, group selector, connect switch, strip menu (blink, rename, remove);
  - group rows with the Night Light and "turn off with the PC" checkboxes, plus join/split, rename and delete;
  - "Add strip" and "New group" buttons.
- **Add dialog:**
  - scans, hiding strips already added;
  - shows signal bars from RSSI;
  - offers blink, name and group, then adds.
- **Tray:**
  - the popup shows the same tabs as a list of rows that expand into the existing controls;
  - the icon state is computed from the service summary (see the tray spec);
  - the menu's power item uses `{"all": true}`.

## Risks / Trade-offs

- [The adapter may not hold many BLE connections at once (Windows usually manages 5–7, fewer with headphones)] → No hard limit. A strip that cannot connect shows "disconnected" with the usual retry, and the walkthrough documents the limit.
- [Shutdown has under a second of Bluetooth time, and several strips need several writes] → Power-off writes go to all strips in parallel. Only connected strips are tried; the 5-second cap stays.
- [Turning off a group must not look half-done] → Group power waits for every member and reports per-strip failures. The summary shows `partial` until all agree.
- [Temporary connection for blinking a not-yet-added strip can steal the adapter from reconnecting strips] → It takes a turn of the same connect semaphore and a short timeout.
- [Protocol v2 breaks running a new app with an old service, or the reverse] → Both live in one checkout and are released together. The app's version check shows the existing "service version not supported" error.
- [Migration bug loses the user's strip] → Migration is covered by tests with the user's real file shape. The old file is backed up once as `settings.v1.json` before the first write.

## Migration Plan

1. The new service reads old `state.json`; the new app migrates `settings.json` on first load and keeps `settings.v1.json`.
2. Rollback: check out the previous commit and restore `settings.v1.json`. The old service ignores the new `state.json` keys and starts with nothing remembered, which it already handles.
