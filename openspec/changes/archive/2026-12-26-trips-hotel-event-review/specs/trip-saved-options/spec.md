## ADDED Requirements

### Requirement: Check recorded hotel event windows even without visits

The protected history validator and the historical reader SHALL reject a displayed walking window which crosses the hotel event even if no visit was scheduled.

#### Scenario: Reopen a day without stops

- **WHEN** an empty day has a hotel event and a nonempty window spanning that event
- **THEN** validation fails. A day without any window or a valid non-overlapping window remains readable.
