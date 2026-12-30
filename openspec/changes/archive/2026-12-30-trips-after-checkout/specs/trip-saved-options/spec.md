## ADDED Requirements

### Requirement: Retain an agreed after-checkout walk

Trips SHALL recheck the current revision and the after-checkout schedule before saving a confirmed copy or update. The saved plan SHALL keep the existing hotel times, current calendar, hotel marks, ordered stops, place decisions and selected baggage timeline. Older plans SHALL remain readable.

#### Scenario: Save and reopen
- **WHEN** the owner accepts an after-checkout programme
- **THEN** the walk appears only on Sunday. The source or previous version remains available and reopening displays the agreed times and baggage choice.

#### Scenario: No implicit save
- **WHEN** storage is assumed, the traveler cancels or another edit has changed the source revision
- **THEN** no change is applied from that preview.
