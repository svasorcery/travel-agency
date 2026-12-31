## MODIFIED Requirements

### Requirement: Check a Saturday evening return after two hotel meetings

After a failed meeting delay review for a saved fictional Petersburg weekend, Trips SHALL offer an explicit estimate of the same Saturday walk after the second meeting. It SHALL keep both meetings, Sunday, the stay, flight, price, required days and place decisions. It SHALL include 15 minutes of rest with luggage in the room, both journeys and ordered visits. The default 18:00 limit SHALL remain unchanged.

#### Scenario: Return by 20:00
- **WHEN** the current meeting ends at 18:00 and the saved hotel journeys and programme take 20, 44 and 20 minutes
- **THEN** the traveler sees departure at 18:15, return at 19:39 and 21 minutes to spare. Exactly 20:00 also fits.

#### Scenario: Late return or occupied time
- **WHEN** the meeting instead ends at 18:30
- **THEN** the estimate shows departure at 18:45 and return at 20:09, nine minutes late. A conflicting calendar entry, including an unmarked one, or an unmet required day prevents a positive result.

#### Scenario: Unverified access
- **WHEN** evening opening hours or temporary passage are unknown
- **THEN** explain the uncertainty and possible closures. Only the reviewed outdoor Arch to Singing Bridge route for the October H4 weekend may proceed to a separate server check as a plan. Checking, going back and cancelling leave the trip intact and keep the existing alternatives available.

#### Scenario: Select a planned evening
- **WHEN** the traveler explicitly chooses a feasible evening with belongings in the room
- **THEN** the server rechecks the current revision, uninterrupted rest, both meetings and the full journey. No payable service or guaranteed access is implied. A late or conflicting return has no save selection.
