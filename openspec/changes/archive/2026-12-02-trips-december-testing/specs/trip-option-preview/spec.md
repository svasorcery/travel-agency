## ADDED Requirements

### Requirement: Compare the dated December offers in Testing

The system SHALL offer a separate, explicitly enabled Testing profile for comparing the observed Moscow–Saint Petersburg round trips and one stay for two adults on 15–17 December 2026. The profile SHALL bind the observed offers and the exact validated Petersburg v2 package. It SHALL identify prices as a dated observation and keep meals and transfers unpriced.

#### Scenario: Compare morning and evening arrivals

- **WHEN** an authenticated owner compares the matching brief in the December profile
- **THEN** the system returns the morning trip at 32,532 RUB and the evening trip at 33,732 RUB, with a first stop at 14:20 on arrival day for the morning trip and no arrival-day walking window for the evening trip

#### Scenario: Identify a separate test profile

- **WHEN** the October Testing profile is selected or the app runs outside Testing
- **THEN** the December offers are unavailable and the existing profile and its package retain their ordinary behavior

## MODIFIED Requirements

### Requirement: One compatible round trip and hotel stay

For a single preview, the system SHALL select at most one intact round-trip offer and one whole-stay offer. A pair SHALL match cities, local dates, party, occupancy, all nights, and modelled arrival/check-in and departure/check-out constraints. A returned option SHALL include both flight legs, hotel, stay dates, nights, calendar days and a reason for the selection. The October profile SHALL label its offers fictional. The December profile SHALL label its quotes as dated observations.

#### Scenario: Two nights for two adults
- **WHEN** one room covers two adults on the nights of the 28th and 29th and another offer covers only the first night

- **THEN** only the whole stay is eligible and the calendar shows arrival and check-in on the 28th and check-out and departure on the 30th.

#### Scenario: No compatible pair
- **WHEN** a return flight is absent, rooms cannot accommodate the party, or the only hotel's check-in closes before the modelled arrival

- **THEN** the traveler sees the specific missing or incompatible component and receives no complete option.
