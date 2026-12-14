# Proposal

## Why

Releases are made by hand: build `npm run dist` on the author's PC from a clean `main`, search the build for the real strip address, rename the installer, create the GitHub Release. Each step can be forgotten or done on the wrong commit, and the build depends on whatever is installed on that PC. With CI in place (PR #5), the same hosted Windows runners can build and check the installer from the tagged commit, so the next release, 0.2.0, can be the first one made this way.

## What Changes

- New workflow `.github/workflows/release.yml`, started by pushing a `vX.Y.Z` tag, and by hand (`workflow_dispatch`) for a dry run that builds and checks but publishes nothing.
- Before building, the workflow fails if the tagged commit is not on `main` or the tag is not `v` + the `version` in `app/package.json`.
- The release reuses the CI checks (`service`, `app`) on the tagged commit: `ci.yml` becomes callable from another workflow, so the steps are not copied.
- The build job runs `npm run dist` on `windows-latest` with Python 3.13 and Node 24, as CI does, and never lets electron-builder publish anything itself.
- A privacy check fails the release if the real strip address (repository secret `REAL_STRIP_MAC`, set by the author in GitHub settings) appears anywhere in the built app or service, or if a `.env` or `settings.json` file is in the build. The address is never written to any file or log.
- The installer is renamed to `LED-Strip-Setup-X.Y.Z.exe` and attached to a **draft** GitHub Release with generated notes; the author reviews it and publishes it by hand. Only this last job can write to the repository.
- Every run (also the dry run) keeps the installer as a workflow artifact for a few days, so it can be tried before tagging.
- Docs: the release flow (bump `version` in `app/package.json` by PR → merge → push tag `vX.Y.Z` on `main` → publish the draft) in `docs/app/walkthrough.md`, `README.md`, `CLAUDE.md` and `openspec/config.yaml`.

Not in this change: bumping the version to 0.2.0 (its own small PR before the release), code signing, auto-update, release notes written by hand.

## Capabilities

### New Capabilities
- `releases`: how a version is built, checked and published as a GitHub Release from a tag on `main`, including the dry run and the privacy check.

### Modified Capabilities

None. The CI checks keep their behavior on pull requests and `main`; being callable from the release workflow is an implementation detail. The installer build (`installation`) is unchanged.

## Impact

- New: `.github/workflows/release.yml`, `packaging/check_release.py` (privacy check) with tests in `tests/`.
- Changed: `.github/workflows/ci.yml` (adds a `workflow_call` trigger; its concurrency group gets the workflow name so a release run never waits on or cancels a CI run).
- Repository settings: secret `REAL_STRIP_MAC` (author). Tag pushes need the `gh` token's `workflow` scope (already added).
- Docs: `docs/app/walkthrough.md` (Releases, CI), `README.md`, `CLAUDE.md`, `openspec/config.yaml`.
- Actions minutes: free (public repository); a release run takes a few minutes longer than CI because of PyInstaller and NSIS compression.
