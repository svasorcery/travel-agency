## ADDED Requirements

### Requirement: Review hotel event changes against the selected journey

Trips SHALL support removing a sole event without losing the selected pair or its estimates. It SHALL show each walking day, focus the chosen schedule after switching and explain blocked dates and time using the actual daily constraints. Preview and comparison SHALL reject unsolicited events and contradictory windows.

#### Scenario: Remove the last constraint

- **WHEN** a traveler accepts a different flight with only a call and then removes the call
- **THEN** the traveler can explicitly keep that flight without the call, retaining its estimates and any required walking dates. No automatic save occurs.

#### Scenario: Inspect travel time and all days

- **WHEN** a traveler inspects another offer on a narrow screen
- **THEN** the chosen comparison comes into view with focus. The summary includes days without pins. Return time uses that day's return journey and respects the event deadline.

#### Scenario: Explain the actual conflict

- **WHEN** a required day is unavailable or the event occupies the only possible day
- **THEN** Trips identifies that day and the constraint without inventing required places or blaming a feasible day.

#### Scenario: Validate event scope

- **WHEN** an ordinary preview or comparison includes an unrequested event or a returned window overlaps the event even on an empty day
- **THEN** the client rejects the result and withholds selection.
