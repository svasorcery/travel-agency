## ADDED Requirements

### Requirement: Save the accepted hotel event in the personal calendar

An explicitly saved proposal with a hotel event SHALL create one timed calendar entry at revision one from the protected selection, alongside the exact historical programme. Replaying a save SHALL NOT duplicate the event. Historical plans without events SHALL remain readable.

#### Scenario: Reopen the accepted call

- **WHEN** the traveler saves the rescheduled walk and later opens that trip
- **THEN** the event appears once in the editable calendar on the correct date at the accepted local times, with the selected walk in the historical programme. A later manual calendar edit leaves the historical option intact.
