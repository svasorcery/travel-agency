## Why

After a meeting conflict, the traveler has to open two different screens to compare the same walk before check-in and after checkout. Seeing both schedules together makes it easier to decide which day to change and when to collect bags.

## What Changes

- Compare Saturday and Sunday side by side for the same saved weekend, with a choice between hotel storage and carrying belongings.
- Retain the individual checks and the existing meeting compromises.
- Show a reason for each unavailable time. Recalculate the chosen day before the existing confirmation step.

## Capabilities

### Modified Capabilities

- `trip-option-preview` gains an explicit comparison of two hotel walk periods.

## Impact

Angular Trips and tests. The existing Testing comparison and revision APIs provide both checks. No new services, storage, migrations, suppliers or model use.
