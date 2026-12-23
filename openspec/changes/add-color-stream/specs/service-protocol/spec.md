# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Service termination
The service SHALL exit cleanly (close the connection to the strip without changing its state) on the `shutdown` command or when stdin is closed, meaning the client has exited. A running color stream SHALL be ended first, so no strip is left with a streamed color.

#### Scenario: Electron closed
- **WHEN** the Electron process exits and the service's stdin is closed
- **THEN** the service disconnects from the strip and exits within 3 seconds

#### Scenario: Electron closed during a stream
- **WHEN** a stream runs on the connected strip "Table", which was on and warm white before it, and the service's stdin is closed
- **THEN** "Table" turns warm white, and the service exits within 3 seconds
