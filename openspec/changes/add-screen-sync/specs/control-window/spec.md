# control-window Specification (delta)

## MODIFIED Requirements

### Requirement: Color control
The window SHALL offer a color picker showing the current color. Changing the color while dragging MUST update the strip live, without waiting for the user to release the pointer. While the strip or group follows the screen color, its color picker, including those of the members of a group, SHALL be disabled and the window SHALL say why.

#### Scenario: Dragging across colors
- **WHEN** the user drags across the color picker for 2 seconds
- **THEN** the strip follows the color during the drag and ends on the color where the drag stopped

#### Scenario: Screen color is on
- **WHEN** "Table" follows the screen color and the user opens its tab
- **THEN** the color picker is disabled with a note that the color comes from the screen, and the brightness slider works
