## MODIFIED Requirements

### Requirement: Preserve confirmed manual hotel entries across revisions

The protected selection and saved history SHALL retain confirmed calendar decisions alongside place and day preferences. Explicit copy and update SHALL preserve manual block identities, titles, notes, estimates, stays and brief. Only the chosen later meeting and, if expressly agreed, the shorter interval of the preceding marked walk-after meeting MAY change time. Trips SHALL recheck the selected shift, durations, buffer, other entries, permitted pin release and source revision when saving. Updating SHALL retain the previous version. Unknown, untimed, duplicate or stale references SHALL NOT authorize a write.

#### Scenario: Reopen after confirmation
- **WHEN** a reviewed programme is saved and reopened
- **THEN** matching hotel entries and the after-meeting choice are restored without duplicating any block. Changed or missing intervals are not silently selected.

#### Scenario: Concurrent calendar edit
- **WHEN** the revision changes after preview
- **THEN** the old selection cannot create a copy or replace the current plan.

#### Scenario: Accept a later meeting
- **WHEN** the traveler explicitly confirms a checked later start for a copy or update without changing the preceding meeting
- **THEN** only that block's start and end move by the chosen delay, preserving its title, ID, duration, note and estimate. The new hotel marks match the revised calendar. The original times remain in the source or previous version.

#### Scenario: Save one visit or two changed meetings
- **WHEN** the traveler confirms a reviewed concession
- **THEN** the single-visit plan releases the other pin without excluding it. The shorter-meeting plan preserves both pins and records both new intervals. Both preserve the current call, other exclusions and walk-after condition. Repeating the same decision does not write again.
