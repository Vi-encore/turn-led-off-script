# Spec Delta

## MODIFIED Requirements

### Requirement: Checks on pull requests and main
The repository SHALL run its automated checks for every pull request that targets `main`, on every new push to that pull request, and on every push to `main`. Each check SHALL appear on the pull request as a separate status with a pass or fail result. A pull request that changes only documentation or planning files MAY skip the service and app checks as described in "Documentation-only pull requests".

#### Scenario: Pull request opened
- **WHEN** a pull request to `main` that changes code is opened or gets a new commit
- **THEN** the service check and the app check start and their results appear on the pull request

#### Scenario: Merge into main
- **WHEN** a commit lands on `main`
- **THEN** the same checks run for that commit

## ADDED Requirements

### Requirement: Documentation-only pull requests
When every file a pull request changes is under `openspec/` or `docs/`, or is a Markdown (`.md`) file, the service and app checks SHALL be skipped and SHALL report success, so the pull request can be merged without waiting for them. Any other changed file, including a workflow file, SHALL run both checks in full. Pushes to `main`, manual runs and runs started by the release workflow SHALL always run both checks.

#### Scenario: Archive pull request
- **WHEN** a pull request only moves an OpenSpec change into the archive and updates `openspec/specs/`
- **THEN** the service and app checks show as skipped and successful, and the pull request can be merged

#### Scenario: Docs and code together
- **WHEN** a pull request changes `README.md` and a file in `app/src`
- **THEN** both checks run in full

#### Scenario: Workflow change
- **WHEN** a pull request changes only `.github/workflows/ci.yml`
- **THEN** both checks run in full

#### Scenario: Release
- **WHEN** the release workflow runs the checks for a tagged commit
- **THEN** both checks run in full, whatever files the commit changed

### Requirement: File listing fails safe
If the step that lists a pull request's changed files fails, the service and app checks SHALL run in full rather than be skipped.

#### Scenario: Listing error
- **WHEN** the changed-files step fails on a pull request
- **THEN** the service and app checks still run
