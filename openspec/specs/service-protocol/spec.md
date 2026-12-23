# service-protocol Specification

## Purpose

A stable contract between the service and its client (the Electron app or a person in a terminal): message format, errors and process lifecycle.

## Requirements

### Requirement: Message format
The service SHALL read requests from stdin and write responses and events to stdout, one JSON object per line, UTF-8 encoded. The service MUST NOT write anything to stdout other than protocol messages.

#### Scenario: Request and response
- **WHEN** the client writes the line `{"id": 1, "cmd": "get_state"}`
- **THEN** the service writes a line with `"id": 1`, `"ok": true` and the current state in `result`

### Requirement: Errors
The service SHALL respond to every request exactly once, with the same `id`. A failed response MUST contain `"ok": false` and an error with a machine-readable code and a human-readable message.

#### Scenario: Unknown command
- **WHEN** the client sends `{"id": 7, "cmd": "dance"}`
- **THEN** the service responds with `"id": 7`, `"ok": false` and the error code `unknown_command`

#### Scenario: Malformed JSON
- **WHEN** the client sends a line that is not valid JSON
- **THEN** the service writes a response with the code `bad_request`, keeps running and processes the following lines

### Requirement: Events
The service SHALL send events to the client on its own (messages with an `event` field and no `id`) when the state or the connection state of any strip, the summary of any group, or the Night Light state changes. Each `state` event SHALL contain every strip and every group.

#### Scenario: Connection lost
- **WHEN** the connection to the strip "Shelf" drops
- **THEN** the client receives a `state` event in which "Shelf" has `connection: disconnected`

### Requirement: Readiness
After startup the service SHALL send a `ready` event with the protocol version, which is 2, before processing requests.

#### Scenario: Startup
- **WHEN** Electron starts the service
- **THEN** the first line on stdout is a `ready` event with protocol version 2

### Requirement: Service termination
The service SHALL exit cleanly (close the connection to the strip without changing its state) on the `shutdown` command or when stdin is closed, meaning the client has exited. A running color stream SHALL be ended first, so no strip is left with a streamed color.

#### Scenario: Electron closed
- **WHEN** the Electron process exits and the service's stdin is closed
- **THEN** the service disconnects from the strip and exits within 3 seconds

#### Scenario: Electron closed during a stream
- **WHEN** a stream runs on the connected strip "Table", which was on and warm white before it, and the service's stdin is closed
- **THEN** "Table" turns warm white, and the service exits within 3 seconds

### Requirement: Startup configuration
The service SHALL take its strips, groups and their settings from a `configure` request. Until the first `configure`, it SHALL use one strip given as a command-line argument or as `MAC_ADDRESS` in the `.env` file, with Night Light and "turn off with the PC" checked, and SHALL NOT perform startup actions for it before the client had a chance to configure. Without any strip the service MUST still run (device scan, Night Light state), returning `no_device` for control commands.

#### Scenario: No address
- **WHEN** the service is started without the argument, without `MAC_ADDRESS` in `.env`, and the client configures no strips
- **THEN** the service sends `ready`, the scan command works, and "power on" returns the error `no_device`

#### Scenario: Started from a terminal
- **WHEN** the service is started with an address and nobody sends `configure` within 2 seconds
- **THEN** the service controls that strip, and Night Light turns it on and off

#### Scenario: Started with sync disabled
- **WHEN** the app sends `configure` right after `ready`, with Night Light unchecked for every strip, while Night Light is active
- **THEN** the service does not turn any strip on

### Requirement: Log
The service SHALL write its log to a single rotating file (at most a few megabytes) and to stderr.

#### Scenario: Investigating a problem
- **WHEN** the strip did not turn off during PC shutdown
- **THEN** the log file contains timestamped entries for receiving the shutdown signal and the result of sending the command

### Requirement: Configuration command
The client SHALL be able to send `configure` at any time with the full list of strips (address, group, Night Light, "turn off with the PC", connection switch) and groups (id, joined, Night Light, "turn off with the PC"). The service SHALL apply only the difference: connect added or reconnected strips, release removed or switched-off strips, and keep the other connections untouched. An invalid configuration SHALL be rejected with `invalid_params` and change nothing.

#### Scenario: Unchanged strip keeps its connection
- **WHEN** "Table" is connected and the client sends `configure` that only adds "Shelf"
- **THEN** "Table" is not reconnected

#### Scenario: Strip in an unknown group
- **WHEN** the client sends `configure` where a strip refers to a group id that is not in the list
- **THEN** the service responds with `invalid_params` and keeps the previous configuration

### Requirement: Command targets
The power, color and brightness commands SHALL carry a target: one strip by address or one joined group by id. Power SHALL also accept all strips as a target. An unknown target, or a group that is split, SHALL be rejected with `invalid_params`.

#### Scenario: Color for a group
- **WHEN** the client sends a color with the group "Desk" as the target
- **THEN** every member of "Desk" receives the color, and the response contains the new state

#### Scenario: Missing target
- **WHEN** the client sends a color without a target
- **THEN** the service responds with `invalid_params`

#### Scenario: Turn everything off
- **WHEN** the client sends "power off" with all strips as the target
- **THEN** every connected strip turns off

### Requirement: Group summary in the state
For every group the state SHALL report whether it is joined, its power as `on`, `off` or `partial` across its connected members, and its color and brightness, or `mixed` when its members differ.

#### Scenario: Mixed colors
- **WHEN** "Table" is red and "Shelf" is yellow, both in "Desk"
- **THEN** the state reports the color of "Desk" as `mixed`

### Requirement: Stream commands
The service SHALL accept `stream_start` with a strip or joined group as the target, `stream_color` with R, G, B values in the range 0–255, and `stream_stop`. The response to `stream_color` SHALL be sent as soon as the color is accepted, without waiting for the strip, and SHALL NOT contain the state.

#### Scenario: Streaming a color
- **WHEN** a stream is running and the client sends `{"id": 9, "cmd": "stream_color", "params": {"r": 10, "g": 20, "b": 30}}`
- **THEN** the service responds with `"id": 9`, `"ok": true` and a `null` result

#### Scenario: Color without a stream
- **WHEN** no stream is running and the client sends `stream_color`
- **THEN** the service responds with the error code `no_stream` and sends nothing to any strip

#### Scenario: Value out of range
- **WHEN** a stream is running and the client sends `stream_color` with a component of 300
- **THEN** the service responds with `invalid_params` and the stream continues

#### Scenario: Stop without a stream
- **WHEN** no stream is running and the client sends `stream_stop`
- **THEN** the service responds with `"ok": true` and changes nothing

#### Scenario: All strips as the target
- **WHEN** the client sends `stream_start` with all strips as the target
- **THEN** the service responds with `invalid_params`

### Requirement: Stream in the state
The state SHALL contain `stream`: the target of the running stream, or `null` when none is running. The service SHALL send a `state` event when a stream starts, ends or changes its target, whatever the reason.

#### Scenario: Stream ended by the service
- **WHEN** the PC goes to sleep during a stream
- **THEN** the client receives a `state` event in which `stream` is `null`
