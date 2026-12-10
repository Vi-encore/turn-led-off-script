# Spec Delta

## MODIFIED Requirements

### Requirement: Persistent connection to the strip
The service SHALL connect to every configured strip whose connection switch is on, at startup, and keep each connection open between commands instead of reconnecting for every command.

#### Scenario: Two commands in a row
- **WHEN** the strip is connected and the client sends "power on" and, a second later, "power off"
- **THEN** both commands are sent over the same connection without reconnecting

#### Scenario: Strip unavailable at startup
- **WHEN** the service starts while the strip is unplugged or out of range
- **THEN** the service keeps running, reports the `disconnected` state and keeps retrying the connection

#### Scenario: One strip out of range
- **WHEN** two strips are configured and only one of them is reachable
- **THEN** the reachable strip is connected and controllable, and the other is reported as `disconnected` and keeps being retried

### Requirement: Known strip state
The controller does not report its state, so the service SHALL keep the last sent state (power, color, brightness) and the connection state of every strip in memory and notify the client of every change.

#### Scenario: State query
- **WHEN** the client requests the state after "power on" and "color (0, 0, 255)" for the strip "Table"
- **THEN** the response contains, for "Table", `power: on`, color (0, 0, 255) and its current connection state

#### Scenario: Two strips
- **WHEN** "Table" is red and on, and "Shelf" is yellow and off
- **THEN** the state contains both strips, each with its own power, color and connection state

### Requirement: Remembering the last color and brightness
The service SHALL persist, for every strip separately, the last color and brightness it successfully sent, so they survive a service or PC restart. Every time a strip is turned on, by a client or by Night Light sync, the service SHALL apply that strip's remembered color and brightness right after the power-on command.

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

## ADDED Requirements

### Requirement: Several strips
The service SHALL control any number of configured strips at the same time, each with its own connection, state and command queue. A command for one strip MUST NOT wait for another strip's connection.

#### Scenario: One strip reconnecting
- **WHEN** "Shelf" is reconnecting and the client changes the color of the connected "Table"
- **THEN** "Table" changes color without waiting for "Shelf"

### Requirement: Manual connect and disconnect
Every strip SHALL have a connection switch. When it is switched off, the service SHALL disconnect from the strip without changing its state, stop reconnecting, and report the connection state `released`. When it is switched on, the service SHALL connect again.

#### Scenario: Release the strip for a phone
- **WHEN** "Table" is connected and on, and the user switches its connection off
- **THEN** the PC disconnects from "Table", the strip stays on, and the service makes no further connection attempts to it

#### Scenario: Command to a released strip
- **WHEN** the client sends "power on" to a released strip
- **THEN** the service returns `not_connected` at once, without waiting

#### Scenario: Connect again
- **WHEN** the user switches the connection of a released strip on
- **THEN** the service connects to it and reports `connected`

### Requirement: Identifying a strip
On request, the service SHALL make a strip blink: turn it off and on three times and then restore its previous power state. This SHALL work both for a configured connected strip and for a strip found by a scan, which the service connects to only for the blink.

#### Scenario: Blink a found strip
- **WHEN** the scan found two "ELK-BLEDDM" devices and the user asks to blink the first one
- **THEN** that strip blinks three times, and the service disconnects from it afterwards

#### Scenario: Strip held by a phone
- **WHEN** the user asks to blink a strip that does not accept a connection within 15 seconds
- **THEN** the service returns `not_connected`
