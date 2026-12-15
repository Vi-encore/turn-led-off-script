## ADDED Requirements

### Requirement: Hardened executable
The installed app's exe MUST NOT run as a plain Node.js runtime and MUST ignore the `NODE_OPTIONS` environment variable and Node's `--inspect` arguments. It SHALL load its code only from its own app archive and SHALL refuse to start when the archive's contents were changed after the build.

#### Scenario: Started as Node
- **WHEN** the installed exe is started with `ELECTRON_RUN_AS_NODE=1`
- **THEN** it does not run as Node.js

#### Scenario: Debug arguments
- **WHEN** the installed exe is started with `--inspect`
- **THEN** no debugger port is opened

#### Scenario: Changed app archive
- **WHEN** the files inside the installed `app.asar` were changed after the build
- **THEN** the app does not start
