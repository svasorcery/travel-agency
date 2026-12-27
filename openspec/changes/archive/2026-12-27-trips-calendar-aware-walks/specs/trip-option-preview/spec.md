## ADDED Requirements

### Requirement: Schedule saved walks around confirmed hotel entries

For a saved fictional Petersburg rebuild the owner SHALL be able to mark multiple timed manual blocks at the hotel and optionally require a walk after a selected block on its date. Trips SHALL resolve distinct references against the owned revision, respect the separate event, stay, transfers, walking limits, budget, required dates, pins and exclusions, and consider every eligible gap including both hotel journeys. Titles and notes SHALL NOT determine manual locations. Unmarked entries SHALL retain collision protection.

#### Scenario: An afternoon meeting displaces the saved walk
- **WHEN** a traveler marks the 31 October 14:30–15:30 meeting, keeps the Sunday 10:30–11:30 call and both pins, and requests a later walk
- **THEN** the morning flight can retain both places after the meeting, allowing travel each way. The review explains the changed times and the alternative's constraints before saving.

#### Scenario: No complete walk fits
- **WHEN** events leave insufficient time including approach and return or fall outside the stay for every displayed flight
- **THEN** each flight has a reason, no option can be saved and cancellation leaves the source unchanged.

#### Scenario: Local request is ambiguous
- **WHEN** a written request cannot be matched completely to a unique timed entry, confirmed call and known places
- **THEN** no partial edits or calculation are made and the owner can correct the request or select entries manually.
