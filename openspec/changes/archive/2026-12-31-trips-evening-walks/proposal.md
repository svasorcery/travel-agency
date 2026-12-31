## Why

The walk cannot fit between two hotel meetings even with the permitted delay. The traveler wants to keep both visits and Sunday intact and check a return by 20:00.

## What Changes

- Offer an explicit Saturday evening estimate after the failed meeting calculation.
- Show rest, both hotel journeys, the saved visits in order and the return margin or calendar conflict.
- Keep evening access unconfirmed and provide no selection or save action.

## Capabilities

### Modified Capabilities

- `trip-option-preview` gains a read-only evening estimate for a saved fictional weekend.

## Impact

Angular Trips and tests. The saved plan, server limits, APIs, datasets and protected history remain unchanged.
