## Why

The December comparison has verified a reproducible Saint Petersburg v2 map in isolation. Ordinary Trips still recognizes only Saint Petersburg v1. Expose the reviewed v2 package to ordinary Trips in Testing and verify that the version switch leaves saved plans readable.

## What Changes

- Publish the seven verified v2 files under the versioned Petersburg data URL and reuse that package in the December profile.
- Let an explicitly enabled Testing host select Petersburg v2 for ordinary itinerary availability and generation.
- Bind the API and client to the exact v2 identity while preserving historical v1 identities and offers.
- Make v2 the maintenance baseline for Petersburg and exercise withdrawal alongside saved-plan recovery.

## Capabilities

### Modified Capabilities

- `trip-itinerary-candidates` gains a reviewed Petersburg v2 identity and a Testing selection.
- `trip-data-package-maintenance` advances the Petersburg baseline to v2.

## Impact

Trips Host composition, API contracts, the web client, package assets, maintenance tooling and local acceptance. This release work is scoped to Testing and documented as modelled data.
