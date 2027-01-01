## ADDED Requirements

### Requirement: Compare an isolated historical hotel rate with the saved weekend

For the fictional catalogue C RT5/H4 weekend Trips SHALL support an explicitly isolated inspection build where a traveler can compare one decoded fictional Hotels rate at a time. Ordinary builds SHALL exclude sample offers. The example SHALL make no Hotels requests and SHALL NOT claim live availability or create, attach, replace or save any reservation or plan.

#### Scenario: Verify the rate before use
- **WHEN** a traveler inspects a sample
- **THEN** verify the search and rate snapshots, source, property, room, exact rate, matching dates and occupancy, and the earliest applicable expiry. Distinguish unsupported, failed, empty and limited results. Never use a stale response or infer an entrance from a property name.

#### Scenario: Whole-stay traveler total
- **WHEN** a stay for two has a 9,000 RUB traveler price and 600 RUB separately due, or a 9,500 RUB price and no local charges
- **THEN** show 9,600 or 9,500 for the stay. With 18,000 airfare, 3,500 meals and 2,300 transfers, show known estimates of 33,400 or 33,300. Do not add included amounts, cancellation penalties or duplicate representations. Show the scope of breakfast and cancellation separately.
- **WHEN** only a supplier cost is known or the traveler price or mandatory payments are incomplete, mixed-currency or unsupported
- **THEN** withhold the full alternative comparison, explain the missing evidence and allow a separate manual estimate.

#### Scenario: Different arrival assumptions
- **WHEN** the first meeting is at 15:00 at the original hotel, with a 20-minute ride and 15 minutes each for check-in and preparation
- **THEN** an explicitly assumed 15:00 check-in is 50 minutes too late while 14:00 leaves ten minutes. Preserve calendar conflicts and the checked evening deadline. Withhold positive scheduling when the time or mapped entrance is unknown. Do not transfer the saved hotel's daytime windows or baggage assumptions to the rate.

#### Scenario: Return to manual comparison
- **WHEN** the traveler changes rates, returns to manual input, switches address or revision, or the sample expires
- **THEN** discard obsolete derived facts and check-in assumptions. Preserve the existing manual comparison and independent confirmation of the original walk. Keep private details out of URLs and browser storage.
