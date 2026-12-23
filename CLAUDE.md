# CLAUDE.md

Windows 10/11 app for ELK-BLEDOM Bluetooth LE LED strips. It has two parts:

- **`service/`**: a Python sidecar (bleak, WinRT under the hood). It keeps a connection to every strip, follows Windows Night Light, and turns the strips off on shutdown and sleep. It speaks JSON lines over stdin/stdout, protocol v2.
- **`app/`**: an Electron + React (Vite) app. It spawns the service and shows the main window and the tray popup.

See [README.md](README.md) for setup and usage. The project context and the plan are in [openspec/config.yaml](openspec/config.yaml).

## Layout

| Path | What |
| --- | --- |
| `service/` | Python service (`python -m service`) |
| `tests/` | pytest tests for the service |
| `app/src/main` | Electron main process: service supervisor, IPC, tray, autostart, settings. Tests sit next to the code (`*.test.ts`) |
| `app/src/renderer` | React UI (uk + en), and `capture.html`: the hidden page that captures the screen for screen color |
| `app/src/shared` | Protocol and strip types shared by main and renderer; the screen color math |
| `packaging/` | PyInstaller entry and build script for `led-service.exe`; `check_release.py`, the privacy check before a release |
| `app/resources/` | Installer icon and NSIS include |
| `scripts/` | Hardware diagnostics |
| `openspec/` | Specs (`specs/`), active changes (`changes/`), archive |
| `docs/service`, `docs/app` | Walkthroughs that explain why each API or pattern was chosen |
| `.github/workflows` | CI (`ci.yml`): pytest, app typecheck and tests on every PR and push to `main`. Release (`release.yml`): builds and drafts a release for a `vX.Y.Z` tag |

## Commands

Python commands run from the repo root with `.venv`:

```bash
.venv\Scripts\python -m pytest              # service tests
.venv\Scripts\python -m service --help      # run the service on its own
```

App commands run in `app/`:

```bash
npm run dev         # development with hot reload
npm test            # vitest (includes one test that starts the real service)
npm run typecheck
npm run dist        # led-service.exe + app + NSIS installer into app/dist
```

Specs: `openspec validate --specs --strict`.

## Working rules

- **Languages:** chat with the author in Ukrainian. Code, comments, specs and docs are in English. The UI is in Ukrainian and English. Service log messages stay in Ukrainian.
- **Who writes the code:** Claude implements the code and explains its choices, both in chat and in the walkthroughs under `docs/`.
- **Workflow:** spec-driven with OpenSpec: propose a change, apply it, then archive it. Keep the docs, README and specs in step with the code.
- **Git:** `main` is the working branch. Each change goes on its own branch and reaches `main` through a PR (merge commit). `legacy` keeps the old scripts; do not change it. Commit, push and open a PR only when the author asks.
- **Secrets:** never commit `.env`. The real strip MAC address must not appear in any committed file; tests and docs use `12:34:56:78:9A:BC`. Before every push, check the new commits for the real address. Never push the local `backup/*` branches.
- **The author runs the installed app** (`%LOCALAPPDATA%\Programs\LED Strip`), and the startup task points at it. Code changes reach the author only through `npm run dist` and running the new installer.
- **Testing without touching the author's setup:**
  - use a scratch `--user-data-dir`, a scratch `LOCALAPPDATA` and fake strips;
  - do not stop the author's running app or service, nor change the real startup task;
  - stop only processes you started;
  - Bluetooth cannot be turned off on this PC.
- **CI:** every PR runs `CI / service` (pytest) and `CI / app` (`npm ci`, typecheck, `npm test` with the real service through `LED_SERVICE_PYTHON`) on Windows runners. The "Protect main" ruleset requires both (`service`, `app`) to pass on a branch that is up to date with `main`, so GitHub blocks the merge until they are green. A PR that changes only `openspec/**`, `docs/**` or `*.md` files skips both (they report *Skipped*, which counts as passed). There is no automated AI review (GitHub Models was retired); use `/code-review` locally for big changes.
- **Releases:** GitHub Releases with tags `vX.Y.Z` on `main`, built by `release.yml`: bump `version` in `app/package.json` by PR → merge → push tag `vX.Y.Z` on `main` → the workflow creates a draft with `LED-Strip-Setup-X.Y.Z.exe` → the author publishes it. Pushing a tag publishes it publicly: tag only when the author says so. The privacy check needs the repo secret `REAL_STRIP_MAC`. A manual run is a dry run.
