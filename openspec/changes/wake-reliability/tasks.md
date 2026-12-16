# Tasks

## 1. Fresh connection after waking

- [x] 1.1 In `service/led.py`, run each `client.connect()` as a cancellable attempt task and add `LedConnection.wake()`: drop an established connection, cancel an attempt in progress (disconnecting its client, errors ignored), retry at once without backoff; cancellation by `stop()` still ends the loop. Verify: new tests in `tests/test_led.py` — an attempt hanging across "sleep" is cancelled by `wake()` and a second client connects; `wake()` during a backoff delay retries at once; `stop()` during an attempt still finishes cleanly.
- [x] 1.2 Remove `reconnect_now()` and replace `test_reconnect_now_keeps_an_attempt_in_progress` with the `wake()` behavior; keep the "drops an established connection" test on `wake()`. Verify: `.venv\Scripts\python -m pytest tests/test_led.py` passes.

## 2. Link parameters

- [x] 2.1 In `service/direct_client.py`, add a guarded accessor for the WinRT `BluetoothLEDevice` (`_inner._backend._requester`, `None` if any step is missing) and `link_parameters()` (interval ms, latency, supervision timeout ms), `request_fast_link()` (throughput-optimized; keep the request object, close it on `disconnect()`), `watch_link(callback)` (token removed on `disconnect()`). Verify: tests in `tests/test_direct_client.py` with a fake requester: unit conversion, request object kept and closed, missing attribute → `None`/`False` without raising.
- [x] 2.2 In `LedConnection`, after a successful connect, call these methods when the client has them: request fast parameters, log the parameters (Ukrainian), and log every change Windows reports; log "not available" once per connection when they cannot be read. Verify: tests in `tests/test_led.py` with a `FakeClient` that has / lacks the methods — the log contains the values, a missing API only warns, commands still work.

## 3. Repeated power-on after waking

- [x] 3.1 In `service/app.py`, make `on_resume` call `led.wake()` and spawn `_wake_power_on(led)`: power on with `SLOW_BLUETOOTH_TIMEOUT`, wait `WAKE_REPEAT_DELAY` (5 s, injectable for tests), then send power on again only if `led.power is True` and the strip is not released. Verify: tests in `tests/test_app.py` — two power-on writes after a wake; one when the user turns the strip off before the repeat; none for a released strip; a manual `power` command writes once.

## 4. Docs and checks

- [x] 4.1 Update `docs/service/walkthrough.md` (connection task section and power events section): why the attempt from before sleep is cancelled, why the request object must be kept, why throughput-optimized, why only the wake power-on is repeated, how to read the new log lines. Verify: the sections describe the shipped behavior.
- [x] 4.2 Run the full checks. Verify: `.venv\Scripts\python -m pytest` passes, `openspec validate wake-reliability --strict` passes, and a short run of the real service with no strip (`MAC_ADDRESS` set empty so the `.env` fallback is not used, scratch `--data-dir`/`--log-dir`, `--no-power-events`) starts and stops without errors.

## 5. Review fixes

- [x] 5.1 Skip the wake repeat while a power command is pending (`LedConnection.has_pending`). Verify: `test_resume_repeat_does_not_override_a_pending_off` fails without the check and passes with it.
- [x] 5.2 A connection lost within `stable_after` (5 s) without a requested reconnect waits the backoff delay instead of reconnecting at once. Verify: `test_connection_that_drops_at_once_backs_off`, `test_stable_connection_resets_the_backoff`.
- [x] 5.3 `request_fast_link()` returns `None` when the request is unavailable and the log tells it apart from a refusal; the wake log no longer claims when the attempt started. Verify: `test_fast_link_not_available_is_logged_as_such` and the direct-client tests.

## Workflow follow-up

- Build the installer with `npm run dist`; the author installs it and reports the next wake, then the new link log lines are reviewed.
- PR to `main`, then archive the change.
