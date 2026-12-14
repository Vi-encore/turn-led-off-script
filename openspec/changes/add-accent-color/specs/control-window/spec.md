# Spec Delta

## ADDED Requirements

### Requirement: Theme setting
The window SHALL offer a theme setting with the choices "system default", light and dark, defaulting to "system default". With "system default" the windows SHALL follow the Windows app light/dark setting, including changes while the app runs. A change MUST apply at once to the main window and the tray panel and MUST be remembered between launches.

#### Scenario: Light window on a dark system
- **WHEN** Windows uses the dark app mode and the user picks the light theme
- **THEN** the main window and the tray panel turn light at once, and stay light after a restart

#### Scenario: Back to system default
- **WHEN** the theme is light, Windows uses the dark app mode, and the user picks "system default"
- **THEN** both windows turn dark

#### Scenario: Windows mode changes later
- **WHEN** the theme is "system default" and the user switches Windows from light to dark app mode while the app runs
- **THEN** both windows turn dark without a restart

### Requirement: Accent color setting
The window SHALL offer an accent color setting: "as in Windows", one of 8 preset colors, or a custom color picked with a color picker. The default SHALL be the violet `#6c5ce7`. The accent MUST apply at once to both windows wherever the interface highlights something (switches, selected tab, primary buttons, sliders, focus) and MUST be remembered between launches.

#### Scenario: Pick a preset
- **WHEN** the user picks a green preset
- **THEN** the switches, the selected tab and the primary buttons of the main window and the tray panel turn green, and stay green after a restart

#### Scenario: Custom color
- **WHEN** the user opens the custom color picker and drags it to orange
- **THEN** the accent follows the picker while dragging and stays orange after the user releases it

#### Scenario: Settings from an earlier version
- **WHEN** the app starts with a settings file saved before this setting existed
- **THEN** the windows use the "system default" theme and the violet accent, and the strips and other settings are kept

### Requirement: Windows accent color
With "as in Windows" the accent SHALL be the current Windows accent color and MUST follow it when it changes while the app runs. If Windows does not provide an accent color, the default violet SHALL be used. The choice SHALL show the color it currently stands for.

#### Scenario: Windows accent changes
- **WHEN** the accent setting is "as in Windows" and the user changes the Windows accent color from blue to red
- **THEN** both windows switch to red without a restart

### Requirement: Readable text on the accent
Text and marks drawn on an accent-colored background SHALL be light or dark, whichever contrasts more with the current accent color.

#### Scenario: Light accent
- **WHEN** the user picks a pale yellow custom accent
- **THEN** the label of the selected tab and of the primary buttons is dark

#### Scenario: Dark accent
- **WHEN** the user picks a dark blue preset
- **THEN** the label of the selected tab and of the primary buttons is light
