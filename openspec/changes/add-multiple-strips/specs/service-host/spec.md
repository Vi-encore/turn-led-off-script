# Spec Delta

## MODIFIED Requirements

### Requirement: Service start
When the app starts, it SHALL start exactly one LED service process and consider it usable only after receiving the `ready` event. Until then the window MUST show the service as starting, and control commands MUST NOT be sent.

#### Scenario: Normal start
- **WHEN** the app is launched
- **THEN** one service process is running, and after its `ready` event the window shows the state of every strip

#### Scenario: Unsupported protocol
- **WHEN** the `ready` event reports a protocol version other than 2
- **THEN** the app does not send commands and the window shows an error saying the service version is not supported

### Requirement: Startup settings
After every `ready` event, including after a restart of the service, the app SHALL first send the remembered strips, groups and their settings with `configure`, before any other command. Every change the user makes to strips, groups or their settings SHALL be remembered and sent with `configure` again.

#### Scenario: Sync disabled before launch
- **WHEN** Night Light is unchecked for every strip and group, Night Light is active and the app starts
- **THEN** the service does not turn any strip on

#### Scenario: Service restarted
- **WHEN** the service crashes and starts again
- **THEN** the app sends the same configuration again, and the strips reconnect without user action

## ADDED Requirements

### Requirement: Settings from the previous version
On the first start after the update, the app SHALL convert the remembered single strip into the new format: one strip without a name and without a group, with Night Light checked when sync was on, "turn off with the PC" checked and its connection switched on. When no strip is remembered, the app SHALL use the `MAC_ADDRESS` from the `.env` file, which the previous version used in that case. The app SHALL keep a copy of the old settings file. Without either, the list of strips SHALL be empty.

#### Scenario: Update with sync on
- **WHEN** the old settings have the strip 12:34:56:78:9A:BC and Night Light sync on, and the updated app starts
- **THEN** the app shows one strip "Strip 1" with Night Light and "turn off with the PC" checked, and it connects as before

#### Scenario: Strip taken from .env
- **WHEN** the old settings have no strip, `.env` has `MAC_ADDRESS=12:34:56:78:9A:BC`, and the updated app starts
- **THEN** the app shows one strip "Strip 1" with that address, and it connects as before

#### Scenario: Update with sync off
- **WHEN** the old settings have a strip and Night Light sync off
- **THEN** the migrated strip has Night Light unchecked
