## ADDED Requirements

### Requirement: Review walks against the current saved calendar

The saved editor SHALL use the current workspace event as the baseline for additions, changes and removals. It SHALL preserve the draft on ambiguous requests, require review of outdated hotel decisions, and explain blocked dates using local walking limits.

#### Scenario: An instruction contradicts an earlier decision

- **WHEN** a request contains a conflicting place in either clause or asks to retain an incomplete call
- **THEN** the text remains available for correction and no partial choices, calculations or writes occur.

#### Scenario: Calendar changed since the previous programme

- **WHEN** the current call differs from the historical one
- **THEN** review shows the actual before and after times or explicit removal and only labels identical calendar events unchanged.
- **WHEN** a previously marked hotel interval moves, loses its time or disappears
- **THEN** the old choice is disclosed and calculation waits for explicit review without silently reapplying it.

#### Scenario: The requested day has no time for a walk

- **WHEN** another day has a hotel meeting or the selected meeting ends at or after the walking deadline
- **THEN** the explanation names the blocked required day or the deadline and does not display a reversed interval.

#### Scenario: Enter or return to the saved editor on a phone

- **WHEN** the owner opens the saved editor or edits the conditions again
- **THEN** focus starts at the saved form heading before the calendar controls. Calculation still brings the result heading into view.
