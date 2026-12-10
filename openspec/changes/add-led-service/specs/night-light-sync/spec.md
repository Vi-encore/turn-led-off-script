# Spec Delta

## Purpose

Turn the strip on and off automatically together with Windows Night Light, so the backlight comes on by itself in the evening.

## ADDED Requirements

### Requirement: Reacting to Night Light changes
When sync is enabled, the service SHALL turn the strip on when Night Light goes from off to on and turn it off on the reverse transition. The service MUST notice the change within 5 seconds.

#### Scenario: Night Light turned on
- **WHEN** sync is enabled and Windows Night Light turns on (on schedule or manually)
- **THEN** within 5 seconds the service sends "power on" to the strip

#### Scenario: Night Light turned off
- **WHEN** sync is enabled and Windows Night Light turns off
- **THEN** within 5 seconds the service sends "power off" to the strip

### Requirement: No action at startup
The service MUST record the Night Light state at startup or when sync is enabled and MUST NOT change the strip state based on that initial state alone.

#### Scenario: Starting in the evening
- **WHEN** the service starts while Night Light is already on
- **THEN** the service sends no commands to the strip until Night Light changes state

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
