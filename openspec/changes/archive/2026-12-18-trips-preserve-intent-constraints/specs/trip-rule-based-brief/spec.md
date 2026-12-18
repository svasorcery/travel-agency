## ADDED Requirements

### Requirement: Preserve conditions when a value is clarified

Local review SHALL keep recognised trip conditions separate from the current values. New messages, quick picks, partial transfer, manual edits and reconfirmation SHALL recheck applicable conditions. Conflicting fields SHALL stay out of bulk selection and transfer. No general confirmation, preview, comparison or save of a stale option SHALL bypass a conflict.

#### Scenario: Weekend followed by weekdays

- **WHEN** a traveler requests a weekend and supplies 28–30 October 2026 in another turn or selects those demo dates
- **THEN** the review identifies the Wednesday–Friday mismatch, keeps the route and asks to change dates or explicitly give up the weekend. Selecting the example alone does not grant that decision.

#### Scenario: Compatible dates are not a lasting waiver

- **WHEN** dates include Saturday and Sunday, then a later manual edit changes the trip to weekdays
- **THEN** the weekend becomes a conflict again, even after previous confirmation. Compatible dates do not guarantee any offer.

#### Scenario: More than one condition

- **WHEN** a duration, calendar condition, party restriction, manual money limit or excluded preference is followed by incompatible values
- **THEN** each supported condition is checked separately. Resolving one leaves the others in effect, and a correction to a different field cannot withdraw them.

### Requirement: Make unverified constraints explicit in the private review

The system SHALL disclose when recognised requirements cannot be checked by the fictional profile. Continuing without an unmet requirement SHALL require a specific decision. Conditions SHALL stay transient and leave no transcript or additional fields in option or save requests.

#### Scenario: Inexpressible requirements

- **WHEN** a traveler requests no stops, limited walking or travel with a child
- **THEN** ordinary dates, an adult count and a pace alone cannot make those requests disappear. The traveler can explicitly drop each condition or return to manual planning.

#### Scenario: Session boundaries and side effects

- **WHEN** a turn is cancelled or obsolete, or the traveler restarts, leaves local mode or changes account
- **THEN** a late reply adds no conditions. Leaving the session clears them. No resolution starts a search, booking, or save.
