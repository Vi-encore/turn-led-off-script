# Tasks

## 1. Privacy check script

- [x] 1.1 Add `packaging/check_release.py`: reads `REAL_STRIP_MAC`, scans the given folders for the address (upper/lower case, `:`/`-`/no separator, UTF-8 and UTF-16LE, across chunk boundaries) and for files named `.env`/`settings.json`; prints paths only; exit code 1 on a finding or a missing/invalid secret. Verify by running it on an empty scratch folder with the test address `12:34:56:78:9A:BC`
- [x] 1.2 Add `tests/test_check_release.py` with the test address only: clean folder passes; each address form is found; a match across a chunk boundary is found; `.env` and `settings.json` are found; missing/invalid secret fails; the output never contains the address. Verify with `.venv\Scripts\python -m pytest`

## 2. Reusable CI

- [x] 2.1 Add `workflow_call` to `ci.yml` and change its concurrency group to `${{ github.workflow }}-…`. Verify the YAML parses and the PR's own `CI / service` and `CI / app` checks still run and pass

## 3. Release workflow

- [x] 3.1 Check locally (scratch worktree build, no changes to the author's install) whether electron-builder packages without `node_modules/electron/dist` after `npm ci`; record the answer in the walkthrough and add `node node_modules/electron/install.js` to the workflow only if needed
- [x] 3.2 Run `npm run dist -- --publish never` locally with `LED_SERVICE_PYTHON` pointing at the repo `.venv`, then `check_release.py` with the real address from `.env` (in the environment only) on `app/dist/win-unpacked` and `dist/led-service`; verify it passes and prints no address
- [x] 3.3 Add `.github/workflows/release.yml` with jobs `verify`, `ci`, `build`, `publish` as in design.md (tag/version/main checks, `--publish never`, privacy check, rename, upload artifact for 7 days, draft release with `--verify-tag --generate-notes`, `contents: write` only on `publish`). Verify the tag/version check commands locally against `origin/main` (a commit on main passes, a branch-only commit fails, a wrong version fails)

## 4. Docs

- [x] 4.1 Update `docs/app/walkthrough.md`: rewrite "Releases" in section 10 for the new flow, and add a section on the release workflow (jobs, why they are split, privacy check, draft, dry run, how to undo a wrong tag); mention `workflow_call` in section 11. Verify every file and command it names exists
- [x] 4.2 Update `README.md` (release flow for developers; remove the item from "Next"), `CLAUDE.md` (Layout: `release.yml`, `check_release.py`; Releases rule), and `openspec/config.yaml` (CI/releases done, next item). Verify links with a read-through and `openspec validate --specs --strict`

## 5. Verification

- [x] 5.1 `openspec validate add-release-workflow --strict` and `openspec validate --specs --strict` pass
- [x] 5.2 Before any push: `git log -p origin/main..HEAD` contains no real strip address (compare against `.env` locally)
- [x] 5.3 PR opened when the author asks; `CI / service` and `CI / app` green
- [x] 5.4 After merge and after the author adds the `REAL_STRIP_MAC` secret: manual run of "Release" on `main` succeeds, no release or tag is created, and the artifact `LED-Strip-Setup-0.1.0.exe` is downloadable
  - Done 2026-12-14: run 49367954129 on main (e2f59f3), about 3 min (build about 2 min); privacy check passed on 182 files; `publish` skipped; artifact `LED-Strip-Setup-0.1.0` (122 MB); no new release or tag.

## Workflow follow-up

- Version bump to 0.2.0 in its own PR, then tag `v0.2.0` and publish the draft, only when the author says so.
- Archive the change after the dry run succeeds.
