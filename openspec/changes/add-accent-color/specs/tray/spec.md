# Spec Delta

## ADDED Requirements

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
