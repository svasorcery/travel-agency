## ADDED Requirements

### Requirement: Compare two hotel entrances for the saved weekend walk

Trips SHALL let a traveler compare the same Arch to Singing Bridge walk from two prepared Petersburg hotel locations for each checked departure before check-in and after checkout. The estimate SHALL keep the calendar, programme, baggage mode and flight reserve fixed and SHALL NOT select a hotel or modify the trip.

#### Scenario: Compare a departure with and without baggage handling
- **WHEN** a traveler inspects the locations for a checked day or switches baggage mode
- **THEN** show the two directions of travel, total time walking including the link between stops, return and time left or missing before the nearest deadline for that mode. Make the common timing assumptions and conditional storage clear.

#### Scenario: Respect calendar limits and coverage
- **WHEN** a timed entry comes first, a day has no checked departure or the ordered route is unsupported
- **THEN** use the earlier commitment, preserve a blocked day's reason and never substitute fictional hotel allowances for missing directions. Returning exactly at the deadline fits.

#### Scenario: Return to the saved comparison
- **WHEN** the traveler leaves the location comparison
- **THEN** only the original hotel's checked choices can proceed to a fresh calculation and separate save confirmation.
