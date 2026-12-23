# control-window Specification

## Purpose

The main window of the desktop app: shows the strip's state and lets the user control power, color, brightness, Night Light sync and which strip is used.

## Requirements

### Requirement: Connection status
The window SHALL show the service status (starting, restarting or failed with a short reason) and, for the selected tab, one of: no strip added, connecting, connected, disconnected, or released by the user. A group tab SHALL show how many of its strips are connected. The strips list SHALL show the status of every strip.

#### Scenario: Strip unplugged
- **WHEN** the strip loses power while the window is open
- **THEN** its status changes to disconnected, and then to connected once the strip is back

#### Scenario: One strip of a group unreachable
- **WHEN** the group "Desk" has two strips and one of them is disconnected
- **THEN** the "Desk" tab shows that 1 of 2 strips is connected

### Requirement: Controls availability
Power, color and brightness controls of a tab SHALL be usable only while at least one strip of that tab is connected. Otherwise they MUST be visibly disabled, showing the last known values.

#### Scenario: Not connected
- **WHEN** the selected strip is connecting, disconnected or released
- **THEN** the power toggle, color picker and brightness slider of its tab are disabled

### Requirement: Power control
The window SHALL offer a power toggle for the selected tab that shows its current power state, including partial for a group, and turns it on or off.

#### Scenario: Turn on
- **WHEN** the strip is connected and off, and the user switches the toggle on
- **THEN** the strip turns on with its remembered color and brightness, and the toggle shows on

#### Scenario: Partial group
- **WHEN** one strip of the group "Desk" is on and the other is off
- **THEN** the toggle of "Desk" shows partial, and switching it turns both strips on

### Requirement: Color control
The window SHALL offer a color picker showing the current color. Changing the color while dragging MUST update the strip live, without waiting for the user to release the pointer. While the strip or group follows the screen color, its color picker, including those of the members of a group, SHALL be disabled and the window SHALL say why.

#### Scenario: Dragging across colors
- **WHEN** the user drags across the color picker for 2 seconds
- **THEN** the strip follows the color during the drag and ends on the color where the drag stopped

#### Scenario: Screen color is on
- **WHEN** "Table" follows the screen color and the user opens its tab
- **THEN** the color picker is disabled with a note that the color comes from the screen, and the brightness slider works

### Requirement: Brightness control
The window SHALL offer a brightness slider from 0 to 100 showing the current level, updating the strip live while dragging.

#### Scenario: Dim the strip
- **WHEN** the user drags the slider from 100 to 20
- **THEN** the strip dims during the drag and ends at level 20

### Requirement: Night Light sync control
The window SHALL show whether Night Light is currently active. Each group and each ungrouped strip SHALL have a Night Light checkbox and a "turn off with the PC" checkbox in the strips list. A grouped strip SHALL show its group's values without its own checkboxes. The settings MUST be remembered between launches.

#### Scenario: Turn sync off
- **WHEN** the user unchecks Night Light for "Desk" and restarts the app while Night Light is active
- **THEN** the checkbox shows unchecked and the strips of "Desk" are not turned on by the app

#### Scenario: Released strip with Night Light
- **WHEN** a strip has Night Light checked but its connection is switched off
- **THEN** the list says that Night Light and "turn off with the PC" do not act on it while it is released

### Requirement: Command errors
When a command fails, the window SHALL show a short, human-readable message, which disappears on its own, and the controls MUST return to the strip's actual state.

#### Scenario: Strip drops during a command
- **WHEN** the user turns the strip on and the command fails with `not_connected`
- **THEN** the window shows that the strip is not connected and the toggle shows the real power state

### Requirement: Window isolation
The window content SHALL have no direct access to Node.js, the file system or the service process. It MUST reach the service only through the app's defined set of operations. Every app window SHALL stay on the app's own page: it MUST NOT navigate to any other address or open new windows. The main process SHALL answer the app's operations only when they come from the app's own page in one of the app's windows, and MUST refuse them from any other origin.

#### Scenario: Inspecting the window
- **WHEN** code runs in the window's developer tools
- **THEN** `require` and `process` are not available, and only the app's LED API is exposed

#### Scenario: Navigation away from the app
- **WHEN** something in a window tries to load another address (a link, a script setting `location`, a dropped file)
- **THEN** the window stays on the app's page and nothing else is loaded

