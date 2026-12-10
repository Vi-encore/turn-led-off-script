# strip-groups Specification

## Purpose

Let the user combine several LED strips into named groups that are switched on and off together, share Night Light and shutdown behavior, and still allow each strip's color to be adjusted on its own.

## Requirements

### Requirement: Managing groups
The user SHALL be able to create a group with a name, rename it and delete it. Each strip SHALL belong to at most one group. Groups and membership MUST be remembered between launches.

#### Scenario: Create a group
- **WHEN** the user creates the group "Desk" and puts the strips "Table" and "Shelf" in it
- **THEN** the window shows one tab "Desk" instead of the tabs "Table" and "Shelf", and after a restart the group is still there

#### Scenario: Strip moved to another group
- **WHEN** "Shelf" is in "Desk" and the user puts it in "Bed"
- **THEN** "Shelf" is no longer in "Desk" and is a member of "Bed"

### Requirement: Shared power in a group
While a group is joined, turning the group on or off SHALL turn every connected member strip on or off. The group SHALL report its power as on, off, or partial when its connected members differ.

#### Scenario: Turn the group on
- **WHEN** the group "Desk" with "Table" and "Shelf" is off and the user turns it on
- **THEN** both strips turn on, each with its own remembered color and brightness

#### Scenario: Members differ after joining
- **WHEN** the group is joined while "Table" is on and "Shelf" is off
- **THEN** the group reports partial power, and turning it on turns both strips on

### Requirement: Group color with per-strip adjustment
Setting a color or brightness on a joined group SHALL send it to every member strip. The user SHALL also be able to set the color or brightness of a single member strip, which changes only that strip. The group SHALL show the shared value, or "mixed" when its members differ.

#### Scenario: Color for the whole group
- **WHEN** the user picks warm white on the group "Desk"
- **THEN** "Table" and "Shelf" both turn warm white, and the group shows warm white

#### Scenario: Adjust one strip
- **WHEN** the group is warm white and the user sets "Table" to red
- **THEN** only "Table" turns red, "Shelf" stays warm white, and the group shows its color as mixed

#### Scenario: Back to one color
- **WHEN** the group shows mixed and the user picks blue on the group
- **THEN** both strips turn blue and the group shows blue

### Requirement: Splitting and joining a group
The user SHALL be able to split a group and join it again. Splitting and joining MUST NOT change any strip's power, color or brightness. While split, each member SHALL be controlled on its own, with its own tab, and the group keeps its members.

#### Scenario: Split the group
- **WHEN** the group "Desk" is on and warm white and the user splits it
- **THEN** both strips stay on and warm white, the window shows the tabs "Table" and "Shelf", and changing "Table" does not change "Shelf"

#### Scenario: Join again
- **WHEN** the user joins the split group "Desk" again while "Table" is red and "Shelf" is yellow
- **THEN** both strips keep their colors, the group shows mixed, and the next group color goes to both

### Requirement: Group settings while split
A split group SHALL keep applying its Night Light and "turn off with the PC" settings to all its members.

#### Scenario: Night Light while split
- **WHEN** the group "Desk" has Night Light checked, is split, and Night Light turns on
- **THEN** both "Table" and "Shelf" turn on

### Requirement: Deleting a group
Deleting a group SHALL make its members ungrouped strips without changing their power, color or brightness. Each former member SHALL take over the group's Night Light, "turn off with the PC" and connection settings.

#### Scenario: Delete a group with Night Light
- **WHEN** the group "Desk" has Night Light checked and the user deletes it
- **THEN** "Table" and "Shelf" become separate tabs, stay as they were, and each has Night Light checked

### Requirement: Group with one or no strips
A group SHALL remain when it has one member or none, so strips can be added to it later. A group without members SHALL have no tab of its own.

#### Scenario: Last strip leaves
- **WHEN** the only strip of the group "Bed" is moved out of it
- **THEN** "Bed" still appears in the list of groups but has no tab
