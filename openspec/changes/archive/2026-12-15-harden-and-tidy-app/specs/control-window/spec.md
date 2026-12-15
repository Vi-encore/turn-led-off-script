## MODIFIED Requirements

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
