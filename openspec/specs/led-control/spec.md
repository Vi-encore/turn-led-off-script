# led-control Specification

## Purpose

Control a single LED strip with an ELK-BLEDOM controller: keep a connection to it and execute power, color and brightness commands quickly and reliably.

## Requirements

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

### Requirement: Automatic reconnection
The service MUST detect a lost connection and retry connecting with an increasing delay (no more often than every 2 seconds and no less often than every 60 seconds) until the connection is restored or the service is stopped. Until its first successful connection, and for at most 2 minutes after it started, the service SHALL instead retry after a short fixed pause of about 1 second, because right after the PC starts the Bluetooth adapter is busy and the first attempts often fail.

#### Scenario: Strip unplugged and plugged back in
- **WHEN** the connection dropped and the strip later becomes reachable again
- **THEN** the service reconnects on its own and the state changes from `disconnected` to `connected` without user action

#### Scenario: Busy adapter after sign-in
- **WHEN** the service starts right after sign-in and the first connection attempts fail
- **THEN** it retries about 1 second after each failure, not after 2, 4, 8 seconds

#### Scenario: Strip unplugged at startup
- **WHEN** the strip cannot be reached for more than 2 minutes after the service started
- **THEN** the service goes back to the increasing delay

### Requirement: Power commands
The service SHALL be able to turn the strip on and off.

#### Scenario: Power on
- **WHEN** the client sends "power on" while the strip is connected
- **THEN** the strip turns on and the client receives a successful response

#### Scenario: Command without a connection
- **WHEN** the client sends a command while the strip is not connected
- **THEN** the service waits for a connection for at most 15 seconds and then returns the error `not_connected`

### Requirement: Color
The service SHALL set the strip color from R, G, B values in the range 0–255 each.

#### Scenario: Valid color
- **WHEN** the client sends the color (255, 120, 0)
- **THEN** the strip shows that color

#### Scenario: Value out of range
- **WHEN** the client sends a color with a component of 300 or -1
- **THEN** the service returns the error `invalid_params` and sends nothing to the strip

### Requirement: Brightness
The service SHALL set the strip brightness to an integer value from 0 to 100.

#### Scenario: Brightness change
- **WHEN** the client sends brightness 40
- **THEN** the strip shines at 40% brightness

#### Scenario: Invalid brightness
- **WHEN** the client sends brightness 150
- **THEN** the service returns the error `invalid_params`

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

### Requirement: Fast connection parameters
After every successful connection, the service SHALL ask Windows for throughput-optimized connection parameters for that strip, so commands reach it without queueing delay. If Windows does not support the request or refuses it, the service MUST log that and keep using the connection unchanged.

#### Scenario: Connection on Windows 11
- **WHEN** the service connects to a strip on Windows 11
- **THEN** it requests throughput-optimized connection parameters and logs the result

#### Scenario: Request not supported
- **WHEN** the service connects to a strip and the parameter request is unavailable or fails
- **THEN** the service logs a warning, the strip is reported as `connected` and commands work as before

### Requirement: Connection that drops at once
A connection that is lost within 5 seconds of being established, without the service or the user asking for a reconnect, SHALL count as a failed attempt: the service MUST wait the current reconnection delay and then increase it, instead of reconnecting at once.

#### Scenario: First write fails on a reused link
- **WHEN** every connection to a strip succeeds and is lost again within a second
- **THEN** the service retries with an increasing delay, not several times a second

#### Scenario: Stable connection lost later
- **WHEN** a connection that lasted a minute is lost
- **THEN** the service reconnects after the shortest delay

### Requirement: Connection parameters in the log
The service SHALL write the connection interval, latency and supervision timeout of a strip's connection to the log after every successful connection and whenever Windows reports that they changed. If the parameters cannot be read, the service MUST log that once per connection and continue.

#### Scenario: Parameters after connecting
- **WHEN** the service connects to a strip
- **THEN** the log contains the strip's connection interval, latency and supervision timeout

#### Scenario: Windows changes the parameters
- **WHEN** Windows renegotiates the parameters of an open connection
- **THEN** the log contains the new values

#### Scenario: Parameters not readable
- **WHEN** the parameters cannot be read for a connection
- **THEN** the service logs that once and the connection works as before
