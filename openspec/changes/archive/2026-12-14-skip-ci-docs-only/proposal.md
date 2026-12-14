# Proposal

## Why

Every pull request waits several minutes for the two Windows checks, even when it only archives an OpenSpec change or edits docs, where no test can fail. Both checks are required by the "Protect main" ruleset, so they cannot simply be switched off for such pull requests: a workflow that does not run leaves its required checks waiting forever.

## What Changes

- A small first job in `ci.yml` lists the files a pull request changes. When every changed file is documentation or planning (`openspec/**`, `docs/**`, any `*.md`), the service and app checks are skipped. GitHub reports a job skipped by its condition as successful, so the required checks pass and the pull request can be merged.
- Anything else, including changes to the workflows themselves, runs the full checks.
- Pushes to `main`, manual runs and the release workflow's call always run the full checks.
- If the file listing itself fails, the full checks run (fail safe).
- Docs: README, `CLAUDE.md` and the walkthrough describe the rule.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `continuous-integration`: pull requests that change only documentation or planning files skip the service and app checks; everything else is checked as before.

## Impact

- `.github/workflows/ci.yml` (new `changes` job, conditions on `service` and `app`).
- `README.md`, `CLAUDE.md`, `docs/app/walkthrough.md`.
- No change to the service, the app, the release workflow or the ruleset.
