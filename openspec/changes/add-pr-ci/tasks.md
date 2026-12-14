# Tasks

## 1. CI workflow

- [x] 1.1 Look up the current major tags of `actions/checkout`, `actions/setup-python` and `actions/setup-node` (`gh api repos/<owner>/<repo>/releases/latest`) and note them for the workflow
- [x] 1.2 Write `.github/workflows/ci.yml` with the triggers, `concurrency`, `permissions: contents: read` and the `service` job (windows-latest, Python 3.13, pip cache, `pip install -r requirements.txt -r requirements-dev.txt` (the dev file does not include the runtime one), `python -m pytest`, timeout 15 min); verify it parses (`python -c "import yaml…"` or `actionlint` if available)
- [x] 1.3 Add the `app` job (windows-latest, Node 24 with npm cache on `app/package-lock.json`, Python 3.13 with `requirements.txt`, a guard step that the interpreter exists, `npm ci`, `npm run typecheck`, `npm test` with `LED_SERVICE_PYTHON` set to the setup-python interpreter); verify it parses
- [x] 1.4 Check locally that the app tests pass with `LED_SERVICE_PYTHON` pointing at a scratch venv that has only `requirements.txt` (not the repo `.venv`), and that the real-service test is reported as run, not skipped

## 2. Docs

- [x] 2.1 README: add a development section on CI (what runs on a PR, where to see results, how to rerun a failed job); verify the commands it names match `ci.yml`
- [x] 2.2 `CLAUDE.md`: a short CI note (the two checks and that they must be green before merging); verify the layout table lists `.github/workflows`
- [x] 2.3 `docs/app/walkthrough.md`: a section on the CI workflow that explains the decisions in design.md (Windows runners, `LED_SERVICE_PYTHON`, caching, concurrency, permissions); verify it matches the final workflow
- [x] 2.4 `docs/app/walkthrough.md`: a short "AI review: not automated" section: why (GitHub Models retired on 2026-07-30), and how it could be added (Copilot CLI through `actions/ai-inference` with a Copilot token secret, or another provider's API key as a secret), with the permissions, secret and fork caveats; verify each option names its sources
- [x] 2.5 `openspec/config.yaml`: mark part (1) as done and replace part (2) with the decision (no automated AI review; local `/code-review`; see the walkthrough); verify `openspec validate --specs --strict` passes

## 3. Verify on GitHub

- [ ] 3.1 After the author asks for a PR: push the branch (after checking the new commits for the real MAC address), open the PR, and confirm `CI / service` and `CI / app` both pass; if one fails, fix it or explain it in the PR
- [ ] 3.2 Confirm in the `app` job log that the real-service test ran (not skipped), and record the run time of each job in the walkthrough

## Workflow follow-up

- Ask the author whether to add `CI / service` and `CI / app` as required status checks in the "Protect main" ruleset (she sets it in GitHub).
- Archive the change after the PR is merged.
