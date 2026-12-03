## Why

Travelers comparing Petersburg trips have to calculate meals and transfers separately. Those costs can change which option fits their budget.

## What Changes

- Let travelers enter separate whole-party meal and transfer estimates for each compared option.
- Show a running sum for each option and compare completed estimates in the same currency.
- Keep the offer facts and the original selection intact when the traveler saves the trip.

## Capabilities

### Modified Capabilities

- `trip-option-preview` gains a calculator for traveler-entered expenses in the comparison.

## Impact

The Angular client calculates the estimates locally. Values belong to the current comparison and require no server calls or new storage.
