# tray Specification

## Purpose

Keep the app running in the background with a tray icon: show the strip's state at a glance, give quick controls in a small panel and a menu, hide the window instead of quitting, and optionally start with Windows.

## Requirements

### Requirement: Tray icon
While the app runs, it SHALL show a light-bulb icon in the Windows notification area. The bulb SHALL be:
- filled while a connected strip is on, with the lit strips' shared color, or white when their colors differ;
- only an outline when strips are connected but all are off;
- a faded outline when no strip is connected or the service is not ready.
A small dot SHALL mark it while some strip, not released by the user, is unreachable.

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

### Requirement: Tray icon during screen color
The bulb SHALL NOT change with every screen color: during a sync it keeps the strip's own color.

#### Scenario: Screen color is on
- **WHEN** the only strip is red and starts to follow the screen color
- **THEN** the bulb stays red and the tooltip says that the strip follows the screen

### Requirement: Tray tooltip
The tooltip of the icon SHALL say in words what the icon shows, and SHALL say when a strip follows the screen color.

#### Scenario: Tooltip during screen color
- **WHEN** the only strip is on and follows the screen color
- **THEN** the tooltip says that the strip is on and follows the screen

### Requirement: Tray panel
A left click on the tray icon SHALL open a small panel next to the icon, inside the screen's work area. With a single tab it SHALL show the connection status, power, color, brightness, the screen-color switch and that strip's Night Light checkbox. With several tabs it SHALL list them as rows (name, status, color, power toggle) that expand to color, brightness and the screen-color switch.

#### Scenario: Quick dim
- **WHEN** the user left-clicks the tray icon and moves the brightness slider
- **THEN** the strip's brightness follows, and the main window, if open, shows the new value

#### Scenario: List of groups and strips
- **WHEN** there are the group "Desk" and the separate strip "Bed", and the user left-clicks the tray icon
- **THEN** the panel lists "Desk" and "Bed", and switching off "Bed" in its row turns only "Bed" off

#### Scenario: Screen color for a group
- **WHEN** the panel lists "Desk" and "Bed", and the user expands "Desk" and switches screen color on
- **THEN** the strips of "Desk" follow the screen, and "Bed" does not change

### Requirement: Tray panel behavior
The panel SHALL have a button that opens the main window, SHALL hide on lost focus, Escape or another click on the icon, and MUST reflect changes made elsewhere.

#### Scenario: Click elsewhere
- **WHEN** the panel is open and the user clicks on the desktop
- **THEN** the panel hides

#### Scenario: Open the main window
- **WHEN** the user presses the panel's "open window" button
- **THEN** the panel hides and the main window is shown and focused

### Requirement: Tray menu
A right click on the tray icon SHALL open a menu with: open the window, turn all strips on or off, start with Windows (checked when on), and quit. With a single tab the menu SHALL also show its Night Light and screen-color checkboxes. Items that cannot work right now (for example power while no strip is connected) MUST be disabled.

#### Scenario: Turn off from the menu
- **WHEN** some strips are on and the user picks "turn off" in the tray menu
- **THEN** every connected strip turns off and the next menu shows "turn on"

#### Scenario: Screen color from the menu
- **WHEN** there is a single connected strip and the user picks screen color in the tray menu
- **THEN** the strip follows the screen, and the next menu shows the item checked

### Requirement: Hide to tray
Closing the main window SHALL hide it, not quit the app; the service MUST keep running. The first time the window is hidden this way, the app SHALL show a notification that it keeps running in the tray, and MUST NOT show it again on later closes. Starting the app again while it runs SHALL show and focus the existing window.

#### Scenario: Close the window
- **WHEN** the user closes the main window
- **THEN** the window disappears, the tray icon stays, and Night Light sync keeps working

#### Scenario: Launch while hidden
- **WHEN** the window is hidden and the user starts the app again
- **THEN** the hidden window is shown and focused, and no second app starts

### Requirement: Quit
The app SHALL quit only when the user picks quit in the tray menu, or when Windows ends the session.

#### Scenario: Quit from the tray
- **WHEN** the user picks quit in the tray menu
- **THEN** the service is stopped, the tray icon disappears and no app process is left

### Requirement: Start with Windows
The main window SHALL have a "start with Windows" switch, off by default, that reflects and changes whether Windows starts the app at sign-in. The app SHALL be started right at sign-in, without waiting for Windows' delayed list of startup apps. The window SHALL say that the app is therefore not listed in Windows' Startup apps settings. When Windows starts the app, the app MUST start in the tray without opening the main window.

#### Scenario: Turn on autostart
- **WHEN** the user turns the switch on and signs out and in again
- **THEN** the app starts, the tray icon appears, the service connects to the strip, and no window opens

#### Scenario: Turned off outside the app
- **WHEN** the user disables or deletes the app's startup task in Task Scheduler
- **THEN** the switch shows it as off the next time the window is opened

### Requirement: Startup entry for the installed app
When the app is installed, the startup entry SHALL start the installed app. An installed app that finds the entry pointing at another copy of the app SHALL point it at itself, keeping it on or off as it was. The development version MUST NOT take the entry over from an installed app.

#### Scenario: Installed after using the development version
- **WHEN** autostart was turned on in the development version and the user installs the app and starts it once
- **THEN** at the next sign-in Windows starts the installed app, not the development checkout, and the switch still shows on

#### Scenario: Development version started while installed
- **WHEN** the app is installed with autostart on and the developer runs the development version
- **THEN** the startup entry still starts the installed app

### Requirement: Earlier startup entry
An autostart entry that an earlier version left in Windows' startup apps list MUST be replaced at start, so the app is never started twice at sign-in.

#### Scenario: Entry from an earlier version
- **WHEN** the app starts and finds its entry in Windows' startup apps list
- **THEN** the entry is removed and the app is set to start with Windows the new way

### Requirement: Tray language
The tray menu, tooltip, notification and panel SHALL use the app's current language, and MUST switch at once when the language setting changes.

#### Scenario: Switch to English
- **WHEN** the user picks English in the main window
- **THEN** the next tray menu and tooltip are in English, and the open panel switches to English

### Requirement: Tray panel appearance
The tray panel SHALL use the same theme and accent color as the main window, and MUST pick up a change made in the main window or in Windows while the panel is hidden or open.

#### Scenario: Accent changed in the main window
- **WHEN** the user picks a green accent in the main window and then left-clicks the tray icon
- **THEN** the tray panel opens with green switches and buttons

#### Scenario: Theme changed while the panel is open
- **WHEN** the tray panel is open, the theme is "system default", and Windows switches to dark app mode
- **THEN** the panel turns dark without closing

### Requirement: Tray icon outline color
The outline of the tray icon SHALL stay a neutral light or dark ink chosen to contrast with the Windows taskbar. It MUST NOT take the app's accent color or follow the app's theme setting.

#### Scenario: Accent and theme do not reach the icon
- **WHEN** the taskbar is dark, and the user picks the light theme and a green accent
- **THEN** the tray icon outline stays light, as before

#### Scenario: Taskbar mode changes
- **WHEN** Windows switches the taskbar from dark to light
- **THEN** the tray icon outline turns dark, whatever the app's theme setting is
