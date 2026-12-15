# releases Specification

## Purpose

Build, check and publish each version of LED Strip as a GitHub Release automatically from a version tag on `main`, so every published installer comes from a tested commit and contains nothing private.

## Requirements

### Requirement: Release started by a version tag
Pushing a tag of the form `vX.Y.Z` SHALL start a release run for the tagged commit. The run SHALL end with a draft GitHub Release named after that version, or fail without creating one.

#### Scenario: Tag pushed
- **WHEN** the author pushes the tag `v0.2.0` on a commit of `main` whose `app/package.json` has version `0.2.0`
- **THEN** a release run starts for that commit and, when every step passes, a draft release `v0.2.0` exists

### Requirement: Tag matches main and the app version
Before building, the release run SHALL fail if the tagged commit is not part of `main`, or if the tag is not `v` followed by the `version` in `app/package.json` of that commit.

#### Scenario: Tag on a branch commit
- **WHEN** a `vX.Y.Z` tag is pushed on a commit that is not on `main`
- **THEN** the run fails before building, and its log says the commit is not on `main`

#### Scenario: Version not bumped
- **WHEN** the tag `v0.3.0` is pushed on a commit whose `app/package.json` still says `0.2.0`
- **THEN** the run fails before building, and its log names both versions

### Requirement: Tests before building
The release run SHALL run the same service and app checks as continuous integration on the tagged commit, and SHALL NOT build or publish anything if one of them fails.

#### Scenario: Failing test on the tagged commit
- **WHEN** a test fails on the tagged commit
- **THEN** the run stops with that check failed, and no installer is built or released

### Requirement: Installer built on a clean runner
The release run SHALL build the installer from the tagged commit with the repository's build command on a fresh hosted Windows runner, not on the author's PC. The build itself SHALL NOT publish anything.

#### Scenario: Build on the runner
- **WHEN** the checks pass
- **THEN** the runner builds the service and the app into one installer for the tagged version

### Requirement: Privacy check before publishing
The release run SHALL fail before publishing if the real strip address, read from a repository secret, appears in any built file of the app or the service, in upper or lower case, with `:` or `-` or no separators. It SHALL also fail if a `.env` or `settings.json` file is part of the build, or if the secret is not set. The address MUST NOT appear in any log, file or artifact of the run.

#### Scenario: Address in the build
- **WHEN** a built file contains the real strip address
- **THEN** the run fails, its log names the file but not the address, and no release is created

#### Scenario: Settings file in the build
- **WHEN** the build contains a file named `.env` or `settings.json`
- **THEN** the run fails and its log names the file

#### Scenario: Secret missing
- **WHEN** the repository has no strip address secret
- **THEN** the run fails at the privacy check and says the secret must be added

### Requirement: Release asset name
The release SHALL have exactly one asset, the installer named `LED-Strip-Setup-X.Y.Z.exe`, and notes generated from the pull requests since the previous release.

#### Scenario: Draft release contents
- **WHEN** a release run for `v0.2.0` succeeds
- **THEN** the draft release `v0.2.0` has the asset `LED-Strip-Setup-0.2.0.exe` and generated notes

### Requirement: Draft published by the author
The release run SHALL create the release as a draft. It becomes public and the latest release only when the author publishes it. A run SHALL fail rather than change a release that already exists for the tag.

#### Scenario: Author publishes
- **WHEN** the author opens the draft and publishes it
- **THEN** it is the latest release, and the README's link to the latest release offers its installer

#### Scenario: Release already exists
- **WHEN** a release for the tag already exists, draft or published
- **THEN** the run fails at the publishing step and the existing release is unchanged

### Requirement: Dry run
The author SHALL be able to start the release workflow by hand on any branch. A manual run SHALL do the version checks that apply without a tag, the tests, the build and the privacy check, and SHALL NOT create a tag or a release.

#### Scenario: Manual run on main
- **WHEN** the author starts the workflow by hand on `main`
- **THEN** the run builds and checks the installer for the version in `app/package.json`, and no release or tag is created

### Requirement: Installer kept as a run artifact
Every successful release run, manual or tag-started, SHALL keep the renamed installer as a downloadable artifact of the run for at least 7 days.

#### Scenario: Try before tagging
- **WHEN** a manual run succeeds
- **THEN** its page offers `LED-Strip-Setup-X.Y.Z.exe` for download

### Requirement: Least privilege
Only the step that creates the release SHALL be able to write to the repository, and it SHALL NOT have the strip address secret. The steps that test and build SHALL only read the repository.

#### Scenario: Build step permissions
- **WHEN** the build and privacy check run
- **THEN** they run with a read-only token

### Requirement: Pinned build inputs
A release SHALL be built from inputs fixed in the repository: exact Python package versions (including indirect packages), the npm lockfile, and GitHub Actions referenced by full commit SHA. A release run MUST NOT pick up a newer package or action version than the tagged commit names.

#### Scenario: New upstream version
- **WHEN** a dependency or an action publishes a new version after the tag was pushed
- **THEN** the release run still builds with the versions named in the tagged commit
