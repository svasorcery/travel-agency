## ADDED Requirements

### Requirement: Editable whole-trip meal and transfer estimates

Whole-trip estimates SHALL be private plan data outside the day's activities. The current workspace SHALL include them in the known user subtotal in the plan currency and save them with the current plan revision. A `workspace-v2` client opts in with `X-Trips-Workspace-Expenses: 1`. Omitting the object preserves all estimates. Within a submitted object, an omitted or null category clears its amount. A client using the prior response shape SHALL continue to read and update ordinary fields, with the subtotal for that shape calculated from calendar entries. Plans with whole-trip estimates SHALL use protected format 3. Plans without them SHALL continue to use format 1 or 2 as appropriate.

#### Scenario: An empty calendar has whole-trip budget estimates

- **WHEN** an otherwise eligible owner generates and applies a walking itinerary for a plan that has estimates and an empty calendar
- **THEN** the estimates remain in the editable budget and the new stops appear in the calendar. Actual calendar blocks continue to require explicit handling before generation.

#### Scenario: A traveler revises meal and transfer estimates

- **WHEN** the traveler edits the estimates in the current workspace using a decimal comma or grouped digits and saves at the current revision
- **THEN** the client submits exact canonical monetary amounts, the updated subtotal appears, and a fresh read returns the same saved amounts.

## MODIFIED Requirements

### Requirement: Data-preserving server rollback
The updated server SHALL read protected formats 1, 2 and 3. Plans with at most one stay and no whole-trip estimates SHALL have format 1. Plans with multiple stays and no whole-trip estimates SHALL have format 2, and plans with whole-trip estimates SHALL have format 3. A server that supports only preceding formats SHALL be restored on the same data only after writers are quiesced and a read-only check confirms absence of newer formats.

#### Scenario: A plan returns to the preceding format
- **WHEN** the owner explicitly saves a valid change from multiple stays to at most one stay on a plan without whole-trip estimates
- **THEN** the owner can reopen it at the new revision on either server with the same storage and keys. Before any effective change, reopening a multiple-stay plan on the updated server preserves all entries and the stored protected snapshot.

#### Scenario: An owner clears the last whole-trip estimate
- **WHEN** the owner clears all whole-trip estimates and explicitly saves at the current revision
- **THEN** the plan uses format 1 or 2 according to its stay list.

#### Scenario: The rollback check passes
- **WHEN** all Trips operations are quiesced and the database confirms that only the preceding format is in use
- **THEN** the preceding Host and web can serve compatible protected plans with the same storage and keys. A PUT requiring a newer workspace contract is rejected. The client sends each explicit save through its original contract.

#### Scenario: The rollback check finds newer data or cannot verify it
- **WHEN** at least one newer protected format is present or the read-only check cannot confirm the result
- **THEN** restoring a server that can read only the preceding format is blocked. The stored plans and keys are preserved for a compatible server.
