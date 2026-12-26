## ADDED Requirements

### Requirement: Revise a walk without losing the last accepted programme

Trips SHALL keep the accepted programme available during another edit, expose new stops for marking and show every new comparison from its heading. Calculation SHALL be independent of saving. An inconsistent schedule SHALL be rejected before acceptance.

#### Scenario: Another edit fails

- **WHEN** a traveler accepts a rebuild, edits it again, obtains a conflict and cancels that edit
- **THEN** the last accepted programme, place decisions and selected expenses remain available. A separate return restores the original comparison.

#### Scenario: Revise a new place and review on a narrow screen

- **WHEN** a proposal adds a new place and the traveler edits the conditions
- **THEN** the new place can be pinned or excluded alongside earlier decisions. A successful calculation focuses the heading and brings the beginning of the comparison into view before acceptance.

#### Scenario: Readable comparison without saving

- **WHEN** the original selection is unavailable or expired
- **THEN** the traveler can explicitly recalculate. A proposal without a selection is readable but cannot be saved. Expiry of a previous selection never marks a current new choice as expired.

#### Scenario: Walk before arrival

- **WHEN** a response schedules a walk before arrival or outside the local stay and transfer limits
- **THEN** the client rejects the proposal, preserves the draft and offers no acceptance or save for that response.