#### Scenario: Operation from another origin
- **WHEN** an app operation arrives from a page that is not the app's own page
- **THEN** the main process refuses it with an error and does nothing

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

### Requirement: Tabs
With one strip and no joined group with members, the window SHALL show the controls without tabs, as before. Otherwise it SHALL show one tab per joined group with members and one tab per strip outside a joined group, in the order of the strips list, and the controls SHALL act on the selected tab.

#### Scenario: Single strip
- **WHEN** only "Table" is added
- **THEN** the window shows no tabs, only the controls of "Table"

#### Scenario: Group and a separate strip
- **WHEN** "Table" and "Shelf" are in the joined group "Desk" and "Bed" has no group
- **THEN** the window shows the tabs "Desk" and "Bed"

### Requirement: Member strips in a group tab
A group tab SHALL list its member strips with their status, color and brightness, and SHALL let the user adjust the color and brightness of each member on its own.

#### Scenario: Adjust a member
- **WHEN** the user opens "Table" inside the "Desk" tab and sets red
- **THEN** only "Table" turns red, and the group color shows mixed

### Requirement: Strips list
The window SHALL have a "My strips" section that lists every strip and every group. For each strip it SHALL show the status and offer:
- a group selector;
- a connection switch;
- blink, rename and remove.
For each group it SHALL offer:
- join or split;
- a connection switch for all its strips;
- rename and delete.
The section SHALL offer adding a strip and creating a group.

#### Scenario: Release a group
- **WHEN** the user switches the connection of "Desk" off
- **THEN** both strips of "Desk" are released, and their statuses show released

#### Scenario: Blink from the list
- **WHEN** the user picks blink for "Shelf"
- **THEN** "Shelf" blinks three times

### Requirement: Theme setting
The window SHALL offer a theme setting with the choices "system default", light and dark, defaulting to "system default". With "system default" the windows SHALL follow the Windows app light/dark setting, including changes while the app runs. A change MUST apply at once to the main window and the tray panel and MUST be remembered between launches.

#### Scenario: Light window on a dark system
- **WHEN** Windows uses the dark app mode and the user picks the light theme
- **THEN** the main window and the tray panel turn light at once, and stay light after a restart

#### Scenario: Back to system default
- **WHEN** the theme is light, Windows uses the dark app mode, and the user picks "system default"
- **THEN** both windows turn dark

#### Scenario: Windows mode changes later
- **WHEN** the theme is "system default" and the user switches Windows from light to dark app mode while the app runs
- **THEN** both windows turn dark without a restart

### Requirement: Accent color setting
The window SHALL offer an accent color setting: "as in Windows", one of 8 preset colors, or a custom color picked with a color picker. The default SHALL be the violet `#6c5ce7`. The accent MUST apply at once to both windows wherever the interface highlights something (switches, selected tab, primary buttons, sliders, focus) and MUST be remembered between launches.

#### Scenario: Pick a preset
- **WHEN** the user picks a green preset
- **THEN** the switches, the selected tab and the primary buttons of the main window and the tray panel turn green, and stay green after a restart

#### Scenario: Custom color
- **WHEN** the user opens the custom color picker and drags it to orange
- **THEN** the accent follows the picker while dragging and stays orange after the user releases it

#### Scenario: Settings from an earlier version
- **WHEN** the app starts with a settings file saved before this setting existed
- **THEN** the windows use the "system default" theme and the violet accent, and the strips and other settings are kept

### Requirement: Windows accent color
With "as in Windows" the accent SHALL be the current Windows accent color and MUST follow it when it changes while the app runs. If Windows does not provide an accent color, the default violet SHALL be used. The choice SHALL show the color it currently stands for.

#### Scenario: Windows accent changes
- **WHEN** the accent setting is "as in Windows" and the user changes the Windows accent color from blue to red
- **THEN** both windows switch to red without a restart

### Requirement: Readable text on the accent
Text and marks drawn on an accent-colored background SHALL be light or dark, whichever contrasts more with the current accent color.

#### Scenario: Light accent
- **WHEN** the user picks a pale yellow custom accent
- **THEN** the label of the selected tab and of the primary buttons is dark

#### Scenario: Dark accent
- **WHEN** the user picks a dark blue preset
- **THEN** the label of the selected tab and of the primary buttons is light
