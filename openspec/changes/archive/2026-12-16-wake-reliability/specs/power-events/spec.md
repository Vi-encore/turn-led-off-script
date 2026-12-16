## ADDED Requirements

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
