# LED service: code walkthrough

This document explains how the Python service in `service/` works and, above all, **why** it is built the way it is. Read it next to the code. The formal requirements live in `openspec/changes/add-led-service/specs/`, and the short decision list in `design.md`. This is the long, explanatory version.

Recommended reading order: [The big picture](#1-the-big-picture) → `bledom.py` → `protocol.py` → `led.py` → `app.py` → `__main__.py` → `night_light.py` / `power_events.py`.

---

## 1. The big picture

```
            stdin (JSON lines)                                          Bluetooth LE
 Electron ─────────────────────▶ ┌──────────────┐   ┌──────────────┐   ┌───────────────┐
 or you in  ◀───────────────────  │   Service    │──▶│    Strips    │──▶│ LedConnection │──▶ strip 1
 a terminal  stdout (JSON lines)  │   (app.py)   │   │ (strips.py)  │   │   (led.py)    │
                                  └──────▲───────┘   │ groups, flags│   ├───────────────┤
                                         │           └──────────────┘   │ LedConnection │──▶ strip 2
                      ┌──────────────────┼───────────────────┐          └───────────────┘
                      │                  │                   │            one shared
              NightLightWatcher     PowerEvents          StateStore       connect lock
              (registry thread)   (hidden window)      (state.json)
```

The legacy scripts were three short programs that each connected, sent one command and exited. The service is a single process that **stays running**. That one change solves most of the old problems:

| Old problem | Why a long-running process fixes it |
| --- | --- |
| 5–25 s per command | Connecting is the slow part. Connect once, keep the connection, and each command takes milliseconds. |
| Shutdown script ran too late | Only a running program with a window gets the early `WM_QUERYENDSESSION` warning. A script started on a shutdown event is always too late. |
| `.bat` launchers | Electron starts the service as a child process. No launchers needed. |
| Night Light polling every 4 s | A running process can subscribe to registry changes and sleep until Windows wakes it up. |

### Why Python stays (and not Node)

Electron is JavaScript, so why not do Bluetooth in Node too? Because BLE from Node on Windows depends on native modules that frequently break or need driver hacks, while `bleak` uses the official Windows Bluetooth API (WinRT) and already worked on this strip. The two languages meet only at the protocol (section 3), which is small and easy to test.

---

## 2. `bledom.py`: protocol knowledge as pure functions

```python
bledom.color(255, 120, 0)  # -> b'\x7e\x07\x05\x03\xff\x78\x00\x10\xef'
```

Every function takes values and returns 9 bytes. No Bluetooth, no files, no clock.

**Why pure functions?** A pure function always gives the same output for the same input, which makes it trivial to test (`tests/test_bledom.py` checks exact bytes). It also isolates the knowledge: if your controller batch uses a different color frame, `bledom.py` and its tests are the only things that change. Nothing else in the service knows what a BLEDOM frame looks like.

**Why reject `True` explicitly?** In Python, `bool` is a subclass of `int`, so `isinstance(True, int)` is `True` and `True` would quietly become brightness 1. JSON from a client could contain `true` by mistake; rejecting it gives a clear `invalid_params` error instead of a surprise.

**The power frames** are copied from the legacy scripts because they are proven on this strip. The color and brightness frames come from public descriptions of the protocol. Running `scripts/try_commands.py` (task 2.2) confirms them on the real hardware.

---

## 3. `protocol.py`: the contract with Electron

One JSON object per line, in both directions:

```jsonc
// client -> service (request)
{"id": 1, "cmd": "set_brightness", "params": {"level": 40}}
// service -> client (response, exactly one per request, same id)
{"id": 1, "ok": true, "result": { ...state... }}
{"id": 1, "ok": false, "error": {"code": "invalid_params", "message": "..."}}
// service -> client (event, unsolicited, no id)
{"event": "state", "data": { ...state... }}
```

### Protocol version 2: strips, groups and targets

The `ready` event carries the protocol version. Version 2 came with several strips; the app refuses any other version, because the two are always released together.

The app owns the list of strips and groups and sends all of it with `configure`, right after `ready` and after every change the user makes:

```jsonc
{"id": 1, "cmd": "configure", "params": {
  "strips": [{"address": "12:34:56:78:9A:BC", "group": "desk", "night_light": false, "off_with_pc": true, "connected": true},
             {"address": "A1:B2:C3:D4:E5:F6", "group": "desk", "connected": true},
             {"address": "C3:D4:E5:F6:A1:B2", "group": null, "night_light": true}],
  "groups": [{"id": "desk", "joined": true, "night_light": true, "off_with_pc": true}]}}
```

Power, color and brightness need a `target`: `{"strip": "<address>"}`, `{"group": "<id>"}` (only while the group is joined), or for power also `{"all": true}`:

```jsonc
{"id": 2, "cmd": "set_color", "params": {"r": 255, "g": 0, "b": 0, "target": {"group": "desk"}}}
{"id": 3, "cmd": "power", "params": {"on": false, "target": {"all": true}}}
{"id": 4, "cmd": "identify", "params": {"address": "A1:B2:C3:D4:E5:F6"}}   // blink three times
```

The `state` (in events and in every response) lists every strip with its connection, power, color, brightness and group, every group with `joined`, its members, how many are connected, its power (`on`/`off`/`partial`) and its color and brightness (`mixed` when the members differ), and `night_light.active`. The service computes the group summary, so the window and the tray do not repeat that logic. `stream` is the target of the running color stream, or `null`.

A color stream (section 6) has three commands:

```jsonc
{"id": 5, "cmd": "stream_start", "params": {"target": {"group": "desk"}}}   // answers with the state
{"id": 6, "cmd": "stream_color", "params": {"r": 10, "g": 20, "b": 30}}     // up to 30 per second are shown; answers null at once
{"id": 7, "cmd": "stream_stop"}                                             // answers with the state
```

`stream_color` without a running stream fails with `no_stream`. The service can end a stream on its own (sleep, a split group), and the client learns it from `stream: null` in a `state` event. The version is still 2, because no existing message changed.

### Why stdin/stdout and not an HTTP server?

- **Nothing to configure.** No port to pick, nothing for a firewall or another app to block.
- **Private by construction.** Only the process that started the service can write to its stdin. With a localhost HTTP server, any program on the PC could switch your strip.
- **Lifecycle for free.** If Electron crashes, the OS closes the pipe, the service sees end-of-file on stdin and exits. No orphan processes holding the Bluetooth connection.
- **Testable by hand.** You can type the same JSON into a terminal.

### Why `id`s?

Requests are handled concurrently (see `app.py`): a `scan` takes 5 seconds, and a `set_color` sent meanwhile should not wait for it. Responses can therefore arrive in a different order than requests. The `id` lets the client match them up. In Electron you will keep a `Map<id, {resolve, reject}>` and resolve the matching promise when a response comes in.

### Why responses *and* events?

A response answers one question from one caller. An event tells everyone that something changed, whatever caused it: Night Light, a reconnect, or another window of the app. The UI should render from `state` events, and use responses only to show errors next to the control that caused them.

### `LineWriter`: locks and flushes

Two details that look minor but break things if missing:

- **The lock.** Messages are written from more than one place. Without a lock, two `write()` calls can interleave and produce one corrupted line that Electron cannot parse.
- **`flush()` after every line.** When stdout is a pipe (as it is under Electron), Python buffers output in blocks of several kilobytes. Without flushing, Electron would receive messages in delayed bursts, and a click would seem to do nothing for a while.

### The stdin reader thread

`asyncio` on Windows cannot read a console or pipe without blocking, so a small daemon thread does a plain blocking `for line in stdin` and hands each line to the event loop with `loop.call_soon_threadsafe(...)`. This is the general rule in this codebase: **threads never touch shared state directly; they hand work to the loop.** Since the loop runs one thing at a time, the rest of the code needs no locks.

---

## 4. `led.py`: the connection and the send queue

This is the heart of the service. It has two background tasks that run forever.

### 4.1 The connection task

```text
loop:
  connect ──fail──▶ wait 2 s, 4 s, 8 s … 60 s ──▶ try again
     │
   success
     │
  wait until the connection is lost ──▶ clean up ──▶ back to connect
```

**Why an increasing delay (exponential backoff)?** If the strip is unplugged for the night, retrying every 2 seconds would spam the Bluetooth stack and the log for hours. Doubling the delay up to 60 s keeps quick recovery after short glitches and stays quiet during long outages.

**Except right after start.** Reboot tests showed that right after sign-in the Bluetooth adapter is busy reconnecting the keyboard, mouse and headphones, and the first one or two attempts fail. The 2 s, 4 s, 8 s pauses between them only added time. So until the first successful connection, and for at most 2 minutes, the service retries after 1 s (`startup_retry_delay`, `startup_window`). After that the normal backoff applies, so a strip that is unplugged at startup is not scanned for non-stop. Every attempt now logs how long it took, and the first connection logs the time since the service started.

**A connection that drops at once counts as a failure.** The delay used to go back to 2 s after every successful connection. When Windows hands back a link it still holds, "connecting" takes 0.0 s, and if the first write on it fails, the task reconnected at once, again and again, about every 80 ms (seen in a test run). Now the delay is reset only by a connection that lasted at least 5 s (`stable_after`). One that dropped sooner waits the current delay, which then doubles, like a failed attempt. A reconnect that was asked for (`wake()`, releasing the strip) sets `_retry_now` and skips that wait.

**How a lost connection is detected.** Two ways, both setting the `_lost` event: bleak calls `disconnected_callback` when Windows reports the link is gone, and the writer sets it when a write fails. Using one event for both means one code path for cleanup and reconnect.

**`retry_now()` vs `wake()`.** `retry_now` skips the current backoff wait but keeps a working connection (used at shutdown: "if you are waiting, try now"). `wake()` is called after sleep and starts a fresh connection no matter what state the strip is in:

- an *established* connection is dropped: the old link is almost certainly dead even if Windows has not noticed yet;
- an *attempt in progress* is cancelled. When the PC goes to sleep, the connection drops and the task at once starts a new attempt, which hangs through the sleep and completes after waking ("Підключено за 4816.6 с" in the log of 2026-12-14). A link finished that way looked connected, yet the strip stayed dark after "power on" and answered clicks seconds late. An earlier version left such an attempt alone so as not to restart the search for the strip; after sleep that search has to start over anyway.

To make the attempt cancellable on its own, `client.connect()` runs in a separate task (`self._attempt`). When that task is cancelled, the connection task has to tell two cases apart: `wake()` cancelled only the attempt (throw the client away, retry at once), or `stop()` cancelled the connection task itself (finish). `asyncio.current_task().cancelling()` answers that: it is non-zero only when someone asked to cancel the current task, not the one it was awaiting.

`wake()` also sets `_lost`. That covers the moment when the attempt has just finished but the connection task has not run yet to pick up the result: the task sees `_lost`, throws the client away and starts over.

**After connecting: the link.** Right after a successful connection the task calls `_tune_link()`, which asks Windows for a fast link and logs its parameters (see "The link" under `direct_client.py`). It only does so if the client has those methods, so the test fakes need not have them, and any error there becomes a warning: diagnostics must never break a working connection.

### 4.2 The writer task and "latest value per kind"

Callers never write to Bluetooth themselves. `set_brightness(40)` puts `40` into `_pending["brightness"]` and waits on a future until the writer reports that it was actually written.

```python
_pending = {
    "power":      _Pending(value=True,  futures=[f1]),
    "brightness": _Pending(value=40,    futures=[f2, f3]),  # f2 was for 35, superseded by 40
}
```

**Why not a normal queue?** Dragging a brightness slider can produce 60 values per second. The controller handles maybe 20 writes per second. With a first-in-first-out queue, the strip would keep changing for seconds after you let go of the slider. Keeping only the newest value per kind means the backlog can never grow beyond three items, and the final position of the slider is always what the strip ends up showing.

**Why do superseded requests still succeed?** The request for 35 was replaced by 40 before being sent. Its intent ("change the brightness to where I am dragging") is fulfilled by 40, so its future resolves successfully instead of failing with a confusing error.

**Why priority `power → color → brightness`?** Two reasons. At shutdown, "power off" must never wait behind a queued color change. And after power-on the remembered color and brightness are queued, and this order guarantees they arrive after the strip is on.

**Why `write_interval = 50 ms`?** It caps the rate at 20 writes per second, which the controller handles reliably, and 50 ms is below what you notice as lag while dragging.

**Why write without response?** `response=False` sends a BLE "write command" that is not acknowledged. The controller does not send acknowledgements anyway, and waiting for one would only add delay or fail. The legacy scripts did the same.

### 4.3 Timeouts and withdrawn requests

If the strip is not connected, a request waits up to 15 s and then fails with `not_connected`. The value is then **removed** from `_pending`. Otherwise a "turn on" you clicked at 18:00 while the strip was unplugged could fire at 23:00 when you plug it in, which would be a bug, not a feature.

`asyncio.shield(fut)` around the future matters here: `wait_for` cancels what it waits on when it times out, and we do not want a timeout to cancel a future that other coalesced requests are still attached to.

### 4.4 State the controller cannot report

BLEDOM controllers never tell you their state, so `power`, `color` and `brightness` mean "what we last successfully sent". If someone changes the color from the phone app, the service will not know. That limitation is inherent to the hardware.

### 4.5 Several strips: taking turns, releasing, blinking

There is one `LedConnection` per strip, each with its own two tasks, so a strip that is reconnecting never delays a command to a strip that is connected.

**Connection attempts take turns.** All connections share one `asyncio.Semaphore(1)` around `connect()`. The PC has one Bluetooth adapter, and the Realtek combo adapter often fails both attempts when two scans or connects overlap. Writes do not take the lock: they are short, and a connected strip should answer at once.

**Releasing.** `set_released(True)` is the "connected" switch turned off: the connection is dropped, the connection task stops retrying, pending commands fail, and new ones fail at once with `not_connected`. The state becomes `released`, so the UI can tell "you let go of it" from "it is out of range". Nothing is sent to the strip, so it keeps shining and a phone can connect to it meanwhile.

**Blinking.** `identify()` turns a connected strip off and on three times (on and off if it was off) and ends in the state it had. A strip that is not configured yet, from the "add strip" scan, is blinked by `blink_unconfigured()`, which connects only for the blink (taking a turn of the same lock) and disconnects, so a neighbor's strip is left alone.

### 4.6 How fast the strip really is

`scripts/measure_stream.py` answers this on the real strip. The controller acknowledges nothing, so the script shows every color in a window at the moment it is sent, and a phone video of the window and the strip shows how far the strip is behind.

Measured on 2026-12-23 (connection interval 15 ms, 60 fps video read frame by frame, 6 seconds per rate), once without Bluetooth audio and once with a video playing through Bluetooth headphones. The lag is the strip compared with the *monitor*; a negative number means the strip changed first. One video frame is 17 ms, so smaller differences are not visible.

| Colors per second | Without audio: red/blue switches | last switch | With headphones: red/blue switches | last switch | Missed switches |
| --- | --- | --- | --- | --- | --- |
| 10 | -17 to 0 ms | -17 ms | -17 to 0 ms | 0 ms | 0 |
| 20 | -17 to 0 ms | -17 ms | -17 to 0 ms | -17 ms | 0 |
| 30 | -17 to 17 ms | -17 ms | -17 to 17 ms | 0 ms | 0 |
| 40 | -17 to 0 ms | 0 ms | -17 to 0 ms | 0 ms | 0 |
| 60 | -33 to -17 ms | 0 ms | -17 to 17 ms | 17 ms | 0 |

- The strip keeps up at every rate: the lag does not grow, so nothing queues up.
- Audio on the same adapter makes a visible difference only at 60 per second, and there only one or two frames.
- Without audio, the first switch of every run, after 3 seconds without commands, was 67 ms late at all rates. In the second measurement it was not (34 ms at most). The cause is not known; it does not add up.
- The video cannot show whether single in-between shades were dropped, only that the switches were not. The fades looked smooth to the eye.

**The timer is the slower part.** `asyncio.sleep` on Windows is only accurate to about 16 ms: a 50 ms pause takes about 62 ms, and a 33 ms pause about 46 ms, which would give 22 colors per second instead of 30. `time.sleep` uses a high-resolution timer, so the script sleeps in a thread instead.

### 4.7 Streamed colors

During a color stream the writer has a fourth thing to send: `_stream_color`, the latest color from the screen. It is not a fourth kind in `_pending`, because it behaves differently:

- **Nobody waits for it.** There is no future; by the time an answer came, the color would be outdated.
- **It leaves no trace.** It does not go into `state.json`, the log or a `state` event. At 30 colors per second each of these would be a constant load, and the remembered color would be lost.
- **Only while the strip is on.** Otherwise a stream could disturb a strip the user has just turned off.

Power still goes first. Color and brightness commands take turns with the stream: with a plain priority order, dragging the brightness slider would freeze the stream, because there is always a newer brightness waiting.

After a streamed color the writer waits only until 1/30 s has passed since that write started, with `time.sleep` in a thread (see 4.6 for why not `asyncio.sleep`). After a reconnect the latest color is sent again, because the strip may have lost it.

While `streaming` is on, `set_color` only updates the memory (and drops an older color still in the queue, which would overwrite it), and a power-on is followed by the latest streamed color instead of the remembered one.

---

## 5. `state_store.py`: remembering color and brightness

Last color and brightness of every strip are saved to `%LOCALAPPDATA%\LedStrip\state.json` and re-applied every time that strip turns on:

```json
{"strips": {"12:34:56:78:9A:BC": {"color": [255, 140, 60], "brightness": 60}}}
```

Each `LedConnection` gets a small `StripMemory` object with `color`, `brightness` and `update()`, and never sees the file. A group color is written to each member's entry; there is no entry for a group, so when a strip leaves its group it simply keeps its own color.

**The first format.** Version 1 stored one color and brightness at the top level, without an address. That entry is given to the first strip that asks for its memory, which is the first strip in the configuration, and the file is rewritten in the new format. A removed strip's entry is deleted on the next save.

**Why in the service and not in Electron's settings?** Night Light and wake-from-sleep turn the strip on with no UI involved, and the service must also work without Electron. The data belongs next to the code that uses it.

**Why `%LOCALAPPDATA%`?** Once the app is installed under Program Files, its own folder is read-only for normal users. `%LOCALAPPDATA%` is the standard per-user place for app data, and it does not roam between PCs (strip state is per machine).

**Atomic write.** The file is written to a temporary name and then renamed over the old one with `os.replace`. A rename is atomic on Windows' NTFS: if power is lost mid-save, you have either the complete old file or the complete new one, never half a file.

**Throttled saves.** A slider produces many values per second, but only the final one matters, so the file is written at most once per second. `flush()` on shutdown writes the very last value.

**Corrupted file → warning, not crash.** A broken `state.json` must not stop the strip from working; it is treated as "nothing remembered".

---

## 6. `app.py`: the Service

The Service is glue. It owns the components, turns request lines into method calls and turns component changes into `state` events.

**One task per request.** `handle_line` starts each request in its own task so that a 30-second `scan` or a 15-second wait for the strip never blocks the next request. `_spawn` keeps a reference to every task because asyncio itself keeps only weak references, and an unreferenced task can be garbage-collected in the middle of running.

**Exactly one response per request.** `_handle` has a single `try` with an `except` for every kind of failure, mapping each to an error code, plus a final catch-all that logs the traceback and answers `internal_error`. The client can rely on getting an answer for every request it sends.

**Night Light logic lives here, not in the watcher.** The watcher only reports "the state is now X". The Service decides what to do with it: always emit an event (the UI wants to show the state even when nothing follows it), and move strips only on a *transition*, and only the strips with Night Light checked (`Strips.with_flag("night_light")`: from the group if the strip has one, never released strips). Startup is a deliberate exception, and it only ever turns strips **on**: if Night Light is already active, the checked strips are turned on. The legacy `main.py` did nothing at startup, which was fine while the strip stayed lit through a shutdown; now that the service turns it off on every shutdown, a PC started in the evening would otherwise stay dark until the next evening. Never turning it *off* at startup means a strip you switched on with the remote stays on. This startup power-on waits up to 120 seconds (instead of the usual 15) because Bluetooth is often slow right after Windows boots, and a timeout would silently withdraw the request.

**Wake from sleep.** Strips were turned off when the PC went to sleep, but Night Light did not change, so no transition fires. `on_resume` therefore checks explicitly: Night Light active → turn on the strips that have both Night Light and "turn off with the PC" checked, i.e. exactly those that were turned off for sleep. Like the startup power-on, it waits up to 120 s for the connection. The first version used the regular 15 s, and the hardware check caught it: Bluetooth needed ~20 s after waking, so the request was withdrawn five seconds before the strip connected and the strip stayed dark.

**Shutdown and sleep.** `power_off_for_system` turns off every strip with "turn off with the PC" checked, all in parallel: Windows gives the service well under a second of Bluetooth time, and several strips one after another would not fit.

**Commands for a group.** `_each` runs the command on every target strip at once. It succeeds if at least one strip did it (the state shows which ones did) and fails with the first error only if all of them failed, so one unplugged strip does not make the whole group look broken.

**Finishing a shutdown power-off.** During PC shutdown, Electron may close the service's stdin while the power-off is still running. `close()` waits for that in-flight power-off (up to 4 s) before disconnecting.

### `stream.py`: borrowing strips for a color stream

Screen-color sync takes a strip over for a while and must give it back exactly as the user would expect. `ColorStream` is that loan: which strips are in it, and the power state each returns to.

**Why a session and not a "do not remember" flag on `set_color`?** With a flag, the app would have to restore the strip, and an app that crashed could not. With a session, the service knows when the loan ends, whoever ends it: `stream_stop`, a new stream, sleep, shutdown, a changed configuration, or the app closing (`close()` waits up to 1 s for the strips to get their color back).

**What power state?** The one from before the stream, updated by what happens meanwhile: a power command, or Night Light for strips that have it checked. Setting the power from the current Night Light state would be simpler, but would turn off a strip you switched on by hand during the day. If the power was unknown, the strip stays on.

**Only colors, no brightness.** The client dims a dark scene by scaling R, G and B. That is one write per color, your brightness stays the upper limit, and there is nothing more to restore.

**A new configuration while streaming.** Strips that leave the target get their color back *before* the configuration is applied, because applying it may disconnect them. That takes a moment, so `_apply_config` holds a lock: otherwise a later `configure` could overtake an earlier one and then be overwritten by it.

Starting and stopping a stream take the same lock, so a stream never starts with strips that are just leaving its target, and a stop never overtakes the start sent before it. A client should wait for the answer to `stream_start` before it sends colors.

**A strip in the middle of something.** The state to return to is not simply "the last power we wrote". A command may still be queued (after waking, a "power on" can wait two minutes for Bluetooth), or the strip may be blinking for "identify", dark at that moment. `settled_power` answers "how will this strip end up?" for both, and a stream that starts or ends stops the blinking.

**Shutdown and sleep.** Strips that are about to be turned off get only "power off", with no color before it: every write counts in the short time Windows leaves. Strips that stay on get their color back, and the handler waits for that write (up to 1 s), because Windows goes on as soon as it returns.

**Cancelled commands.** When the wait for a power command is cut short, the command normally stays queued: an "off" for sleep that found no connection must still turn the strip off after waking. The one exception is the stream's own "power on" for a strip that was not connected; it is withdrawn when the stream ends (`withdraw_if_cancelled`), or the strip would light up later for no reason.

### `strips.py`: the registry

`Strips` holds the configuration and one `LedConnection` per strip. `parse_config` validates a whole `configure` request before anything changes, so a bad request (an unknown group, a duplicate address) leaves the previous configuration in place. `configure()` then applies only the difference: removed strips are disconnected and forgotten, new strips get a connection, and an unchanged strip keeps its connection. Without that, every rename in the app would reconnect every strip.

`resolve(target)` turns a target into connections. Released strips are left out of a group or "all" (they would only fail), but a single released strip is returned, so the client gets a clear `not_connected`. `effective(address)` gives a strip's Night Light and "turn off with the PC": its group's if it has one, its own otherwise. A split group keeps applying them, so the evening behavior does not depend on whether you split the group for a while.

### Connecting without a scan (`direct_client.py`)

By default bleak on Windows first scans for the strip's advertisement and only then connects. On Wi-Fi/Bluetooth combo adapters (this PC has a Realtek one), the scan is the weak step. While Bluetooth headphones are connected, the adapter hears few or no advertisements, and the connection attempt fails with "Device ... was not found", although the strip is right there.

Windows remembers every BLE device it has seen, so it can connect by address alone. `DirectFirstClient` gives bleak a `BLEDevice` built from the address, which makes bleak skip the scan. If Windows has never seen the address, bleak raises `BleakDeviceNotFoundError`; then the client falls back to scanning, which also teaches Windows the device for next time. After a reboot Windows has forgotten it, so this happens on every first start.

The fallback is two separate steps: `BleakScanner.find_device_by_address` (it returns as soon as the strip's advertisement is heard), then a connection to the device it found. Handing bleak the address string would do both inside one timeout. Reboot logs showed both kinds of failure, a scan that hears nothing for 15 s and a scan that finds the strip quickly followed by a connection that hangs, and with two steps the log tells them apart ("Стрічку знайдено сканером за … с").

#### The link: interval, request and log

A BLE connection has *parameters* that the two sides agree on: the **connection interval** (how often they exchange packets, 7.5 ms to 4 s), the **latency** (how many of those exchanges the device may skip) and the **supervision timeout** (how long silence means "the link is gone"). A write without response is not sent at once: Windows keeps it until the next connection event. With a long interval, a burst of color changes from a slider queues up and reaches the strip seconds after you stopped dragging. That matches what the author saw after waking, while the service log showed every write "sent" within milliseconds.

bleak does not expose any of this. Under it, bleak's WinRT backend holds a `BluetoothLEDevice` (`BleakClient._backend._requester`), and on Windows 11 that object has three methods `DirectFirstClient` uses:

- `get_connection_parameters()` → `link_parameters()` converts the Bluetooth units to milliseconds (the interval counts 1.25 ms steps, the timeout 10 ms steps).
- `request_preferred_connection_parameters(ThroughputOptimized)` → `request_fast_link()`. **The returned request object must be kept**: Windows keeps the preference only while it is alive, and closing it (or letting Python collect it) withdraws the request. So the client holds it for the whole connection and closes it in `disconnect()`. *Throughput-optimized* rather than *balanced*: the strip runs on mains power and the PC is a desktop, so a shorter interval costs nothing that matters.
- `add_connection_parameters_changed(handler)` → `watch_link()`. The handler runs on a WinRT thread and only reads the parameters and logs them (the `logging` module is thread-safe), so it does not need to hop to the asyncio loop. The subscription is removed in `disconnect()`, before bleak disposes the device.

These are private attributes of bleak, so every step is guarded: if a bleak update renames them, or the PC runs Windows 10 where the methods do not exist, the methods return "not available" (`None`) and the service logs a warning instead of failing. `request_fast_link()` keeps that apart from a refusal: `None` is logged as "Швидкий режим з'єднання … недоступний", `False` as "Windows не дала швидкий режим з'єднання …".

**Reading the log.** After every connection:

```text
Параметри з'єднання 12:34:56:78:9A:BC: інтервал 7.50 мс, затримка 0, тайм-аут 2000 мс
Windows змінила параметри з'єднання 12:34:56:78:9A:BC: інтервал 30.00 мс, затримка 0, тайм-аут 5000 мс
```

An interval of a few tens of ms is fine. Hundreds of ms right when the strip feels slow confirm the explanation above. "Windows не дала швидкий режим з'єднання" means Windows refused the request; "Швидкий режим … недоступний" means the service could not even ask (Windows 10, or bleak changed).

There is one limit no code can fix: while headphones are actually *playing* audio, the adapter does not establish new BLE connections at all. An existing connection keeps working, which is one more reason the service keeps the connection open instead of reconnecting per command.

### Console shutdown signal

When the Electron app starts the service, `python.exe` is a console program with a hidden console. At shutdown Windows sends console programs a `CTRL_SHUTDOWN_EVENT`, and the default handler terminates the process at once. On a real restart this came about 15 ms after `WM_QUERYENDSESSION`. The window handler normally switches the strip off first, but `PowerEvents` also registers a console control handler (`SetConsoleCtrlHandler`). It sends "off" as well and returns only once that is done. Sending "off" twice is harmless. Under `pythonw` there is no console and the handler simply never fires.

---

## 7. `__main__.py`: startup details worth knowing

- **stdout is reserved for the protocol.** At startup the real stdout is handed to `LineWriter`, and `sys.stdout` is pointed at stderr. A stray `print()` anywhere, in our code or in a library, would otherwise inject non-JSON into the stream and break Electron's parser.
- **stderr is forced to UTF-8.** Through a pipe, Windows defaults to the legacy code page and Ukrainian log lines would arrive as garbage.
- **Standalone mode.** Normally end-of-file on stdin means "the client is gone, exit". Under `pythonw` there is no stdin at all, so the service treats that as standalone mode and keeps running. `--standalone` forces the same behavior from a console.
- **Nothing happens before `configure`.** The service connects to no strip and turns nothing on until the first `configure`: a strip the user released or unchecked for Night Light must not be touched at startup, even for a moment. Started from a terminal, nobody sends `configure`; after 2 seconds the service uses the strip from `--address` or `.env` with Night Light and "turn off with the PC" checked, like the first version did.
- **`os._exit(0)` at the very end.** After a `shutdown` command, the stdin reader thread may still be blocked in `readline()`. Python's normal exit would then crash while trying to lock stdin. Once all cleanup is done, exiting directly is safe and avoids that.

---

## 8. `night_light.py`: watching the registry

The Night Light state is an undocumented binary blob under `HKCU\...\CloudStore\...\bluelightreductionstate`. `parse_night_light()` contains the one fact we know (byte 23 is `0x10` or `0x13` when active). If a Windows update changes the format, that function is the only place to fix.

**Notifications instead of polling.** `RegNotifyChangeKeyValue` asks Windows to signal an event object when the key changes, and the thread sleeps in `WaitForMultipleObjects` until then. It waits on two events: "registry changed" and "please stop", so `stop()` can wake the thread immediately instead of waiting for a timeout. The subscription is one-shot, which is why it is re-armed on every loop iteration. A 30-second timeout re-reads anyway, as a safety net against a missed notification. If anything in this path fails, the watcher falls back to the old 4-second polling.

**One warning, not hundreds.** An unreadable key logs a warning once and then stays quiet until it becomes readable again.

---

## 9. `power_events.py`: catching shutdown and sleep

This module is the reason the service can do what the shutdown `.bat` could not.

**How Windows shuts down, in order:**
1. It sends `WM_QUERYENDSESSION` to every top-level window of every app, in order of each process's *shutdown level*.
2. Apps answer `TRUE` (ok) or take a moment to save work.
3. Only after the apps, Windows stops services, Bluetooth included.

Task Scheduler's shutdown trigger fires on an event-log entry written during step 3, which is why the old task ran with Bluetooth already gone.

**What the module does:**
- Creates an invisible **top-level** window. It must not be a "message-only" window (`HWND_MESSAGE` parent), because those do not receive broadcast messages like `WM_QUERYENDSESSION`.
- Calls `SetProcessShutdownParameters(0x3FF, 0)`. Levels `0x300–0x3FF` mean "notify me first among applications". This makes Windows ask the service before Electron, so the strip is off before Electron starts closing.
- On `WM_QUERYENDSESSION`: registers a delay reason ("Вимикаю LED-стрічку…") that Windows shows if the step takes noticeable time, asks the asyncio loop to turn the strip off, waits up to 4 s, removes the reason and returns `TRUE`. **It never cancels the shutdown.** Returning `FALSE` would show the "apps are preventing shutdown" screen and break restarts.
- On `WM_POWERBROADCAST` with `PBT_APMSUSPEND` (going to sleep): same power-off with a 2 s limit. On `PBT_APMRESUMEAUTOMATIC` (waking): asks the Service to reconnect and re-check Night Light.

**Waking, in `Service.on_resume`.** Every strip that is not released gets `wake()` (a fresh connection, see 4.1). If Night Light is active, the strips turned off for sleep are turned on, waiting up to 2 minutes for the connection, and **5 seconds later "power on" is sent once more** (`WAKE_REPEAT_DELAY`). The controller never acknowledges a write, so a "power on" lost on a link that is still settling would leave the strip dark while the app shows it on. The repeat is skipped if the strip was turned off or released meanwhile, and also while any power command is still waiting in the queue (`has_pending("power")`). That last check matters: an "off" clicked while the link is down waits in `_pending`, and under "latest value per kind" a later automatic "on" would replace it and win. Night Light can do the same: on 2026-12-15 Windows switched it off less than a second after waking. Only this automatic power-on is repeated: repeating every command would double the traffic of a slider drag for a problem that only shows after waking.

**Why its own thread?** A Windows message loop (`PumpMessages`) blocks forever. The window handler runs on that thread and blocks it for up to 4 s while waiting for the power-off, which is exactly what Windows expects from an app handling `WM_QUERYENDSESSION`.

**Why `ctypes` for two functions when everything else uses `pywin32`?** `ShutdownBlockReasonCreate` and `SetProcessShutdownParameters` are not reliably exposed by `pywin32`, and declaring two functions with `ctypes` is short and explicit.

---

## 10. Tests

```
.venv\Scripts\python -m pytest
```

| File | What it proves |
| --- | --- |
| `test_bledom.py` | exact bytes and validation |
| `test_protocol.py` | parsing, error cases, no interleaved lines under 8 threads |
| `test_led.py` | backoff, reconnect after unplug, rate limit, last value wins, priority, timeouts, persistence, release, connect lock, blinking, wake cancelling an attempt from before sleep, link tuning and its log, streamed colors: rate, order, no trace |
| `test_direct_client.py` | direct connect and scan fallback, link parameters in ms, the fast-link request kept until disconnect, no WinRT device or Windows 10 |
| `test_state_store.py` | per-strip memory, the first format, removed strips, corrupted files |
| `test_strips.py` | configuration validation, applying only the difference, targets, effective flags, group summary |
| `test_app.py` | every command and error code, configure and targets, Night Light per group, wake and the repeated power-on, shutdown |
| `test_stream.py` | the color stream through the protocol: start, stop and the way back, commands and Night Light meanwhile, configuration changes, sleep, closing |
| `test_night_light.py` | blob parsing, watcher reports only changes, a real registry read never raises |
| `test_discovery.py` | strip flagging and sorting |

**Fakes instead of a real strip.** `tests/fakes.py` has a `FakeStrip` that hands out `FakeClient`s with the same methods the code uses from `BleakClient` (`connect`, `disconnect`, `write_gatt_char`) and records every write with a timestamp. `LedConnection` receives the factory through its constructor (`client_factory=strip.factory`) instead of importing `BleakClient` directly; this is *dependency injection*, and it is what makes the connection logic testable without hardware. Timings (backoff, write interval) are constructor parameters for the same reason, so tests run in milliseconds instead of minutes.

**One thing tests cannot prove:** real shutdown and sleep behavior. Those are covered by the manual checks in `tasks.md` (8.2, 8.3).

**A lesson from the rate-limit test:** the first version expected "at most 12 writes" for 50 values sent 10 ms apart. It failed on Windows because the system timer ticks about every 15 ms, so the burst actually took ~0.8 s. The test now checks the real invariant, at least 50 ms between writes, instead of a count that depends on timer precision.
