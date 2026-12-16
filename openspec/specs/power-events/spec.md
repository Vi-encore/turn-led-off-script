# power-events Specification

## Purpose

Turn the strip off when the computer shuts down, restarts or goes to sleep, without a separate shortcut or .bat file.

## Requirements

### Requirement: Turning the strip off on Windows shutdown
When Windows starts shutting down, restarting or signing the user out, the service SHALL send "power off" to every connected strip whose group, or the strip itself if ungrouped, has "turn off with the PC" checked, while Bluetooth is still running. The service MUST NOT delay the shutdown by more than 5 seconds in total.

#### Scenario: Regular PC shutdown
- **WHEN** the strip is connected, has "turn off with the PC" checked, and the user shuts the PC down from the Start menu
- **THEN** the strip turns off before the PC powers down

#### Scenario: Strip not connected during shutdown
- **WHEN** the user shuts the PC down while a strip with "turn off with the PC" checked has no connection
- **THEN** the service tries to connect and turn the strip off, but the shutdown is delayed by no more than 5 seconds

#### Scenario: Several strips
- **WHEN** "Desk" has "turn off with the PC" checked, "Bed" does not, and the PC shuts down
- **THEN** the strips of "Desk" turn off, and "Bed" stays as it was

#### Scenario: Released strip
- **WHEN** a strip's connection is switched off and the PC shuts down
- **THEN** the service sends it nothing and does not try to connect to it

### Requirement: Delay reason
While the service turns the strip off during shutdown, Windows SHALL display a clear reason for the delay, for example "Вимикаю LED-стрічку…".

#### Scenario: Shutdown screen
- **WHEN** Windows shows the list of apps delaying the shutdown
- **THEN** the service appears there with a clear reason

### Requirement: Turning the strip off on sleep
When the PC goes to sleep or hibernation, the service SHALL send "power off" to every connected strip with "turn off with the PC" checked (on its group or, if ungrouped, on itself).

#### Scenario: Going to sleep
- **WHEN** the strip is on, has "turn off with the PC" checked, and the PC goes to sleep
- **THEN** the strip turns off

#### Scenario: Strip that stays on
- **WHEN** "Bed" is on, has "turn off with the PC" unchecked, and the PC goes to sleep
- **THEN** "Bed" stays on

### Requirement: Restoring after sleep
After the PC wakes up, the service SHALL restore the connections to all connected strips and, if Night Light is active, turn on every group and ungrouped strip that has both Night Light and "turn off with the PC" checked, waiting up to 2 minutes for each connection because Bluetooth is slow right after waking.

#### Scenario: Waking up in the evening
- **WHEN** the PC wakes up, "Desk" has Night Light and "turn off with the PC" checked, and Night Light is active
- **THEN** the service reconnects and turns the strips of "Desk" on

#### Scenario: Waking up during the day
- **WHEN** the PC wakes up and Night Light is inactive
- **THEN** the service reconnects but does not turn any strip on

### Requirement: "Turn off with the PC" setting
Each group and each ungrouped strip SHALL have a "turn off with the PC" setting. It SHALL be checked for a newly added strip, a newly created group and the strip migrated from the previous version.

#### Scenario: New group
- **WHEN** the user creates the group "Desk"
- **THEN** "turn off with the PC" is checked for "Desk"

### Requirement: Fresh connection after waking
When the PC wakes up, the service SHALL abandon any connection attempt that started before the PC went to sleep and start a new attempt for that strip at once. It MUST NOT treat a connection that an attempt from before sleep completes after waking as usable.

#### Scenario: Attempt running across sleep
- **WHEN** the connection to a strip dropped as the PC went to sleep, a new attempt started, and the PC wakes up while that attempt is still running
- **THEN** the service cancels that attempt, starts a new one, and reports the strip `connected` only after the new attempt succeeds

#### Scenario: No attempt running
- **WHEN** the PC wakes up and a strip is waiting between attempts
- **THEN** the service starts a new attempt at once without waiting for the delay to end

### Requirement: Repeated power-on after waking
When the service turns a strip on after the PC wakes up, it SHALL send "power on" to that strip a second time a few seconds after the first one was written, unless the strip was turned off or released meanwhile, or a power command is still waiting to be sent. Commands from the client MUST NOT be repeated.

#### Scenario: First command lost
- **WHEN** the service turns "Desk" on after waking and the first "power on" does not reach the strip
- **THEN** the second "power on", a few seconds later, turns it on

#### Scenario: Turned off meanwhile
- **WHEN** the service turned "Desk" on after waking and the user turns it off before the repeat is due
- **THEN** the service does not send the second "power on"

#### Scenario: "Off" waiting for the connection
- **WHEN** the service turned "Desk" on after waking, the connection then dropped, and the user turns "Desk" off before the repeat is due
- **THEN** the service does not send the second "power on", and "Desk" turns off once it reconnects

#### Scenario: Manual power-on
- **WHEN** the user turns a strip on from the app
- **THEN** the service sends "power on" once
