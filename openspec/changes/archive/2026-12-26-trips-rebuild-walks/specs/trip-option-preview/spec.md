## ADDED Requirements

### Requirement: Rebuild walks with required and excluded places

Before saving, the traveler SHALL be able to request new walks for a displayed Petersburg flight and stay. A proposal SHALL preserve the brief, exact offer, walking dates, itinerary constraints and budget checks, include each pinned place once, and omit excluded places. Only explicit submission SHALL recompute. Conflicts, stale replies and failed requests SHALL NOT replace the original choice or cause any write.

#### Scenario: Cheaper weekend with favourite stops

- **WHEN** the traveler requests the evening arrival with the General Staff arch and Pevchesky Bridge required and Green Bridge excluded
- **THEN** the checked Sunday route includes both requested stops, costs 18,000 RUB for flight and room, and shows the loss of Saturday against the 24,000 RUB morning journey. The original remains available.

#### Scenario: No compatible programme

- **WHEN** the relaxed traveler requires three stops in the only available walking day or requires a Saturday walk with evening arrival
- **THEN** Trips explains the conflict without relaxing pace, moving dates or replacing the flight. The traveler can revise the conditions or return to the original.

#### Scenario: Private structured request

- **WHEN** the user submits a rebuild
- **THEN** exactly one bounded private request carries the brief, offer identifiers and constraints without free text. Invalid identifiers, duplicate or overlapping decisions and out-of-trip dates fail closed. No supplier, model or booking is invoked.
