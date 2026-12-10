# device-discovery Specification

## Purpose

Scan for nearby Bluetooth devices so the user can find their LED strip and its address without a separate script.

## Requirements

### Requirement: Device scan
On client request, the service SHALL scan for nearby BLE devices for a given duration (5 seconds by default, at most 30) and return a list with the name, address and signal strength of each device.

#### Scenario: Scan
- **WHEN** the client starts a 5-second scan
- **THEN** after about 5 seconds the client receives the list of found devices

#### Scenario: Bluetooth turned off
- **WHEN** the client starts a scan while Bluetooth on the PC is off
- **THEN** the service returns the error `bluetooth_unavailable`

### Requirement: Flagging strip-like devices
The service SHALL flag devices whose name contains "elk", "bledom", "triones" or "led" (case-insensitive) as likely LED strips and list them first.

#### Scenario: Strip found
- **WHEN** the found devices include "ELK-BLEDOM" and "Galaxy Buds"
- **THEN** "ELK-BLEDOM" comes first and is flagged as a likely strip, and "Galaxy Buds" follows without the flag

### Requirement: Selecting the strip
The service SHALL let the client change the strip address at runtime: disconnect from the current strip and connect to the new one.

#### Scenario: Switching strips
- **WHEN** the client passes a new strip address
- **THEN** the service disconnects from the old strip, connects to the new one, and subsequent commands go to the new strip
