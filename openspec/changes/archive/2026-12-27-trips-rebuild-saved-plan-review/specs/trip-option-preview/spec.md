## ADDED Requirements

### Requirement: Compare saved journeys without implicit substitutions

The saved rebuild SHALL require a separate flight decision whenever the saved flight is absent from the returned options. A change in the party SHALL be identified on both sides and SHALL NOT be described as a saving.

#### Scenario: Only the evening flight fits the new budget

- **WHEN** a saved morning flight is over budget and a fresh comparison contains only the evening flight
- **THEN** the traveler must explicitly inspect that flight before either save action is available.

#### Scenario: Fewer travelers

- **WHEN** a plan for two is changed to one adult
- **THEN** the old and new amounts show the corresponding group sizes without a saving claim.
