# Spec Delta

## MODIFIED Requirements

### Requirement: Clean stop
When the app quits, it SHALL send `shutdown`, wait up to 3 seconds for the service to exit and then kill it. The app MUST NOT leave a service process running after it exits. Closing the main window does not quit the app, so it MUST NOT stop the service.

#### Scenario: User quits
- **WHEN** the user picks quit in the tray menu
- **THEN** the service receives `shutdown`, exits, and no service process is left running

#### Scenario: Window closed
- **WHEN** the user closes the main window
- **THEN** the service keeps running and the strip stays connected

#### Scenario: PC shutdown
- **WHEN** Windows shuts down while the app is running
- **THEN** the strip is still turned off by the service before the PC powers off
