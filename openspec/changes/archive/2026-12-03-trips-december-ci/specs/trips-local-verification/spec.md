## ADDED Requirements

### Requirement: Change-gated December comparison proof

For PR and branch-push CI, the Trips full-stack job SHALL select the December Testing Chromium profile when the actual event range changes Trips source, its tests, map data, runner or relevant shared application and build inputs. Manual CI runs and unavailable event ranges SHALL also select it. A known unrelated range SHALL skip the additional profile. The selected profile SHALL gate the Trips job and publish sanitized evidence through the existing upload.

#### Scenario: An affected change exercises the saved December trip

- **WHEN** a PR or push touches the Trips budget flow or the pinned December map fixture
- **THEN** Chromium compares the 15–17 December options with Petersburg map v2, saves the selected trip, restarts Host, Keycloak and PostgreSQL, and verifies that the owner can edit the budget and reopen the saved edits.

#### Scenario: The range is unrelated or unavailable

- **WHEN** the event comparison contains only unrelated changes
- **THEN** CI reports that it skipped the December profile and runs the ordinary Trips full-stack checks.
- **WHEN** the event comparison cannot be determined
- **THEN** CI reports the reason and runs the December profile.
