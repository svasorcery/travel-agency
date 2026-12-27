## ADDED Requirements

### Requirement: Preserve a revision command and validate active links

Trips SHALL isolate a submitted command from concurrent editing and retain a lost-response command for same-token replay until explicitly abandoned or the session ends. Authorization refusal SHALL clear private data for that identity only. The store SHALL check active links both before calculation and under the write lock. OpenAPI SHALL describe eligibility and revision semantics.

#### Scenario: Refresh after losing a copy response

- **WHEN** the traveler refreshes the list after losing the response
- **THEN** recovery retains the original action and selection without automatic submission or allowing another copy.

#### Scenario: Remove the final link

- **WHEN** the last order or reservation is detached and its protected record remains
- **THEN** a verified empty record allows rebuilding. Active links and unreadable records prevent it.

#### Scenario: Reuse the initial card

- **WHEN** an event is removed without place marks and an obligatory walk survives on the original card
- **THEN** the confirmed calendar date is sent with the original selection and retained on reopening.
