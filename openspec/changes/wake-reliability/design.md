# Design

## Context

See proposal.md (Why) for the incident. The relevant current behavior:

- `LedConnection._connection_loop` (service/led.py) creates a client, awaits `client.connect()` under the shared connect lock, then waits for `_lost`. When the connection drops at sleep, the loop immediately starts a new attempt, which hangs through the sleep and completes (or fails) only after waking.
- `Service.on_resume` (service/app.py) calls `led.reconnect_now()`, which drops an *established* connection but deliberately leaves an attempt in progress alone (test `test_reconnect_now_keeps_an_attempt_in_progress`). So the attempt from before sleep is the one that delivers the post-wake connection.
- Writes use write-without-response; the controller never acknowledges, so a write that the Windows stack accepts counts as "sent" even if it reaches the strip late or never.
- bleak 3.0.2 on WinRT holds a `BluetoothLEDevice` (`BleakClient._backend._requester`) and a `GattSession` with `maintain_connection = True`. `BluetoothLEDevice` has `get_connection_parameters`, `request_preferred_connection_parameters` and `add_connection_parameters_changed` (Windows 11, build 22000+); all three are present in the installed `winrt` packages.

## Goals / Non-Goals

**Goals:**
- After waking, never use a connection produced by an attempt that started before sleep.
- Make the link fast enough that a burst of color changes is not visibly delayed.
- Record enough about the link in the log to confirm or reject the "slow connection interval" explanation the next time it happens.

**Non-Goals:**
- Detecting whether the strip actually received a write (the controller has no way to report it; write-with-response is not used, see Decisions).
- Changing the protocol, the app, or what the UI shows for `connected`.
- Fixing Windows Night Light being reset on wake (seen on 2026-12-15; a separate problem).

## Decisions

### 1. Cancel the attempt in progress on wake (`LedConnection.wake()`)

Replace `reconnect_now()` with `wake()`: drop an established connection (as today) **and** cancel a connection attempt in progress, then retry at once. The attempt runs as its own task (`self._attempt`), so `wake()` can cancel it; the loop catches that cancellation (distinguishing it from the whole loop being cancelled on stop by checking `self._stopping` / a `_woken` flag), disconnects the half-built client, and starts over without a backoff delay.

Any attempt running when the wake message is handled started before sleep: `on_resume` is scheduled with `call_soon_threadsafe` the moment Windows reports the wake, ahead of any backoff timer firing in the same loop iteration.

*Alternative:* keep the stale attempt and only reconnect if the first write fails. Rejected: writes do not fail, that is the problem.
*Trade-off:* the original reason for leaving an attempt alone was not to restart a slow scan. After sleep the scan has to start over anyway; the startup case is unaffected because only `wake()` cancels.

### 2. Link tuning lives in `DirectFirstClient`

`DirectFirstClient` already wraps bleak; it gets three small methods, all reaching `self._inner._backend._requester` through a guarded helper that returns `None` if any attribute is missing (a bleak update then degrades to "not available" instead of crashing):

- `link_parameters() -> dict | None`: interval in ms (units of 1.25 ms), latency (events), supervision timeout in ms (units of 10 ms).
- `request_fast_link() -> bool`: `request_preferred_connection_parameters(BluetoothLEPreferredConnectionParameters.throughput_optimized)`. The returned request object is **kept** on the client and closed on disconnect: Windows keeps the preference only while that object is alive.
- `watch_link(callback)`: subscribes to `connection_parameters_changed`; the token is removed on disconnect.

`LedConnection` calls these right after a successful connect, only if the client has them (`getattr`), so test fakes need not implement them, and logs the result in Ukrainian. The changed-event arrives on a WinRT thread; the handler only reads parameters and logs (the logging module is thread-safe), so it does not need to hop to the asyncio loop.

*Alternative:* a separate module operating on the raw bleak client. Rejected: `DirectFirstClient` is already the one place that knows bleak internals.

### 3. Throughput-optimized, not balanced

The strip is mains-powered and the PC is a desktop; the cost of a short interval is a little more radio time. Balanced parameters could still give a 30–50 ms interval, which with the 50 ms write pacing is enough to queue a slider drag. If the log later shows Windows ignores the request, that is useful information too.

### 4. Repeat the wake power-on in `Service`

`on_resume` spawns `_wake_power_on(led)`: `set_power(True, SLOW_BLUETOOTH_TIMEOUT)`, then sleep `WAKE_REPEAT_DELAY = 5 s`, then, if `led.power is True` and the strip is not released, `set_power(True)` once more (normal timeout, failure only logged). Using the normal queue means "latest value per kind" still applies: a user's "off" sent meanwhile sets `led.power = False` and the repeat is skipped; a repeat racing with a user "off" is settled by the queue order.

*Alternative:* resend every write for N seconds after wake. Rejected: doubles traffic for slider drags and makes the log noisy; power-on is the command whose loss the user sees.
*Alternative:* write-with-response for power commands to get an ATT acknowledgement. Rejected for now: the walkthrough records that the controller does not acknowledge, so this would add a timeout per command; can be revisited with the new link log.

## Risks / Trade-offs

- [bleak private attributes change] → guarded access; tests cover "attribute missing → warning, connection still works".
- [Cancelling a WinRT connect leaves the OS link half-open] → after cancelling, `disconnect()` the client (errors ignored), the same cleanup used for a released strip.
- [Windows 10 has no connection-parameter API] → logged once per connection as "not available"; behavior otherwise unchanged.
- [Repeat arrives while the link is still bad] → no worse than today; the parameter log will show it.
- [Throughput-optimized parameters raise radio use alongside Bluetooth headphones on the combo adapter] → watch the log and the headphones; fall back to balanced if audio stutters (one constant).

## Migration Plan

Service-only change; ships with the next `npm run dist`. No settings or protocol migration. Rollback = install the previous installer.
