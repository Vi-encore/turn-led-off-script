# installation Specification

## Purpose

Let the user install LED Strip as a normal Windows program for their own account, run it without the development tools, and remove it cleanly, while keeping the development version usable on the same PC.

## Requirements

### Requirement: Building the installer
One build command in the repository SHALL produce a single installer file for Windows that contains the app and its LED service. The file name SHALL include the app's version.

#### Scenario: Build from the repository
- **WHEN** the developer runs the installer build command in a checkout with its development dependencies installed
- **THEN** a file `LED Strip Setup <version>.exe` is created, and the development build in `app/out` is not needed to run it

### Requirement: Per-user installation
The installer SHALL install the app for the current Windows user only, without asking for administrator rights, into the user's own programs folder. It SHALL add a Start menu shortcut named "LED Strip" and register the app in Windows' list of installed apps. Running a newer installer over an installed copy SHALL replace the program files.

#### Scenario: Install without admin rights
- **WHEN** a standard user runs the installer
- **THEN** no administrator prompt appears, the app is installed under `%LOCALAPPDATA%\Programs`, and "LED Strip" is in the Start menu and in Settings → Apps

#### Scenario: Install over an older version
- **WHEN** the user runs a newer installer while an older version is installed
- **THEN** the newer version replaces it, and the strips, groups and settings are kept

### Requirement: Self-contained app
The installed app MUST run on a PC without Python, Node.js or the repository. Its LED service SHALL be part of the installed files.

#### Scenario: PC without Python
- **WHEN** the app is installed on a Windows PC that has no Python
- **THEN** the app starts, its service starts, and strips can be added and controlled

### Requirement: App name and icon
The app SHALL be shown as "LED Strip" with the light-bulb icon in the Start menu, the installed apps list, the taskbar and the window.

#### Scenario: Taskbar
- **WHEN** the main window is open
- **THEN** the taskbar shows "LED Strip" with the light-bulb icon

### Requirement: Settings carried over
The installed app SHALL use the same settings, remembered colors and log folders as the development version, so a user who switches from the development version keeps their strips, groups, checkboxes and language.

#### Scenario: Switch from the development version
- **WHEN** the user has used the development version with the strips "Table" and "Shelf" in the group "Desk", quits it and starts the installed app
- **THEN** the installed app shows "Table" and "Shelf" in "Desk", with the same Night Light and connection settings

### Requirement: One running copy
The installed app and the development version MUST NOT run at the same time, because the strips accept only one connection each. Starting one while the other runs SHALL show the running one instead.

#### Scenario: Development version already running
- **WHEN** the development version runs and the user starts the installed app from the Start menu
- **THEN** no second app or service starts, and the running app's window is shown

### Requirement: Uninstalling
Uninstalling SHALL remove the program files, the Start menu shortcut and the app's startup task, after closing the app if it runs. It SHALL keep the settings, remembered colors and logs, so that a later installation continues with them.

#### Scenario: Uninstall with autostart on
- **WHEN** "start with Windows" is on and the user uninstalls the app from Settings → Apps
- **THEN** the app and its service are closed, the startup task is gone, and at the next sign-in Windows starts nothing for LED Strip

#### Scenario: Reinstall
- **WHEN** the user uninstalls and later installs the app again
- **THEN** the app shows the strips and groups it had before

### Requirement: Unsigned installer
The installer and the app are not code-signed. The README SHALL explain that Windows SmartScreen warns on the first run and how to continue.

#### Scenario: First run warning
- **WHEN** the user runs the downloaded installer for the first time
- **THEN** Windows may show "Windows protected your PC", and the README tells the user to choose "More info" and "Run anyway"

### Requirement: Hardened executable
The installed app's exe MUST NOT run as a plain Node.js runtime and MUST ignore the `NODE_OPTIONS` environment variable and Node's `--inspect` arguments. It SHALL load its code only from its own app archive and SHALL refuse to start when the archive's contents were changed after the build.

#### Scenario: Started as Node
- **WHEN** the installed exe is started with `ELECTRON_RUN_AS_NODE=1`
- **THEN** it does not run as Node.js

#### Scenario: Debug arguments
- **WHEN** the installed exe is started with `--inspect`
- **THEN** no debugger port is opened

#### Scenario: Changed app archive
- **WHEN** the files inside the installed `app.asar` were changed after the build
- **THEN** the app does not start
