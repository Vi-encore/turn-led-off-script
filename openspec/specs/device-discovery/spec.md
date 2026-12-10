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
The service SHALL let the client change the set of strips at runtime: connect to strips that were added and disconnect from strips that were removed, without touching the connections of the other strips.

#### Scenario: Adding a strip
- **WHEN** "Table" is connected and the client adds "Shelf"
- **THEN** the service connects to "Shelf", and "Table" stays connected without reconnecting

#### Scenario: Switching strips
- **WHEN** the client removes "Shelf" and adds another strip in the same request
- **THEN** the service disconnects from "Shelf", connects to the new strip, and subsequent commands for the new strip go to it

#### Scenario: Removing a strip
- **WHEN** the client removes "Shelf"
- **THEN** the service disconnects from "Shelf" without changing its state, forgets its remembered color and brightness, and no longer reports it

### Requirement: Adding a strip from a scan
The window SHALL offer an "add strip" dialog that scans for nearby devices and lists them with their signal strength, likely strips first, leaving out strips that are already added. For each device the user SHALL be able to make it blink, and SHALL give the new strip a name and optionally a group before adding it.

#### Scenario: Telling two strips apart
- **WHEN** the scan finds two "ELK-BLEDDM" devices, one with a strong signal and one with a weak signal
- **THEN** both are listed with their signal strength, and the user can make each one blink before choosing

#### Scenario: Add with a name
- **WHEN** the user picks a device, names it "Shelf" and adds it
- **THEN** "Shelf" appears in the list of strips, the service connects to it, and after a restart it is still there

#### Scenario: Already added strip
- **WHEN** the scan finds "Table", which is already added
- **THEN** "Table" is not listed in the dialog

### Requirement: Renaming and removing strips
The user SHALL be able to rename a strip and remove it. A strip without a name SHALL be shown as "Strip N" in the current language.

#### Scenario: Rename
- **WHEN** the user renames "Strip 1" to "Table"
- **THEN** the tab, the tray list and the strip list show "Table"

#### Scenario: Remove the last strip
- **WHEN** the user removes the only strip
- **THEN** the window shows that no strip is added and offers to add one
