# power-events Specification

## Purpose

Turn the strip off when the computer shuts down, restarts or goes to sleep, without a separate shortcut or .bat file.

## Requirements

### Requirement: Turning the strip off on Windows shutdown
When Windows starts shutting down, restarting or signing the user out, the service SHALL send "power off" to the strip while Bluetooth is still running. The service MUST NOT delay the shutdown by more than 5 seconds.

#### Scenario: Regular PC shutdown
- **WHEN** the strip is connected and the user shuts the PC down from the Start menu
- **THEN** the strip turns off before the PC powers down

#### Scenario: Strip not connected during shutdown
- **WHEN** the user shuts the PC down while there is no connection to the strip
- **THEN** the service tries to connect and turn the strip off, but the shutdown is delayed by no more than 5 seconds

### Requirement: Delay reason
While the service turns the strip off during shutdown, Windows SHALL display a clear reason for the delay, for example "Вимикаю LED-стрічку…".

#### Scenario: Shutdown screen
- **WHEN** Windows shows the list of apps delaying the shutdown
- **THEN** the service appears there with a clear reason

### Requirement: Turning the strip off on sleep
When the PC goes to sleep or hibernation, the service SHALL send "power off" to the strip.

#### Scenario: Going to sleep
- **WHEN** the strip is on and the PC goes to sleep
- **THEN** the strip turns off

### Requirement: Restoring after sleep
After the PC wakes up, the service SHALL restore the connection to the strip and, if Night Light sync is enabled and Night Light is active, turn the strip on, waiting up to 2 minutes for the connection because Bluetooth is slow right after waking.

#### Scenario: Waking up in the evening
- **WHEN** the PC wakes up, sync is enabled and Night Light is active
- **THEN** the service reconnects and turns the strip on

#### Scenario: Waking up during the day
- **WHEN** the PC wakes up and Night Light is inactive
- **THEN** the service reconnects but does not turn the strip on
