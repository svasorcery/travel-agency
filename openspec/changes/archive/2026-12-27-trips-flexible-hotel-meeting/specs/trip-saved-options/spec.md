## MODIFIED Requirements

### Requirement: Preserve confirmed manual hotel entries across revisions

The protected selection and saved history SHALL retain confirmed calendar decisions alongside place and day preferences. Explicit copy and update SHALL preserve manual block identities, times, notes, estimates, stays and brief except for the explicitly accepted later interval of one marked manual hotel meeting. Trips SHALL recheck the selected shift, duration, buffer, other entries and source revision when saving. Updating SHALL retain the previous version. Unknown, untimed, duplicate or stale references SHALL NOT authorize a write.

#### Scenario: Reopen after confirmation
- **WHEN** a reviewed programme is saved and reopened
- **THEN** matching hotel entries and the after-meeting choice are restored without duplicating any block. Changed or missing intervals are not silently selected.

#### Scenario: Concurrent calendar edit
- **WHEN** the revision changes after preview
- **THEN** the old selection cannot create a copy or replace the current plan.

#### Scenario: Accept a later meeting
- **WHEN** the traveler explicitly confirms a checked later start for a copy or update
- **THEN** only that block's start and end move by the chosen delay, preserving its title, ID, duration, note and estimate. The new hotel marks match the revised calendar. The original times remain in the source or previous version.
