## ADDED Requirements

### Requirement: Check the saved arrival-day walk before hotel check-in

For the saved fictional Petersburg weekend, Trips SHALL offer an explicit morning alternative to walking after a marked meeting. It SHALL keep the hotel stay, flights, budget, ordered visits, other days and both meetings. It SHALL use the first feasible interval after arrival and transfers, respecting all timed entries, walking limits, baggage handling, check-in, preparation and the requested uninterrupted buffer before the second meeting.

#### Scenario: Explicit free storage or no handover
- **WHEN** arrival at the hotel is 10:30, check-in is 14:00 and the same walk takes 84 minutes
- **THEN** assuming free storage gives a conditional 10:45–12:09 walk without a selection. Confirming free storage reserves 10:30–10:45 and 13:50–14:00. Carrying belongings allows 10:30–11:54 without handover.

#### Scenario: A calendar boundary
- **WHEN** the walk would return exactly at pickup
- **THEN** the walk fits. Returning one minute later, occupied pickup, insufficient time to check in or a broken meeting buffer prevents that plan. No meeting is moved automatically.
