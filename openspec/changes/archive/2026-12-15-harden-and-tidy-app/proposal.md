# Proposal

## Why

A code review (2026-12-15) found no critical vulnerabilities. It did find gaps in the Electron hardening, unpinned build inputs, and repeated code in the renderer. Today a window can navigate away from the app's own page and keep the LED API. The packaged exe can still run as plain Node. A release builds with whatever Python packages and action versions exist on that day. In the renderer, the same switch, busy state and lookups are written out five or more times. This change fixes all of these together, before the screen-color sync work adds more UI on top.

## What Changes

- **Navigation lock:** every window refuses to navigate away from the app's own page. New windows are already refused.
- **IPC sender check:** the main process answers an IPC call only when it comes from the app's own page in one of its own windows.
- **Electron fuses:** the installer's exe is built with `RunAsNode`, `NODE_OPTIONS` and the `--inspect` arguments turned off, loads the app only from its `app.asar`, and checks that archive's integrity.
- **Pinned build inputs:**
  - `requirements.txt` and `requirements-dev.txt` pin exact versions, including transitive packages;
  - GitHub Actions are pinned by commit SHA (the tag kept as a comment);
  - `npm audit fix` updates the build-only `tar` and `electron-builder` dependencies.
- **Shared constants and helpers:** the default scan length, the window background colors, the timeouts, the main window size and `flagsOp` get one definition each. Lookups by strip address or group id go through shared helpers. `tabView` and `useControls` stop repeating passes over the arrays.
- **Reusable renderer components:**
  - `Switch`, `SwitchCard`, the `useBusyAction` hook and `TabControls` replace the repeated markup and state;
  - `StripsSection`, `InlineEdit` and `AddStripDialog` are split so each component has its own file, and pure helpers move to `lib/`.
- No visible behavior changes apart from the security points above.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `control-window`: "Window isolation" also requires that windows stay on the app's page and that only the app's page can call the LED API.
- `installation`: new requirement "Hardened executable": the installed exe cannot be run as Node, cannot be inspected through Node's debug arguments, and loads only its own checked app archive.
- `releases`: new requirement "Pinned build inputs": a release builds with pinned Python packages, npm lockfile versions and actions pinned by commit.
- `continuous-integration`: new requirement "Pinned actions and packages": the checks use the same pinned actions and Python packages.

## Impact

- `app/src/main/index.ts`, `app/src/main/ipc.ts` (sender check), `app/electron-builder.yml` (fuses), `app/package-lock.json`.
- `requirements.txt`, `requirements-dev.txt`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`.
- `app/src/shared/` (constants, `flagsOp`, lookup helpers), `app/src/renderer/src/components/*`, `app/src/renderer/src/lib/*`, `App.tsx`, `Popup.tsx` and their tests.
- `docs/app/walkthrough.md` (security and component sections), `README.md` if it mentions dependency setup.
- No protocol change. No change to the service code apart from its pinned dependencies.
