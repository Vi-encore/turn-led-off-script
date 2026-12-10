# LED service: code walkthrough

This document explains how the Python service in `service/` works and, above all, **why** it is built the way it is. Read it next to the code. The formal requirements live in `openspec/changes/add-led-service/specs/`, and the short decision list in `design.md`. This is the long, explanatory version.

Recommended reading order: [The big picture](#1-the-big-picture) → `bledom.py` → `protocol.py` → `led.py` → `app.py` → `__main__.py` → `night_light.py` / `power_events.py`.

---

## 1. The big picture

```
            stdin (JSON lines)                         Bluetooth LE
 Electron ─────────────────────▶ ┌──────────────┐     ┌───────────────┐
 or you in  ◀───────────────────  │   Service    │────▶│ LedConnection │────▶ strip
 a terminal  stdout (JSON lines)  │   (app.py)   │     │   (led.py)    │
                                  └──────▲───────┘     └───────────────┘
                                         │
                      ┌──────────────────┼───────────────────┐
                      │                  │                   │
              NightLightWatcher     PowerEvents          StateStore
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

**How a lost connection is detected.** Two ways, both setting the `_lost` event: bleak calls `disconnected_callback` when Windows reports the link is gone, and the writer sets it when a write fails. Using one event for both means one code path for cleanup and reconnect.

**`retry_now()` vs `reconnect_now()`.** `retry_now` skips the current backoff wait but keeps a working connection (used at shutdown: "if you are waiting, try now"). `reconnect_now` also drops the current connection (used after sleep, when the old link is almost certainly dead even if Windows has not noticed yet). It only drops a connection that is *established*: if an attempt is already in progress when the PC wakes, aborting it would just restart the slow search for the strip.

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

---

## 5. `state_store.py`: remembering color and brightness

Last color and brightness are saved to `%LOCALAPPDATA%\LedStrip\state.json` and re-applied every time the strip turns on.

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

**Night Light logic lives here, not in the watcher.** The watcher only reports "the state is now X". The Service decides what to do with it: always emit an event (the UI wants to show the state even when sync is off), and move the strip only on a *transition* while sync is enabled. Startup is a deliberate exception, and it only ever turns the strip **on**: if sync is enabled and Night Light is already active, the strip is turned on. The legacy `main.py` did nothing at startup, which was fine while the strip stayed lit through a shutdown; now that the service turns it off on every shutdown, a PC started in the evening would otherwise stay dark until the next evening. Never turning it *off* at startup means a strip you switched on with the remote stays on. This startup power-on waits up to 120 seconds (instead of the usual 15) because Bluetooth is often slow right after Windows boots, and a timeout would silently withdraw the request.

**Wake from sleep.** The strip was turned off when the PC went to sleep, but Night Light did not change, so no transition fires. `on_resume` therefore checks explicitly: sync on and Night Light active → turn the strip on. Like the startup power-on, it waits up to 120 s for the connection. The first version used the regular 15 s, and the hardware check caught it: Bluetooth needed ~20 s after waking, so the request was withdrawn five seconds before the strip connected and the strip stayed dark.

**Finishing a shutdown power-off.** During PC shutdown, Electron may close the service's stdin while the power-off is still running. `close()` waits for that in-flight power-off (up to 4 s) before disconnecting.

### Connecting without a scan (`direct_client.py`)

By default bleak on Windows first scans for the strip's advertisement and only then connects. On Wi-Fi/Bluetooth combo adapters (this PC has a Realtek one), the scan is the weak step. While Bluetooth headphones are connected, the adapter hears few or no advertisements, and the connection attempt fails with "Device ... was not found", although the strip is right there.

Windows remembers every BLE device it has seen, so it can connect by address alone. `DirectFirstClient` gives bleak a `BLEDevice` built from the address, which makes bleak skip the scan. If Windows has never seen the address, bleak raises `BleakDeviceNotFoundError`; then the client falls back to scanning, which also teaches Windows the device for next time. After a reboot Windows has forgotten it, so this happens on every first start.

The fallback is two separate steps: `BleakScanner.find_device_by_address` (it returns as soon as the strip's advertisement is heard), then a connection to the device it found. Handing bleak the address string would do both inside one timeout. Reboot logs showed both kinds of failure, a scan that hears nothing for 15 s and a scan that finds the strip quickly followed by a connection that hangs, and with two steps the log tells them apart ("Стрічку знайдено сканером за … с").

There is one limit no code can fix: while headphones are actually *playing* audio, the adapter does not establish new BLE connections at all. An existing connection keeps working, which is one more reason the service keeps the connection open instead of reconnecting per command.

### Console shutdown signal

When the Electron app starts the service, `python.exe` is a console program with a hidden console. At shutdown Windows sends console programs a `CTRL_SHUTDOWN_EVENT`, and the default handler terminates the process at once. On a real restart this came about 15 ms after `WM_QUERYENDSESSION`. The window handler normally switches the strip off first, but `PowerEvents` also registers a console control handler (`SetConsoleCtrlHandler`). It sends "off" as well and returns only once that is done. Sending "off" twice is harmless. Under `pythonw` there is no console and the handler simply never fires.

---

## 7. `__main__.py`: startup details worth knowing

- **stdout is reserved for the protocol.** At startup the real stdout is handed to `LineWriter`, and `sys.stdout` is pointed at stderr. A stray `print()` anywhere, in our code or in a library, would otherwise inject non-JSON into the stream and break Electron's parser.
- **stderr is forced to UTF-8.** Through a pipe, Windows defaults to the legacy code page and Ukrainian log lines would arrive as garbage.
- **Standalone mode.** Normally end-of-file on stdin means "the client is gone, exit". Under `pythonw` there is no stdin at all, so the service treats that as standalone mode and keeps running. `--standalone` forces the same behavior from a console.
- **`--no-night-light-sync`.** Sync must be off from the very first moment, not after the client sends `set_night_light_sync`: `start()` would already have turned the strip on if Night Light is active. The service keeps no memory of this setting itself; the Electron app owns it and passes the flag.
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
| `test_led.py` | backoff, reconnect after unplug, rate limit, last value wins, priority, timeouts, persistence |
| `test_app.py` | every command and error code, Night Light transitions, wake, shutdown |
| `test_night_light.py` | blob parsing, watcher reports only changes, a real registry read never raises |
| `test_discovery.py` | strip flagging and sorting |

**Fakes instead of a real strip.** `tests/fakes.py` has a `FakeStrip` that hands out `FakeClient`s with the same methods the code uses from `BleakClient` (`connect`, `disconnect`, `write_gatt_char`) and records every write with a timestamp. `LedConnection` receives the factory through its constructor (`client_factory=strip.factory`) instead of importing `BleakClient` directly; this is *dependency injection*, and it is what makes the connection logic testable without hardware. Timings (backoff, write interval) are constructor parameters for the same reason, so tests run in milliseconds instead of minutes.

**One thing tests cannot prove:** real shutdown and sleep behavior. Those are covered by the manual checks in `tasks.md` (8.2, 8.3).

**A lesson from the rate-limit test:** the first version expected "at most 12 writes" for 50 values sent 10 ms apart. It failed on Windows because the system timer ticks about every 15 ms, so the burst actually took ~0.8 s. The test now checks the real invariant, at least 50 ms between writes, instead of a count that depends on timer precision.
