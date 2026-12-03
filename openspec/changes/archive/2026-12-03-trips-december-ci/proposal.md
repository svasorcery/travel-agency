## Why

The December Testing profile verifies a complete Trips comparison and budget flow with the pinned map v2. Making it part of CI catches regressions in that flow when Trips or its dependencies change.

## What Changes

- Select the December profile from the actual push or pull request Git range.
- Run the selected profile in the Trips full-stack job and retain its sanitized receipt.
- Select the profile on manual CI runs and when a trustworthy Git range is unavailable.

## Capabilities

### Modified Capabilities

- `trips-local-verification` gains a conditional December gate.
