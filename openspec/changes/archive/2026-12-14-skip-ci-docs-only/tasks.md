# Tasks

## 1. Workflow

- [x] 1.1 Add a `changes` job to `.github/workflows/ci.yml` (ubuntu-latest, read-only) that outputs `code=false` only for a pull request whose changed files all match `openspec/**`, `docs/**` or `*.md`; verify the script locally against sample file lists (docs-only, mixed, workflow-only, empty)
- [x] 1.2 Make `service` and `app` depend on it with a condition that skips them only when the listing succeeded and said `code=false`, and runs them when it failed; verify with `openspec validate --specs --strict` and by reading the conditions against each spec scenario

## 2. Docs

- [x] 2.1 Describe the rule in README (Continuous integration), `CLAUDE.md` (CI rule) and the walkthrough's CI part; verify the patterns named there match the workflow

## 3. Integration checks

- [x] 3.1 Open the PR for this change (it touches a workflow, so both checks must run in full and pass); verify on the PR's checks page
