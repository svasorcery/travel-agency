## ADDED Requirements

### Requirement: Check one mandatory event at the hotel

A traveler SHALL be able to specify, edit and remove a single same-day hotel event before saving. Only explicit submission SHALL check the displayed pairs, once per pair. Walks SHALL preserve the brief, required days and marked places and allow the complete outbound walk and return outside the event. A required event SHALL fit between check-in and checkout in destination time. The UI SHALL show the trade-off and require an explicit choice.

#### Scenario: Short Sunday call

- **WHEN** the relaxed traveler requires the General Staff arch and Pevchesky Bridge and a Sunday call from 10:00 to 10:30 in the fictional Petersburg weekend
- **THEN** the evening option keeps both places, costs 18,000 RUB for flight and room and shifts the Sunday walk to 10:50–11:34, allowing a return by noon.

#### Scenario: Move the walk or explain a conflict

- **WHEN** the same call runs from 10:30 to 11:30
- **THEN** the morning option can put both visits on Saturday while the evening option cannot fit them. Trips explains the conflict without switching flights, removing the event or losing the last accepted proposal.

#### Scenario: Invalid or incompatible conditions

- **WHEN** time is malformed, the day is outside the trip, the event is outside the stay, a required walking day is blocked or a reply changes the event
- **THEN** Trips withholds the invalid proposal, preserves the earlier choice and permits correction. No booking, model call, supplier request or automatic save occurs.
