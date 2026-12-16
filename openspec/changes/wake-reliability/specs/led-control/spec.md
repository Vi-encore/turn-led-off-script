## ADDED Requirements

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
