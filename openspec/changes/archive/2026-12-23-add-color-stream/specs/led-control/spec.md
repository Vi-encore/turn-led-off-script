# Spec Delta

## MODIFIED Requirements

### Requirement: Coalescing rapid commands
When the client sends many color or brightness commands in a row, the service MUST send at most 20 commands per second to the strip and MUST always send the most recent value it received. Streamed colors have their own limit (see `color-stream`).

#### Scenario: Dragging a slider
- **WHEN** the client sends 50 different brightness values within half a second
- **THEN** commands reach the strip no more often than once every 50 ms, and the last of them carries the client's last value

### Requirement: Known strip state
The controller does not report its state, so the service SHALL keep the last sent state (power, color, brightness) and the connection state of every strip in memory and notify the client of every change. Streamed colors are not part of this state.

#### Scenario: State query
- **WHEN** the client requests the state after "power on" and "color (0, 0, 255)" for the strip "Table"
- **THEN** the response contains, for "Table", `power: on`, color (0, 0, 255) and its current connection state

#### Scenario: Two strips
- **WHEN** "Table" is red and on, and "Shelf" is yellow and off
- **THEN** the state contains both strips, each with its own power, color and connection state

### Requirement: Remembering the last color and brightness
The service SHALL persist, for every strip separately, the last color and brightness it successfully sent, so they survive a service or PC restart. Every time a strip is turned on, by a client or by Night Light sync, the service SHALL apply that strip's remembered color and brightness right after the power-on command, except that a strip in a color stream gets the stream's most recent color instead of the remembered one.

#### Scenario: Night Light turns the strip on after a reboot
- **WHEN** the last color set before the PC was shut down was (255, 140, 60) at brightness 60, and after a reboot Night Light turns the strip on
- **THEN** the strip turns on with color (255, 140, 60) at brightness 60

#### Scenario: Two strips remember different colors
- **WHEN** "Table" was red and "Shelf" was yellow before a reboot, and both are turned on afterwards
- **THEN** "Table" turns on red and "Shelf" turns on yellow

#### Scenario: Nothing remembered yet
- **WHEN** the strip is turned on and no color or brightness has ever been sent
- **THEN** the service sends only the power-on command and the strip keeps whatever color it had

#### Scenario: Unreadable saved state
- **WHEN** the saved state file is missing or corrupted
- **THEN** the service starts normally, treats it as "nothing remembered" and logs a warning

#### Scenario: Saved state from the previous version
- **WHEN** the saved state holds one color and brightness without a strip address
- **THEN** the service assigns them to the first configured strip

#### Scenario: State query after restart
- **WHEN** the service restarts and the client requests the state
- **THEN** the response contains the remembered color and brightness of every strip

#### Scenario: Turned on during a stream
- **WHEN** "Table" is remembered as red, a stream showing blue runs on it, and the user turns it off and on again
- **THEN** "Table" turns on blue, without showing red first
