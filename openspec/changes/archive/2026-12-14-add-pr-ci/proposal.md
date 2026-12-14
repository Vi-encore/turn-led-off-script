# Proposal

## Why

Nothing checks a pull request before it is merged into `main`. The service tests, the app tests and the type check run only when someone remembers to run them locally. The repository is public, so GitHub Actions minutes on hosted runners are free. A CI run on every PR catches broken code before it reaches `main`, and from `main` it reaches the installer.

## What Changes

- Add a CI workflow (`.github/workflows/ci.yml`) that runs on every pull request to `main` and on every push to `main`:
  - **service** job: installs `requirements.txt` and `requirements-dev.txt` and runs `python -m pytest`.
  - **app** job: runs `npm ci`, `npm run typecheck` and `npm test` in `app/`. It also installs the service's runtime requirements, so the integration test that starts the real service (with a released fake strip, no Bluetooth) runs instead of being skipped.
- Both jobs run on Windows runners and cache pip and npm downloads. A newer push to the same PR cancels the older run.
- README: a development section that says what runs on a PR and how to read the results. `CLAUDE.md`: a short note about CI.
- Update the "Next" item in `openspec/config.yaml`: part (1) is done. Part (2), the AI review comment through GitHub Models, cannot be built as planned: GitHub retired GitHub Models (and its inference API) on 2026-07-30, and `actions/ai-inference` now needs a GitHub Copilot token. The author decided (2026-12-14) to go without an automated AI review: the deeper review stays local (`/code-review`). The docs describe how an AI review could be added later.
- Out of scope: the release workflow on `vX.Y.Z` tags (a separate change), and making CI a required check (the author sets that in the "Protect main" ruleset in GitHub).

## Capabilities

### New Capabilities
- `continuous-integration`: automated checks GitHub runs for pull requests and for `main`: which checks, when they run, on which OS, and how their results are reported.

### Modified Capabilities
<!-- none: no app or service behavior changes -->

## Impact

- New files: `.github/workflows/ci.yml`.
- Docs: `README.md`, `CLAUDE.md`, `docs/app/walkthrough.md` (why the workflow is built this way), `openspec/config.yaml` (the plan).
- No changes to app or service code and no new runtime dependencies.
- PRs gain two status checks, `CI / service` and `CI / app`.
