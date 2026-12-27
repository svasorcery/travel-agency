## ADDED Requirements

### Requirement: Preserve the previous version of a revised saved journey

A reviewed source-bound selection SHALL support an explicit separate copy or an atomic update that preserves the previous version as another private plan. The server SHALL check owner, revision, absence of linked reservations and capacity. The operation SHALL keep manual notes, estimates and stays and avoid duplicate events and repeated writes.

#### Scenario: Apply or keep a separate variant

- **WHEN** the owner accepts an updated proposal
- **THEN** the same plan ID shows the new schedule and its previous version remains accessible. Saving as a separate variant instead leaves the previous plan and revision unchanged.

#### Scenario: Reject stale or repeated changes

- **WHEN** a different owner tries to reuse a selection, the source changed before saving or the proposal expired before first use
- **THEN** no partial change occurs. Retrying an already successful decision does not duplicate the plan or calendar event.
