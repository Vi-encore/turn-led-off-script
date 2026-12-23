# color-stream Specification

## Purpose
Let a client drive one strip or one group with a fast-changing color, such as the color of the screen, without losing the color and power state the user chose.

## Requirements

### Requirement: Starting a stream
The service SHALL start a color stream for one strip or one joined group on request and turn on its strips that are not on. At least one of the strips MUST be connected; otherwise the service SHALL return `not_connected` and start nothing.

#### Scenario: Stream to a group
- **WHEN** "Desk" is joined, "Table" is on, "Shelf" is off, and the client starts a stream for "Desk"
- **THEN** "Shelf" turns on, and both strips show the colors sent to the stream

#### Scenario: Strip not connected
- **WHEN** the client starts a stream for "Table" while "Table" is disconnected
- **THEN** the service returns `not_connected` and no stream is running

### Requirement: One stream at a time
At most one stream SHALL run at a time. Starting a stream while another one is running SHALL end the running one first, as if it had been stopped, for every strip that is not in the new target.

#### Scenario: Switching to another strip
- **WHEN** a stream runs on "Table" and the client starts one for "Bed"
- **THEN** "Table" returns to its own color and power state, and only "Bed" follows the stream

#### Scenario: Same strip again
- **WHEN** a stream runs on "Table", which was off before it, and the client starts a stream for "Table" again
- **THEN** the stream continues, and "Table" turns off when it is stopped

### Requirement: Streamed colors
The service SHALL send streamed colors to every strip of the stream that is connected and on, at most 30 per second per strip. When colors arrive faster than that, it MUST skip the older ones and MUST always send the most recent one.

#### Scenario: Colors arrive too fast
- **WHEN** the client sends 60 different colors within one second
- **THEN** each strip gets at most 30 of them, and the last one it gets is the client's last color

#### Scenario: Connection lost during the stream
- **WHEN** "Table" loses its connection for 5 seconds while colors keep arriving
- **THEN** after reconnecting it gets the most recent color, not the ones it missed

### Requirement: Streamed colors are temporary
Streamed colors MUST NOT change the remembered color, MUST NOT appear as the strip's color in the state and MUST NOT each cause an event or a log entry. The log SHALL contain the start and the end of every stream, with the number of colors received and sent.

#### Scenario: PC loses power during a stream
- **WHEN** "Table" is remembered as warm white and the PC loses power during a stream
- **THEN** the next time the service turns "Table" on, it is warm white

#### Scenario: State during a stream
- **WHEN** "Table" is warm white, a stream shows blue on it, and the client requests the state
- **THEN** the state reports warm white for "Table" and a running stream

### Requirement: Ending a stream
When a stream ends, the service SHALL give every strip its remembered color back and return it to the power state it had before the stream, updated by any Night Light change or power command during the stream. A strip whose earlier power state is unknown SHALL stay on.

#### Scenario: Strip was on
- **WHEN** "Table" was on and warm white before the stream and the client stops the stream
- **THEN** "Table" stays on and turns warm white

#### Scenario: Strip was off
- **WHEN** "Table" was off before the stream and the client stops the stream
- **THEN** "Table" turns off

#### Scenario: Nothing remembered
- **WHEN** no color is remembered for "Table" and the stream ends
- **THEN** the service sends "Table" no color

### Requirement: Commands during a stream
Brightness commands SHALL take effect at once during a stream. A color command SHALL be remembered, reported in the state and shown when the stream ends. A power command SHALL take effect at once; a strip that is off MUST get no streamed colors until it is turned on again.

#### Scenario: Brightness
- **WHEN** a stream runs on "Table" and the user sets its brightness to 40
- **THEN** "Table" keeps following the stream at 40% brightness

#### Scenario: Color picked during the stream
- **WHEN** a stream runs on "Table", the user picks red, and the stream is stopped later
- **THEN** "Table" follows the stream until the stop and then turns red

#### Scenario: Turned off during the stream
- **WHEN** a stream runs on "Table" and the user turns "Table" off
- **THEN** "Table" stays off while colors keep arriving, and is still off after the stream ends

### Requirement: Shutdown and sleep during a stream
When Windows shuts down, restarts, signs the user out or goes to sleep, the service SHALL end the stream. Strips with "turn off with the PC" checked SHALL be turned off as without a stream. The stream MUST NOT resume by itself after waking.

#### Scenario: Going to sleep
- **WHEN** a stream runs on "Table", which has "turn off with the PC" checked, and the PC goes to sleep
- **THEN** "Table" turns off and the stream has ended

#### Scenario: Strip that stays on
- **WHEN** a stream runs on "Bed", which was on and has "turn off with the PC" unchecked, and the PC goes to sleep
- **THEN** "Bed" stays on with its own color

### Requirement: Configuration change during a stream
When a new configuration changes which strips belong to the stream's target, the service SHALL apply the stream to the new set: strips that joined follow it, and strips that left get their own state back. If the target no longer exists, is split, or has only released strips, the stream SHALL end.

#### Scenario: Group split
- **WHEN** a stream runs on "Desk" and the user splits "Desk"
- **THEN** the stream ends, and "Table" and "Shelf" return to their own colors

#### Scenario: Unrelated change
- **WHEN** a stream runs on "Table" and the user adds the strip "Bed"
- **THEN** the stream on "Table" continues without interruption
