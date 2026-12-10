# Spec Delta

## ADDED Requirements

### Requirement: Service program
The installed app SHALL start the LED service from its own installed files. The development version SHALL keep starting the service with the repository's Python environment. Both SHALL behave the same toward the strips and the window.

#### Scenario: Installed app
- **WHEN** the installed app starts on a PC without Python
- **THEN** exactly one service process starts from the app's installed files and reports `ready`

#### Scenario: Development version
- **WHEN** the app is started from the repository with `npm run dev`
- **THEN** the service starts from the repository's Python environment, so service code changes take effect without building an installer

#### Scenario: Service files missing
- **WHEN** the installed app cannot find its service program
- **THEN** the window shows the service as restarting, with the missing path as the reason, as it does for a service that crashes
