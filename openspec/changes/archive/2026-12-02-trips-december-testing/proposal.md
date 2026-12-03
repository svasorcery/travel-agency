## Why

The October Petersburg comparison uses a fictional catalogue and a historical walking package. A separate local Testing profile can verify the same comparison and saved-trip flow against the validated December map candidate and published prices observed for 15–17 December 2026.

## What Changes

- Add an explicit Testing profile for the December comparison. Bind two observed Moscow–Petersburg round trips and one room for two adults to the validated Petersburg map candidate v2.
- Label the comparison as a dated snapshot of offers. Preserve the existing no-purchase comparison and private save flow.
- Run a real browser through comparison, explicit selection and save, and reopen the same snapshot after restarting Host, Keycloak and PostgreSQL with comparison unavailable.

## Capabilities

### Modified Capabilities

- `trip-option-preview` gains the isolated December comparison profile.
- `trip-saved-options` accepts its protected snapshots.

## Impact

The change extends the Testing profile configuration, authenticated Trips comparison and saved snapshot validation, the client decoder, and the isolated local stack. The map candidate is supplied as a local input to the launcher. Ordinary packages, default flags, architecture and deployment configuration stay unchanged.
