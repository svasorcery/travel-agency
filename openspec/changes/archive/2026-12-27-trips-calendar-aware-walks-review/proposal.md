## Why

Calendar review can hide changes to a saved call, forget an earlier walk condition and fail to explain which day is blocked. On a phone the editor scrolls past the calendar controls.

## What Changes

Validate the whole request, show the current calendar alongside proposed changes, require explicit review of outdated decisions and explain the actual blocked time. Keep the start of the editor visible.

## Capabilities

### Modified Capabilities

- `trip-option-preview` covers the saved calendar editor, review and conflict messages.

## Impact

Angular Trips and regression tests in the existing fictional profile. No changes to storage, HTTP contracts, catalogue or model access.
