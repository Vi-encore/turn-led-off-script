# service-host Specification

## Purpose

Run the LED service as a child of the desktop app and keep it healthy: start it, talk to it over the JSON-lines protocol, recover from crashes and stop it cleanly.

## Requirements

### Requirement: Service start
When the app starts, it SHALL start exactly one LED service process and consider it usable only after receiving the `ready` event. Until then the window MUST show the service as starting, and control commands MUST NOT be sent.

#### Scenario: Normal start
- **WHEN** the app is launched
- **THEN** one service process is running, and after its `ready` event the window shows the state of every strip

#### Scenario: Unsupported protocol
- **WHEN** the `ready` event reports a protocol version other than 2
- **THEN** the app does not send commands and the window shows an error saying the service version is not supported

### Requirement: Startup settings
After every `ready` event, including after a restart of the service, the app SHALL first send the remembered strips, groups and their settings with `configure`, before any other command. Every change the user makes to strips, groups or their settings SHALL be remembered and sent with `configure` again.

#### Scenario: Sync disabled before launch
- **WHEN** Night Light is unchecked for every strip and group, Night Light is active and the app starts
- **THEN** the service does not turn any strip on

#### Scenario: Service restarted
- **WHEN** the service crashes and starts again
- **THEN** the app sends the same configuration again, and the strips reconnect without user action

### Requirement: Request matching
Each request the app sends SHALL carry a unique `id`, and the app SHALL deliver each response only to the request with the same `id`. Several requests MAY be in flight at once.

#### Scenario: Responses out of order
- **WHEN** the app sends a scan (slow) and then a power command (fast), and the power response arrives first
- **THEN** each caller receives its own response

### Requirement: Request timeout
A request that gets no response within its time limit SHALL fail with a timeout error. The default limit is 20 seconds, and a scan's limit is its scan time plus 10 seconds.

#### Scenario: Service hangs
- **WHEN** the service does not answer a power command for 20 seconds
- **THEN** the caller receives a timeout error, and later responses with that `id` are ignored

### Requirement: Events forwarding
The app SHALL forward every `state` event from the service to the window, and the window MUST reflect it without polling.

#### Scenario: Strip turned on by Night Light
- **WHEN** Night Light turns on and the service turns the strip on
- **THEN** the power toggle in the window switches to on within 1 second of the service's event

### Requirement: Service output safety
The app SHALL ignore stdout lines that are not valid JSON, logging them, and SHALL NOT treat the service's stderr as protocol messages.

#### Scenario: Garbage line
- **WHEN** the service writes a line that is not JSON
- **THEN** the app logs it and keeps processing the following lines

### Requirement: Crash recovery
When the service exits without being asked to, the app SHALL fail all pending requests, show the service as restarting, and start it again with a growing delay (1 s, 2 s, 4 s, up to 30 s). The delay MUST reset after the service has run for 60 seconds.

#### Scenario: Service crashes
- **WHEN** the service process dies unexpectedly
- **THEN** pending requests fail, the window shows "restarting", and a new service process sends `ready` within a few seconds

#### Scenario: Service keeps crashing
- **WHEN** the service exits again right after every start
- **THEN** the restart delay grows up to 30 seconds and the window shows the last error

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

### Requirement: No restart during session end
When the session is ending (shutdown, restart or log-off), the app SHALL NOT restart the service within 60 seconds of it exiting. This applies both when Windows announced the end of the session to the app and when the service's exit code shows that Windows terminated it. If the session has not ended after 60 seconds (the shutdown was cancelled), the app SHALL start the service again.

#### Scenario: Windows terminates the service at shutdown
- **WHEN** Windows ends the session and terminates the service right after it switched the strip off, before the app hears about the shutdown
- **THEN** the app does not start a new service process during the shutdown

#### Scenario: Shutdown cancelled
- **WHEN** Windows announced the end of the session, the service exited, and the session did not end
- **THEN** the app starts the service again after 60 seconds

### Requirement: Settings from the previous version
On the first start after the update, the app SHALL convert the remembered single strip into the new format: one strip without a name and without a group, with Night Light checked when sync was on, "turn off with the PC" checked and its connection switched on. When no strip is remembered, the app SHALL use the `MAC_ADDRESS` from the `.env` file, which the previous version used in that case. The app SHALL keep a copy of the old settings file. Without either, the list of strips SHALL be empty.

#### Scenario: Update with sync on
- **WHEN** the old settings have the strip 12:34:56:78:9A:BC and Night Light sync on, and the updated app starts
- **THEN** the app shows one strip "Strip 1" with Night Light and "turn off with the PC" checked, and it connects as before

#### Scenario: Strip taken from .env
- **WHEN** the old settings have no strip, `.env` has `MAC_ADDRESS=12:34:56:78:9A:BC`, and the updated app starts
- **THEN** the app shows one strip "Strip 1" with that address, and it connects as before

#### Scenario: Update with sync off
- **WHEN** the old settings have a strip and Night Light sync off
- **THEN** the migrated strip has Night Light unchecked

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
