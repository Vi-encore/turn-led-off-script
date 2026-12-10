# night-light-sync Specification

## Purpose

Turn the strip on and off automatically together with Windows Night Light, so the backlight comes on by itself in the evening.

## Requirements

### Requirement: Reacting to Night Light changes
When sync is enabled, the service SHALL turn the strip on when Night Light goes from off to on and turn it off on the reverse transition. The service MUST notice the change within 5 seconds.

#### Scenario: Night Light turned on
- **WHEN** sync is enabled and Windows Night Light turns on (on schedule or manually)
- **THEN** within 5 seconds the service sends "power on" to the strip

#### Scenario: Night Light turned off
- **WHEN** sync is enabled and Windows Night Light turns off
- **THEN** within 5 seconds the service sends "power off" to the strip

### Requirement: Startup behavior
At startup, if sync is enabled and Night Light is already active, the service SHALL turn the strip on, waiting up to 2 minutes for the connection. The service MUST NOT turn the strip off at startup, so a strip turned on with the remote stays on. Enabling sync at runtime only records the current state and sends nothing.

#### Scenario: PC started in the evening
- **WHEN** the service starts, sync is enabled and Night Light is already active
- **THEN** the service turns the strip on with the remembered color and brightness

#### Scenario: PC started during the day with the strip on from the remote
- **WHEN** the service starts while Night Light is inactive
- **THEN** the service sends no commands to the strip, and the strip stays as it is

#### Scenario: Sync disabled at startup
- **WHEN** the service starts with sync disabled while Night Light is active
- **THEN** the service sends no commands to the strip

### Requirement: Controlling sync
The service SHALL let the client enable and disable sync at runtime and report the current Night Light state. Sync is enabled by default.

#### Scenario: Disabling sync
- **WHEN** the client disables sync and then Night Light changes state
- **THEN** the service sends no commands to the strip but reports the new Night Light state to the client

### Requirement: Unreadable Night Light state
If the Night Light state cannot be read, the service MUST treat it as off, log a warning and keep running.

#### Scenario: Registry key missing
- **WHEN** the Night Light registry key is missing or has an unexpected format
- **THEN** the service keeps running, Night Light is treated as off, and the log contains a warning
