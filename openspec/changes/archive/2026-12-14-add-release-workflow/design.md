# Design

## Context

- `ci.yml` has two jobs, `service` and `app`, on `windows-latest` (Python 3.13, Node 24, `contents: read`). Its concurrency group is `ci-<PR number or SHA>`.
- `npm run dist` (in `app/`) = `build:service` (PyInstaller via `app/scripts/build-service.mjs`, which honors `LED_SERVICE_PYTHON`) → `electron-vite build` → `electron-builder --win nsis`. Outputs: `dist/led-service/` at the repo root, `app/dist/win-unpacked/` and `app/dist/LED Strip Setup X.Y.Z.exe`.
- PyInstaller is in `requirements-dev.txt`.
- npm 11 does not run dependencies' install scripts without approval, so `npm ci` leaves `node_modules/electron` without its binary (CI does not need it).
- `workflow_dispatch` can only be started once the workflow file is on the default branch, so the first dry run happens after the PR is merged.

## Goals / Non-Goals

**Goals:** a tag push produces a draft release from a tested commit; a manual dry run produces the same installer as an artifact; the privacy check is a script that can also run locally.

**Non-Goals:** signing, auto-update, a build check on pull requests, caching electron-builder's downloads (releases are rare).

## Decisions

### Jobs

```
verify ──┐
ci (calls ci.yml) ──┼─> build ──> publish (tag push only)
```

1. **`verify`** (`contents: read`): checkout with full history; read `version` from `app/package.json` with `node -p`. On a tag push: fail unless `github.ref_name == "v$version"` and `git merge-base --is-ancestor $GITHUB_SHA origin/main`. On a manual run: no tag check; it prints the version that would be released. Outputs `version`.
2. **`ci`**: `uses: ./.github/workflows/ci.yml`. Reusing the file keeps one definition of the checks. Alternative considered: wait for the CI run of the same commit on `main` (via the checks API). Rejected: more code, and a manual run on a branch would have no such run.
3. **`build`** (`needs: [verify, ci]`, `contents: read`, gets `REAL_STRIP_MAC`): setup-node 24 + setup-python 3.13 as in `ci.yml`; `pip install -r requirements.txt -r requirements-dev.txt`; `npm ci`; `npm run dist -- --publish never` with `LED_SERVICE_PYTHON` set to setup-python's interpreter; privacy check; rename; `actions/upload-artifact@v7` (`retention-days: 7`, `if-no-files-found: error`).
4. **`publish`** (`needs: [verify, build]`, `if: github.event_name == 'push'`, `contents: write`, no secret, no checkout of build code beyond what `gh` needs): `actions/download-artifact@v8`, then `gh release create "$tag" LED-Strip-Setup-X.Y.Z.exe --draft --verify-tag --title "LED Strip X.Y.Z" --generate-notes`. `gh release create` fails if a release for the tag already exists, which is the wanted behavior. Splitting build and publish means the job that holds the secret cannot write, and the job that can write runs no build tools.

Workflow-level `permissions: contents: read`; `publish` raises it to `contents: write`. A called workflow cannot get more than its caller grants, so `ci.yml` stays read-only.

### `ci.yml` changes

- Add `workflow_call:` to `on`.
- Concurrency group becomes `${{ github.workflow }}-${{ github.event.pull_request.number || github.sha }}`. In a called workflow `github.workflow` is the caller's name ("Release"), so the release's checks never share a group with the CI run of the same commit on `main` (sharing would queue one behind the other). `cancel-in-progress` stays true only for `pull_request`.

### Electron binary

electron-builder needs Electron for packaging. It downloads its own Electron zip by version (read from `node_modules/electron/package.json`) into its cache, and does not use `node_modules/electron/dist`. To be verified locally in the first task; if it does need the binary, add an explicit step `node node_modules/electron/install.js` after `npm ci` instead of turning on all install scripts. Either way the walkthrough says which.

### `--publish never`

electron-builder publishes to GitHub on its own when it sees a CI tag build and a `GH_TOKEN`. The build job has no `GH_TOKEN`, but `--publish never` makes it explicit, so publishing only ever happens in `publish`. `npm run dist -- --publish never` appends the flag to the last command of the script, `electron-builder`.

### Privacy check: `packaging/check_release.py`

A Python script (stdlib only) rather than inline PowerShell, so it is testable with pytest and the author can run it on a local build:

- reads the address from the environment variable `REAL_STRIP_MAC`; exits with an error if it is empty or not 6 hex bytes;
- builds the byte patterns: hex digits upper and lower, separators `:`, `-` and none, each in ASCII/UTF-8 and UTF-16LE (Windows strings in binaries);
- scans every file under the given folders (`app/dist/win-unpacked`, `dist/led-service`) in chunks with an overlap, so a match across a chunk boundary is found; `app.asar` is an uncompressed archive, so its contents are scanned as they are;
- fails on any file named `.env` or `settings.json` (case-insensitive);
- prints only file paths and a count, never the address or the matched bytes.

The NSIS installer itself is LZMA-compressed, so scanning it would find nothing; it is built from exactly the scanned `win-unpacked` folder and `led-service`.

GitHub also masks secret values in logs, which is a second guard, not the first.

### Version source

`app/package.json` is the single source: electron-builder names the installer from it, and the tag must match it. The installer path after the build is `app/dist/LED Strip Setup ${version}.exe`; the build step fails if that file is missing.

## Risks / Trade-offs

- [Workflow only testable after merge] → the PR is reviewed and the CLI parts (script, tag logic) are tested locally; the first dry run on `main` follows right after merge, and fixes go through another PR, dry-run from its branch (`gh workflow run release.yml --ref <branch>` works once the file is on `main`).
- [Secret missing at first] → the dry run fails with a clear message; the author adds `REAL_STRIP_MAC` before it.
- [Tag pushed before the version bump] → `verify` fails; the author deletes the tag (`git push --delete origin vX.Y.Z`), bumps by PR, and tags again. No release is created.
- [A draft is forgotten] → drafts are only visible to collaborators; the walkthrough lists publishing the draft as the last step.
- [Build differs from the author's local builds] → same Python/Node major versions as CI; the dry run artifact lets the author install and try it before tagging.

## Migration Plan

1. Merge the PR (CI must be green).
2. Author adds the repository secret `REAL_STRIP_MAC`.
3. Manual run on `main` → green, artifact downloadable.
4. For 0.2.0: version bump PR → merge → `git tag v0.2.0 origin/main` → `git push origin v0.2.0` → review and publish the draft.

Rollback: delete `release.yml`; releases can still be made by hand as before.
