## ADDED Requirements

### Requirement: Compare the two saved hotel walk periods

Trips SHALL let the traveler explicitly compare the same saved walk before check-in and after checkout without moving meetings or releasing places. Both results SHALL use the same source revision, meeting buffer and baggage mode. Comparison alone SHALL NOT select or save a change.

#### Scenario: Compare baggage choices
- **WHEN** the traveler compares the two days with hotel storage or with belongings
- **THEN** show both checked itineraries, handling times, return times and the interval until the next relevant deadline. Treat storage as conditional until the traveler confirms free storage for the selected day. Recheck that day before separate save confirmation.

#### Scenario: One period conflicts or the source changes
- **WHEN** a calendar conflict prevents one period, Saturday is mandatory, Sunday already has visits or the source is stale
- **THEN** show a checked refusal without a selection alongside any feasible option, do not offer a prohibited move and discard stale choices. Keep the existing individual checks available where applicable.
