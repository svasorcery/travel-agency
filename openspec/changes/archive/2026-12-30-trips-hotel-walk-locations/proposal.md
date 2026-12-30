## Why

The saved weekend comparison uses the fictional hotel's twenty minutes each way. A traveler needs to see how much the same two visits depend on the actual walking distance from the entrance before choosing a location.

## What Changes

- Compare two mapped Petersburg hotel entrances for the same departure, route and next commitment before check-in and after checkout, with storage or with belongings.
- Show walking time including the transfer between stops, total duration, return and spare or missing minutes.
- Keep this a read-only estimate alongside the saved plan. Do not offer rooms, assume free storage, replace the saved hotel or change airport transfers.

## Capabilities

### Modified Capabilities

- `trip-option-preview` gains a location comparison for the saved weekend.

## Impact

Angular Trips and tests. Use prepared distances for the Arch and Singing Bridge. No mapping service, new endpoint, migration, supplier or model call.
