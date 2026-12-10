# control-window Specification

## Purpose

The main window of the desktop app: shows the strip's state and lets the user control power, color, brightness, Night Light sync and which strip is used.

## Requirements

### Requirement: Connection status
The window SHALL always show one of these statuses: service starting, service restarting or failed (with a short reason), no strip chosen, connecting, connected, disconnected.

#### Scenario: Strip unplugged
- **WHEN** the strip loses power while the window is open
- **THEN** the status changes to disconnected, and then to connected once the strip is back

### Requirement: Controls availability
Power, color and brightness controls SHALL be usable only while the strip is connected. Otherwise they MUST be visibly disabled, showing the last known values.

#### Scenario: Not connected
- **WHEN** the status is connecting or disconnected
- **THEN** the power toggle, color picker and brightness slider are disabled

### Requirement: Power control
The window SHALL offer a power toggle that shows the strip's current power state and turns it on or off.

#### Scenario: Turn on
- **WHEN** the strip is connected and off, and the user switches the toggle on
- **THEN** the strip turns on with its remembered color and brightness, and the toggle shows on

### Requirement: Color control
The window SHALL offer a color picker showing the current color. Changing the color while dragging MUST update the strip live, without waiting for the user to release the pointer.

#### Scenario: Dragging across colors
- **WHEN** the user drags across the color picker for 2 seconds
- **THEN** the strip follows the color during the drag and ends on the color where the drag stopped

### Requirement: Brightness control
The window SHALL offer a brightness slider from 0 to 100 showing the current level, updating the strip live while dragging.

#### Scenario: Dim the strip
- **WHEN** the user drags the slider from 100 to 20
- **THEN** the strip dims during the drag and ends at level 20

### Requirement: Night Light sync control
The window SHALL show whether Night Light is currently active and offer a toggle for Night Light sync. The sync setting MUST be remembered between launches.

#### Scenario: Turn sync off
- **WHEN** the user turns sync off and restarts the app while Night Light is active
- **THEN** the toggle shows off and the strip is not turned on by the app

### Requirement: Choosing the strip
The window SHALL let the user scan for nearby Bluetooth devices, show the result (likely strips first, with name and signal), and choose one. The chosen address MUST be used immediately and remembered between launches.

#### Scenario: First setup
- **WHEN** no strip is chosen and the user scans and picks "ELK-BLEDDM"
- **THEN** the service connects to it, and the next launch connects to it without scanning

#### Scenario: Nothing found
- **WHEN** a scan finds no devices
- **THEN** the window says nothing was found and offers to scan again

### Requirement: Command errors
When a command fails, the window SHALL show a short, human-readable message, which disappears on its own, and the controls MUST return to the strip's actual state.

#### Scenario: Strip drops during a command
- **WHEN** the user turns the strip on and the command fails with `not_connected`
- **THEN** the window shows that the strip is not connected and the toggle shows the real power state

### Requirement: Window isolation
The window content SHALL have no direct access to Node.js, the file system or the service process. It MUST reach the service only through the app's defined set of operations.

#### Scenario: Inspecting the window
- **WHEN** code runs in the window's developer tools
- **THEN** `require` and `process` are not available, and only the app's LED API is exposed

### Requirement: Interface language
The window SHALL show its text in Ukrainian or English. The language setting SHALL be one of "system default", Ukrainian or English, and SHALL default to "system default". With "system default", the app SHALL use the first language in the Windows display-language list that it supports, and English if the list has none. The user SHALL be able to change the setting in the window; the change MUST take effect without restarting the app and MUST be remembered between launches.

#### Scenario: Ukrainian system
- **WHEN** the app starts for the first time and the Windows display-language list is Ukrainian, then English
- **THEN** the window is in Ukrainian

#### Scenario: System without Ukrainian
- **WHEN** the app starts for the first time and the Windows display-language list is German only
- **THEN** the window is in English

#### Scenario: Manual choice
- **WHEN** the user picks English in the language selector on a Ukrainian system
- **THEN** all window text switches to English at once, and after a restart the window is still in English

#### Scenario: Back to system default
- **WHEN** the user picks "system default" after choosing English, on a Ukrainian system
- **THEN** the window switches to Ukrainian
