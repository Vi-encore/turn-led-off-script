# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
