## Why

A traveler who saved a plan before estimating meals and transfers cannot add them later in the editor. This leaves the saved cost comparison incomplete.

## What Changes

Show the existing two fields on every saved plan and initialize the optional estimates on first input. Preserve the existing save action and revision checks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `trip-plan-workspace`: entering the first whole-trip estimates after saving.

## Impact

Angular Trips editor and tests. The existing workspace-v2 API already supports this write.
