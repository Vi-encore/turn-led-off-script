# Spec Delta

## MODIFIED Requirements

### Requirement: Start with Windows
The main window SHALL have a "start with Windows" switch, off by default, that reflects and changes whether Windows starts the app at sign-in. The app SHALL be started right at sign-in, without waiting for Windows' delayed list of startup apps. The window SHALL say that the app is therefore not listed in Windows' Startup apps settings. When Windows starts the app, the app MUST start in the tray without opening the main window. The startup entry SHALL start the installed app when one is installed: an installed app that finds the entry pointing at another copy of the app SHALL point it at itself, and the development version MUST NOT take the entry over from an installed app.

#### Scenario: Turn on autostart
- **WHEN** the user turns the switch on and signs out and in again
- **THEN** the app starts, the tray icon appears, the service connects to the strip, and no window opens

#### Scenario: Turned off outside the app
- **WHEN** the user disables or deletes the app's startup task in Task Scheduler
- **THEN** the switch shows it as off the next time the window is opened

#### Scenario: Installed after using the development version
- **WHEN** autostart was turned on in the development version and the user installs the app and starts it once
- **THEN** at the next sign-in Windows starts the installed app, not the development checkout, and the switch still shows on

#### Scenario: Development version started while installed
- **WHEN** the app is installed with autostart on and the developer runs the development version
- **THEN** the startup entry still starts the installed app
