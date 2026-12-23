# night-light-sync Specification

## Purpose

Turn the strip on and off automatically together with Windows Night Light, so the backlight comes on by itself in the evening.

## Requirements

### Requirement: Reacting to Night Light changes
When Night Light goes from off to on, the service SHALL turn on every group and ungrouped strip that has Night Light checked and is connected, and turn them off on the reverse transition. The service MUST notice the change within 5 seconds. For a strip in a color stream, it SHALL send nothing and apply the change when the stream ends.

#### Scenario: Night Light turned on
- **WHEN** the group "Desk" has Night Light checked, "Bed" does not, and Windows Night Light turns on (on schedule or manually)
- **THEN** within 5 seconds the service turns on the strips of "Desk" and sends nothing to "Bed"

#### Scenario: Night Light turned off
- **WHEN** "Desk" has Night Light checked and Windows Night Light turns off
- **THEN** within 5 seconds the service turns the strips of "Desk" off

#### Scenario: Released strip
- **WHEN** "Table" has Night Light checked but its connection is switched off, and Night Light turns on
- **THEN** the service sends nothing to "Table"

#### Scenario: Night Light turns off during a stream
- **WHEN** a stream runs on "Desk", which has Night Light checked, and Night Light turns off
- **THEN** "Desk" keeps following the stream, and turns off when the stream ends

#### Scenario: Night Light turns on during a stream
- **WHEN** "Desk" was off before the stream, has Night Light checked, and Night Light turns on during the stream
- **THEN** "Desk" stays on with its remembered color when the stream ends

### Requirement: Startup behavior
At startup, if Night Light is already active, the service SHALL turn on every group and ungrouped strip that has Night Light checked and is connected, waiting up to 2 minutes for each connection. The service MUST NOT turn any strip off at startup, so a strip turned on with the remote stays on. Checking Night Light at runtime only records the setting and sends nothing.

#### Scenario: PC started in the evening
- **WHEN** the service starts, "Desk" has Night Light checked and Night Light is already active
- **THEN** the service turns the strips of "Desk" on, each with its remembered color and brightness

#### Scenario: PC started during the day with the strip on from the remote
- **WHEN** the service starts while Night Light is inactive
- **THEN** the service sends no commands to any strip, and the strips stay as they are

#### Scenario: Sync disabled at startup
- **WHEN** the service starts with Night Light unchecked for every group and strip while Night Light is active
- **THEN** the service sends no commands to any strip

### Requirement: Controlling sync
The client SHALL be able to check and uncheck Night Light for each group and each ungrouped strip at runtime, and the service SHALL report the current Night Light state. Night Light SHALL be unchecked for a newly added strip or a newly created group.

#### Scenario: Disabling sync
- **WHEN** the client unchecks Night Light for "Desk" and then Night Light changes state
- **THEN** the service sends no commands to the strips of "Desk" but reports the new Night Light state to the client

#### Scenario: New strip
- **WHEN** the user adds the strip "Shelf" without a group
- **THEN** Night Light is unchecked for "Shelf"

#### Scenario: Strip joins a group
- **WHEN** "Shelf" has Night Light unchecked and joins "Desk", which has it checked
- **THEN** Night Light turns "Shelf" on and off together with "Desk"

### Requirement: Unreadable Night Light state
If the Night Light state cannot be read, the service MUST treat it as off, log a warning and keep running.

#### Scenario: Registry key missing
- **WHEN** the Night Light registry key is missing or has an unexpected format
- **THEN** the service keeps running, Night Light is treated as off, and the log contains a warning
