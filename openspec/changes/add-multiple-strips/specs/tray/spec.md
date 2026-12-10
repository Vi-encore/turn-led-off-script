# Spec Delta

## MODIFIED Requirements

### Requirement: Tray icon
While the app runs, it SHALL show a light-bulb icon in the Windows notification area. The bulb SHALL be:
- filled while at least one strip is connected and on, with the strips' color when all lit strips share one color and white when they differ;
- only an outline when strips are connected but all are off;
- a faded outline when no strip is connected or the service is not ready.
A small dot SHALL mark it while some strip, not released by the user, is unreachable. The tooltip SHALL say the same in words.

#### Scenario: Strip turned on
- **WHEN** the only strip is connected and turns on with a red color
- **THEN** the tray icon becomes a bulb filled with red and the tooltip says the strip is on

#### Scenario: Connection lost
- **WHEN** the connection to the only strip is lost
- **THEN** the tray icon becomes faded and the tooltip says there is no connection

#### Scenario: Different colors
- **WHEN** "Table" is on and red and "Shelf" is on and yellow
- **THEN** the bulb is filled white

#### Scenario: One of two unreachable
- **WHEN** "Table" is connected and on, and "Shelf" is disconnected
- **THEN** the bulb is filled with the color of "Table" and shows the dot, and the tooltip names "Shelf" as not connected

### Requirement: Tray panel
A left click on the tray icon SHALL open a small panel next to the icon, inside the screen's work area. With a single tab it SHALL show the connection status, power, color, brightness and that strip's Night Light checkbox. With several tabs it SHALL list them, each row with its name, status, color and power toggle, expandable to its color and brightness. The panel SHALL have a button that opens the main window, SHALL hide on lost focus, Escape or another click on the icon, and MUST reflect changes made elsewhere while open.

#### Scenario: Quick dim
- **WHEN** the user left-clicks the tray icon and moves the brightness slider
- **THEN** the strip's brightness follows, and the main window, if open, shows the new value

#### Scenario: List of groups and strips
- **WHEN** there are the group "Desk" and the separate strip "Bed", and the user left-clicks the tray icon
- **THEN** the panel lists "Desk" and "Bed", and switching off "Bed" in its row turns only "Bed" off

#### Scenario: Click elsewhere
- **WHEN** the panel is open and the user clicks on the desktop
- **THEN** the panel hides

#### Scenario: Open the main window
- **WHEN** the user presses the panel's "open window" button
- **THEN** the panel hides and the main window is shown and focused

### Requirement: Tray menu
A right click on the tray icon SHALL open a menu with: open the window, turn all strips on or off, start with Windows (checked when on), and quit. With a single tab the menu SHALL also show its Night Light checkbox. Items that cannot work right now (for example power while no strip is connected) MUST be disabled.

#### Scenario: Turn off from the menu
- **WHEN** some strips are on and the user picks "turn off" in the tray menu
- **THEN** every connected strip turns off and the next menu shows "turn on"
