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
The service SHALL send events to the client on its own (messages with an `event` field and no `id`) when the strip state, the connection state or the Night Light state changes.

#### Scenario: Connection lost
- **WHEN** the connection to the strip drops
- **THEN** the client receives a `state` event with `connection: disconnected`

### Requirement: Readiness
After startup the service SHALL send a `ready` event with the protocol version before processing requests.

#### Scenario: Startup
- **WHEN** Electron starts the service
- **THEN** the first line on stdout is a `ready` event with the protocol version number

### Requirement: Service termination
The service SHALL exit cleanly (close the connection to the strip without changing its state) on the `shutdown` command or when stdin is closed, meaning the client has exited.

#### Scenario: Electron closed
- **WHEN** the Electron process exits and the service's stdin is closed
- **THEN** the service disconnects from the strip and exits within 3 seconds

### Requirement: Startup configuration
The service SHALL accept the strip address as a command-line argument and, if it is absent, take `MAC_ADDRESS` from the `.env` file. Without an address the service MUST still run (device scan, Night Light state), returning `no_device` for control commands. The service SHALL also accept a flag that starts it with Night Light sync disabled; without the flag sync starts enabled.

#### Scenario: No address
- **WHEN** the service is started without the argument and without `MAC_ADDRESS` in `.env`
- **THEN** the service sends `ready`, the scan command works, and "power on" returns the error `no_device`

#### Scenario: Started with sync disabled
- **WHEN** the service is started with the sync-disabled flag while Night Light is active
- **THEN** it does not turn the strip on, and `get_state` reports sync as disabled

### Requirement: Log
The service SHALL write its log to a single rotating file (at most a few megabytes) and to stderr.

#### Scenario: Investigating a problem
- **WHEN** the strip did not turn off during PC shutdown
- **THEN** the log file contains timestamped entries for receiving the shutdown signal and the result of sending the command
