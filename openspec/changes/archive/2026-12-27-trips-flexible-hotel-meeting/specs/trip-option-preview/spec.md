## ADDED Requirements

### Requirement: Explain a feasible delay for one hotel meeting

For a saved fictional Petersburg option Trips SHALL let the traveler identify one confirmed timed manual hotel entry, set a maximum later shift and request a minimum return buffer. It SHALL calculate the earliest feasible meeting after a complete walk with both journeys, retaining flight, stay, budget, visits, pins, exclusions, required days, other dates and appointments. It SHALL distinguish the exact minimum from buffered and rounded choices. An out-of-bounds result SHALL NOT provide a save selection.

#### Scenario: Room to return before the meeting
- **WHEN** the two pinned visits require a return at 16:54 after leaving at 15:30 and a 16:00–18:00 meeting may move by 90 minutes with 15 minutes of buffer
- **THEN** review distinguishes the 54-minute minimum, the six minutes available at 17:00, the 17:09 boundary and a checked 17:15–19:15 choice with 21 minutes remaining. Sunday stays unchanged.

#### Scenario: A call changed in the calendar
- **WHEN** the saved original had a Sunday 10:30–11:30 call and the current calendar has 11:00–11:45
- **THEN** calculations, conflicts and the chosen review use 11:00–11:45. A change to unused free time does not change Sunday visits.

#### Scenario: Half an hour is insufficient
- **WHEN** the same meeting can start no later than 16:30
- **THEN** the traveler sees that 60 minutes leave a 24-minute shortfall even without a buffer. No proposal can be saved. Viewing or cancelling changes nothing.
