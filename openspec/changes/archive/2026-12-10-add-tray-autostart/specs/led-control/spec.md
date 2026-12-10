# Spec Delta

## MODIFIED Requirements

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
