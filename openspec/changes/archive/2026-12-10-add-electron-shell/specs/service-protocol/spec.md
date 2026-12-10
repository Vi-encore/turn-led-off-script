# Spec Delta

## MODIFIED Requirements

### Requirement: Startup configuration
The service SHALL accept the strip address as a command-line argument and, if it is absent, take `MAC_ADDRESS` from the `.env` file. Without an address the service MUST still run (device scan, Night Light state), returning `no_device` for control commands. The service SHALL also accept a flag that starts it with Night Light sync disabled; without the flag sync starts enabled.

#### Scenario: No address
- **WHEN** the service is started without the argument and without `MAC_ADDRESS` in `.env`
- **THEN** the service sends `ready`, the scan command works, and "power on" returns the error `no_device`

#### Scenario: Started with sync disabled
- **WHEN** the service is started with the sync-disabled flag while Night Light is active
- **THEN** it does not turn the strip on, and `get_state` reports sync as disabled
