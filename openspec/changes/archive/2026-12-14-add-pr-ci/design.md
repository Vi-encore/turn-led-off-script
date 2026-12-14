# Design

## Context

- The service is Windows-only. `service/night_light.py` imports `winreg` at module level, `service/power_events.py` uses `ctypes.wintypes`, and `requirements.txt` has `pywin32`, which installs only on Windows. bleak pulls in the WinRT packages on Windows.
- `app/src/main/serviceProcess.test.ts` has the only integration test that starts the real service: `python -m service --no-power-events --data-dir <tmp> --log-dir <tmp>`, with one strip `00:11:22:33:44:55` in the `released` state, so it never connects over Bluetooth. It is skipped when the Python program is missing. Without `LED_SERVICE_PYTHON` the program is `<repo>/.venv/Scripts/python.exe`. The other "real service" test (the built `led-service.exe`) is skipped unless `dist/led-service` exists. `serviceClient.test.ts` and `supervisor.test.ts` use fake children only.
- The service already handles a PC without Night Light data: when the registry key cannot be read, Night Light counts as "off" (logged once).
- App tests do not import `electron`. They run in Node (jsdom for the renderer).
- Development uses Python 3.13 and Node 24. `app/package-lock.json` is committed. There is no `.github/` folder yet.

## Goals / Non-Goals

**Goals:**
- Fast, cached, read-only checks that match what the author runs locally.
- The real-service integration test runs in CI instead of being silently skipped.

**Non-Goals:**
- Building the installer or `led-service.exe` in CI (that belongs to the release workflow).
- Linting or formatting checks: the project has none set up yet.
- A matrix of Python or Node versions: there is one supported setup.

## Decisions

### 1. One workflow with two parallel jobs, both on `windows-latest`
The `service` job and the `app` job run in parallel, so a failure points at one part and the wall time is that of the slower job. Both need Windows: pytest imports `winreg` and `pywin32`, and the app job starts the real service. *Alternative:* run the app job on `ubuntu-latest`, which is faster and cheaper. That would skip the real-service test and run the path-handling tests (`join('C:\\repo', …)`) on a different OS than the product. Minutes are free for a public repo, so we keep one OS.

### 2. The app job sets up Python too and points `LED_SERVICE_PYTHON` at it
`actions/setup-python` (3.13) installs `requirements.txt` only (no PyInstaller), and the job exports `LED_SERVICE_PYTHON: ${{ steps.python.outputs.python-path }}` for `npm test`. This uses the override the app already has, so no test or app code changes. *Alternative:* create a `.venv` in the runner's checkout so the default path works. That costs an extra step and the venv's packages could not be cached the same way. A guard step fails the job if the interpreter does not exist, so a broken setup cannot turn the test into a silent skip.

### 3. Caching through the setup actions
`setup-python` with `cache: pip` (keyed on `requirements*.txt`) and `setup-node` with `cache: npm` and `cache-dependency-path: app/package-lock.json`. These are the built-in caches, so no extra `actions/cache` steps. npm 11 does not run dependencies' install scripts unless they are approved, so `npm ci` does not download the Electron binary. The tests do not need it (they never import `electron`), and the type check uses only Electron's type definitions. Verified locally with npm 11.19: typecheck clean, 320 tests pass, the real-service test runs.

### 4. Triggers, concurrency, permissions
- `on: pull_request: branches: [main]` and `push: branches: [main]`, plus `workflow_dispatch` for a manual rerun.
- `concurrency: group: ci-${{ github.event.pull_request.number || github.sha }}`, `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`. Pushes to a PR cancel the older run. Each `main` commit gets its own group, so no `main` run is cancelled.
- `permissions: contents: read` at the workflow level. The job uses no secrets.
- `timeout-minutes: 15` per job, so a hung service test cannot burn hours.

### 5. Pinned versions
Python `3.13` and Node `24`, the same as development. Actions are pinned to their current major tags (checked when the workflow is written). The project has no outside contributors, so a full SHA pin is not worth the upkeep.

### 6. Job and step names
The jobs are named `service` and `app`, and each command is its own step (`pytest`, `typecheck`, `test`). The PR's checks list then shows `CI / service` and `CI / app`, and a failed step's name shows what broke. These two names are also what the author would add to the "Protect main" ruleset as required checks.

## Risks / Trade-offs

- [The real-service test is slower or flaky on a cold runner: it waits up to 20 s for `ready`] → the test's own 30 s timeout stays; if it turns out flaky, the follow-up is to raise its timeout, not to skip it.
- [bleak or WinRT behaves differently on a server image without Bluetooth] → the test uses a released strip and the service does not scan at startup; the first CI run on the PR confirms it, and the result is recorded in the walkthrough.
- [Windows runners are slower than Linux] → acceptable: about 2–4 minutes per job with caches.
- [The "AI review" half of the plan is dropped] → the author's decision is recorded in `openspec/config.yaml`; the walkthrough lists the ways to add one later.
