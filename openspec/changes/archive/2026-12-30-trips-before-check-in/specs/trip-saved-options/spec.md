## ADDED Requirements

### Requirement: Preserve a confirmed morning walk and baggage decision

Only an explicit replacement of the walk-after condition and a checked group baggage choice SHALL permit a separately confirmed copy or update. Trips SHALL validate the source revision, keep both hotel marks and all calendar entries and retain the selected morning times and baggage assumptions in the historical option. Older options SHALL remain readable.

#### Scenario: Reopen the accepted morning
- **WHEN** the owner saves a new morning programme
- **THEN** both meetings, their notes and estimates, the current Sunday call and the place decisions survive. The replaced walk-after mark is cleared. Updating keeps the previous plan and copying leaves the original unchanged.

#### Scenario: A changed plan or unconfirmed storage
- **WHEN** the owner cancels, storage is only assumed or the source revision has changed
- **THEN** the old choice cannot create a new plan or change the current one.
