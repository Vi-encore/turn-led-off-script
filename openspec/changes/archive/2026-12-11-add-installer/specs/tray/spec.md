# Spec Delta

## ADDED Requirements

### Requirement: Startup entry for the installed app
When the app is installed, the startup entry SHALL start the installed app. An installed app that finds the entry pointing at another copy of the app SHALL point it at itself, keeping it on or off as it was. The development version MUST NOT take the entry over from an installed app.

#### Scenario: Installed after using the development version
- **WHEN** autostart was turned on in the development version and the user installs the app and starts it once
- **THEN** at the next sign-in Windows starts the installed app, not the development checkout, and the switch still shows on

#### Scenario: Development version started while installed
- **WHEN** the app is installed with autostart on and the developer runs the development version
- **THEN** the startup entry still starts the installed app
