# Spec Delta

## ADDED Requirements

### Requirement: Interface language
The window SHALL show its text in Ukrainian or English. The language setting SHALL be one of "system default", Ukrainian or English, and SHALL default to "system default". With "system default", the app SHALL use the first language in the Windows display-language list that it supports, and English if the list has none. The user SHALL be able to change the setting in the window; the change MUST take effect without restarting the app and MUST be remembered between launches.

#### Scenario: Ukrainian system
- **WHEN** the app starts for the first time and the Windows display-language list is Ukrainian, then English
- **THEN** the window is in Ukrainian

#### Scenario: System without Ukrainian
- **WHEN** the app starts for the first time and the Windows display-language list is German only
- **THEN** the window is in English

#### Scenario: Manual choice
- **WHEN** the user picks English in the language selector on a Ukrainian system
- **THEN** all window text switches to English at once, and after a restart the window is still in English

#### Scenario: Back to system default
- **WHEN** the user picks "system default" after choosing English, on a Ukrainian system
- **THEN** the window switches to Ukrainian
