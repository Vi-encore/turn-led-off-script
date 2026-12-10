# tray Specification

## Purpose

Keep the app running in the background with a tray icon: show the strip's state at a glance, give quick controls in a small panel and a menu, hide the window instead of quitting, and optionally start with Windows.

## Requirements

### Requirement: Tray icon
While the app runs, it SHALL show a light-bulb icon in the Windows notification area. The icon SHALL show the strip's state: the bulb filled with the strip's color when the strip is connected and on, only the bulb's outline when it is connected and off, and a faded outline when it is not connected or the service is not ready. Its tooltip SHALL say the same in words.

#### Scenario: Strip turned on
- **WHEN** the strip is connected and turns on with a red color
- **THEN** the tray icon becomes a bulb filled with red and the tooltip says the strip is on

#### Scenario: Connection lost
- **WHEN** the connection to the strip is lost
- **THEN** the tray icon becomes faded and the tooltip says there is no connection

### Requirement: Tray panel
A left click on the tray icon SHALL open a small panel next to the icon, inside the screen's work area, with the connection status, power, color, brightness, Night Light sync and a button that opens the main window. The panel SHALL hide when it loses focus, when Escape is pressed, or on another click on the icon. The panel MUST reflect changes made elsewhere (main window, Night Light) while it is open.

#### Scenario: Quick dim
- **WHEN** the user left-clicks the tray icon and moves the brightness slider
- **THEN** the strip's brightness follows, and the main window, if open, shows the new value

#### Scenario: Click elsewhere
- **WHEN** the panel is open and the user clicks on the desktop
- **THEN** the panel hides

#### Scenario: Open the main window
- **WHEN** the user presses the panel's "open window" button
- **THEN** the panel hides and the main window is shown and focused

### Requirement: Tray menu
A right click on the tray icon SHALL open a menu with: open the window, turn the strip on or off, Night Light sync (checked when on), start with Windows (checked when on), and quit. Items that cannot work right now (for example power while the strip is not connected) MUST be disabled.

#### Scenario: Turn off from the menu
- **WHEN** the strip is on and the user picks "turn off" in the tray menu
- **THEN** the strip turns off and the next menu shows "turn on"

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
