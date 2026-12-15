## ADDED Requirements

### Requirement: Pinned actions and packages
The checks SHALL use GitHub Actions referenced by full commit SHA and the repository's pinned Python package versions, the same ones a release uses.

#### Scenario: Action tag moved
- **WHEN** an action's version tag is moved to another commit upstream
- **THEN** the checks keep running the commit named in the workflow
