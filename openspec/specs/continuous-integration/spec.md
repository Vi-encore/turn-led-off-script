# continuous-integration Specification

## Purpose

Check every pull request and every change on `main` automatically, so broken service or app code is found before it is merged and before an installer is built from it.

## Requirements

### Requirement: Checks on pull requests and main
The repository SHALL run its automated checks for every pull request that targets `main`, on every new push to that pull request, and on every push to `main`. Each check SHALL appear on the pull request as a separate status with a pass or fail result.

#### Scenario: Pull request opened
- **WHEN** a pull request to `main` is opened or gets a new commit
- **THEN** the service check and the app check start and their results appear on the pull request

#### Scenario: Merge into main
- **WHEN** a commit lands on `main`
- **THEN** the same checks run for that commit

### Requirement: Service check
The service check SHALL install the service's runtime and development requirements and run the whole service test suite on Windows. It SHALL fail when any test fails or cannot be collected.

#### Scenario: Failing service test
- **WHEN** a pull request breaks a test in `tests/`
- **THEN** the service check fails and its log names the failing test

### Requirement: App check
The app check SHALL install the app's locked dependencies, run the type check and run the whole app test suite on Windows. It SHALL fail when the type check reports an error or any test fails.

#### Scenario: Type error
- **WHEN** a pull request introduces a TypeScript type error in `app/`
- **THEN** the app check fails at the type check step

#### Scenario: Failing app test
- **WHEN** a pull request breaks a test in `app/src`
- **THEN** the app check fails and its log names the failing test

### Requirement: Real service in the app check
The app check SHALL run the integration test that starts the real LED service from the checked-out code. It SHALL NOT need Bluetooth hardware, a real strip or the author's settings: the test uses a released fake strip and scratch data and log folders.

#### Scenario: Runner without Bluetooth
- **WHEN** the app check runs on a hosted runner that has no Bluetooth adapter
- **THEN** the real-service test runs (it is not skipped) and passes

### Requirement: Superseded runs are cancelled
When a newer commit is pushed to the same pull request while its checks are still running, the older run SHALL be cancelled. Runs on `main` SHALL NOT be cancelled.

#### Scenario: Two quick pushes
- **WHEN** the author pushes twice to a pull request within a minute
- **THEN** only the checks for the newer commit run to the end

### Requirement: Least privilege and no secrets
The checks SHALL only read the repository. They SHALL NOT use repository secrets or tokens beyond the read-only token that GitHub provides, so pull requests from forks are checked without exposing anything.

#### Scenario: Pull request from a fork
- **WHEN** someone opens a pull request from a fork
- **THEN** the checks run with read-only access and no secrets
