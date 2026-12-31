## ADDED Requirements

### Requirement: Save a planned outdoor evening walk
Trips SHALL allow a separately confirmed copy or update only for a server-checked evening selection bound to the current saved revision. It SHALL retain the ordered visits once, the second meeting as the walk-after condition, the timing and the access warning. The flight, hotel, price, other day and both appointments SHALL remain intact.

#### Scenario: Reopen the plan
- **WHEN** the traveler updates a saved weekend with the 18:15–19:39 evening and opens it again
- **THEN** the plan shows both timed visits, return and spare time, the 15 minutes of rest, luggage in the room and uncertainty about access. The previous version is available.

#### Scenario: Refuse a stale selection
- **WHEN** the calendar changes before confirmation
- **THEN** no copy or update is committed from that selection.
