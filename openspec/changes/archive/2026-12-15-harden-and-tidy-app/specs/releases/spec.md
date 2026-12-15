## ADDED Requirements

### Requirement: Pinned build inputs
A release SHALL be built from inputs fixed in the repository: exact Python package versions (including indirect packages), the npm lockfile, and GitHub Actions referenced by full commit SHA. A release run MUST NOT pick up a newer package or action version than the tagged commit names.

#### Scenario: New upstream version
- **WHEN** a dependency or an action publishes a new version after the tag was pushed
- **THEN** the release run still builds with the versions named in the tagged commit
