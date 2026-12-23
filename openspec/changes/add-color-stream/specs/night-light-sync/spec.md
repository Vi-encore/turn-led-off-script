# Spec Delta

## MODIFIED Requirements

### Requirement: Reacting to Night Light changes
When Night Light goes from off to on, the service SHALL turn on every group and ungrouped strip that has Night Light checked and is connected, and turn them off on the reverse transition. The service MUST notice the change within 5 seconds. For a strip in a color stream, it SHALL send nothing and apply the change when the stream ends.

#### Scenario: Night Light turned on
- **WHEN** the group "Desk" has Night Light checked, "Bed" does not, and Windows Night Light turns on (on schedule or manually)
- **THEN** within 5 seconds the service turns on the strips of "Desk" and sends nothing to "Bed"

#### Scenario: Night Light turned off
- **WHEN** "Desk" has Night Light checked and Windows Night Light turns off
- **THEN** within 5 seconds the service turns the strips of "Desk" off

#### Scenario: Released strip
- **WHEN** "Table" has Night Light checked but its connection is switched off, and Night Light turns on
- **THEN** the service sends nothing to "Table"

#### Scenario: Night Light turns off during a stream
- **WHEN** a stream runs on "Desk", which has Night Light checked, and Night Light turns off
- **THEN** "Desk" keeps following the stream, and turns off when the stream ends

#### Scenario: Night Light turns on during a stream
- **WHEN** "Desk" was off before the stream, has Night Light checked, and Night Light turns on during the stream
- **THEN** "Desk" stays on with its remembered color when the stream ends
