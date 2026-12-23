# screen-sync Specification

## Purpose
Let a strip or a group follow the color of a monitor, for films and games: how it is switched on and off, how the color is worked out, what ends it, and what it may cost in resources and privacy.

## Requirements

### Requirement: Switching screen sync
The app SHALL offer a screen-color switch for every separate strip and every joined group. While it is on, the strips of that target SHALL follow the color of the chosen monitor. At most one target SHALL be synced at a time. The switch SHALL be usable only while at least one strip of the target is connected, and it MUST show the real state in every window and in the tray.

#### Scenario: Switch on
- **WHEN** "Table" is connected and off, and the user switches screen color on for it
- **THEN** "Table" turns on and follows the color of the monitor

#### Scenario: Move to another strip
- **WHEN** "Table" is synced and the user switches screen color on for "Bed"
- **THEN** "Table" returns to its own color and power state, and "Bed" follows the monitor

#### Scenario: Switched on from the tray
- **WHEN** the user switches screen color on in the tray panel while the main window is open
- **THEN** the switch in the main window shows on as well

### Requirement: Switching off
When sync ends, the strips SHALL return to their own color and power state, and the app MUST stop capturing the screen and close the process that did it. Switching sync off while it is still starting MUST leave it off.

#### Scenario: Switch off
- **WHEN** "Table" was on and warm white before the sync, and the user switches screen color off
- **THEN** "Table" turns warm white, and no screen capture is running

#### Scenario: Quick on and off
- **WHEN** the user switches sync on and off again before the first color arrives
- **THEN** sync stays off, and "Table" returns to its own state

### Requirement: Color of the screen
The app SHALL work out one color from the whole monitor. Saturated areas SHALL count more than grey ones. A dark picture SHALL dim the strip but MUST NOT turn it off. The strip's brightness setting SHALL stay the upper limit.

#### Scenario: Colorful object on a grey background
- **WHEN** a quarter of the picture is bright red and the rest is mid-grey
- **THEN** the strip is clearly red, not grey

#### Scenario: Grey picture
- **WHEN** the whole picture is mid-grey
- **THEN** the strip looks neutral white, not bluish

#### Scenario: Room in yellow light
- **WHEN** the picture is a room in yellowish light
- **THEN** the strip shows a clearly warm white

#### Scenario: Black scene
- **WHEN** the picture turns completely black
- **THEN** the strip fades to a dim light and stays on

### Requirement: Sync modes
The app SHALL offer a smooth mode for video and a fast mode for games, with smooth as the default. The smooth mode SHALL turn sudden changes into short fades. The fast mode SHALL react with a shorter delay. Changing the mode MUST take effect during a running sync without interrupting it.

#### Scenario: Scene cut in the smooth mode
- **WHEN** the mode is smooth and the picture changes from blue to red at once
- **THEN** the strip fades from blue to red in less than a second

#### Scenario: Mode changed during sync
- **WHEN** sync is on and the user picks the fast mode
- **THEN** the strip keeps following the monitor and reacts faster

### Requirement: Still picture
While the color does not change, the app SHALL repeat it about once a second, so that a lost color is corrected, and SHALL NOT send it more often.

#### Scenario: Paused film
- **WHEN** the film is paused for a minute during sync
- **THEN** the strip keeps the color of the paused picture

### Requirement: Monitor choice
With several monitors, the main window SHALL let the user pick the monitor to follow while sync is on, defaulting to the primary one. With one monitor it SHALL show no choice. If the remembered monitor is not present when sync starts, the primary one SHALL be used, until the remembered one is connected again. Picking another monitor during a sync SHALL switch to it.

#### Scenario: Second monitor
- **WHEN** sync is on and the user picks the second monitor
- **THEN** the strip follows the second monitor, whatever the first one shows

#### Scenario: Remembered monitor is gone
- **WHEN** the second monitor was picked earlier, is now unplugged, and the user switches sync on
- **THEN** the strip follows the primary monitor

#### Scenario: Remembered monitor is back
- **WHEN** the strip follows the primary monitor because the picked one was unplugged, and the picked one is connected again
- **THEN** the strip follows the picked monitor, and the window shows it as chosen

### Requirement: What ends the sync
Sync SHALL end when:
- the user turns off the synced strip or group, or all strips;
- the PC goes to sleep or shuts down, or the user locks the session;
- the service stops or restarts;
- the target is removed, split or released;
- the capture fails or its monitor is unplugged.
It MUST NOT start again by itself.

#### Scenario: Strip turned off
- **WHEN** "Table" is synced and the user turns it off in the app
- **THEN** "Table" turns off and stays off, and the screen-color switch shows off

#### Scenario: After sleep
- **WHEN** the PC goes to sleep during a sync and wakes up
- **THEN** the screen-color switch shows off, and "Table" is not on the last screen color

#### Scenario: Session locked
- **WHEN** the user locks the PC during a sync and unlocks it later
- **THEN** "Table" has its own color, the screen-color switch shows off, and there is no error message

#### Scenario: Short loss of connection
- **WHEN** "Table" loses its connection for 5 seconds during a sync
- **THEN** sync stays on, and "Table" follows the monitor again once it is connected

### Requirement: Failed capture
When Windows ends a working capture, the app SHALL first try to open it again for a few seconds. When the capture fails, the app SHALL show a short message until sync is switched on again. Locking the session MUST NOT be shown as a failure.

#### Scenario: Monitor unplugged
- **WHEN** the followed monitor is unplugged during a sync
- **THEN** "Table" returns to its own color, and the window shows that the screen can no longer be captured

### Requirement: White tone
While sync is on, the main window SHALL offer a slider from cooler to warmer that sets how a neutral picture looks on the strip. A change MUST show on the strip at once, without interrupting the sync.

#### Scenario: Bluish strip
- **WHEN** a white page looks bluish on the strip and the user moves the slider towards warmer
- **THEN** the light turns warmer while the slider moves

### Requirement: Remembered settings
The mode, the monitor and the white tone SHALL be remembered between launches. Whether sync was on MUST NOT be: after a start of the app sync SHALL be off.

#### Scenario: App restarted during sync
- **WHEN** sync is on in the fast mode, and the user quits the app and starts it again
- **THEN** sync is off, and the mode is still fast

### Requirement: Resource limits
On the author's PC, sync SHALL add at most 3% of total processor time in the smooth mode and 5% in the fast mode, measured with a video playing. While sync is off, the app MUST NOT capture the screen or keep a process for it.

#### Scenario: Sync off
- **WHEN** sync was on and has been switched off
- **THEN** the app has as many processes as before the sync

### Requirement: Privacy of the picture
The picture SHALL be used only in memory to work out the color. It MUST NOT be saved, logged or sent anywhere; only the resulting color leaves the capture. The page that captures the screen MUST NOT be able to call the app's strip operations.

#### Scenario: Log after a sync
- **WHEN** sync ran for an hour
- **THEN** the logs contain its start and end, and no pictures or single colors
