## ADDED Requirements

### Requirement: Compare explicit concessions between hotel meetings

After a bounded delay fails on the saved fictional Petersburg itinerary, Trips SHALL check alternatives against the same revision, stay, flight, budget, other dates, current calendar and required walking dates. Each suggestion SHALL show precise changes, departure, timed visits, return and uninterrupted free minutes immediately before the second meeting. The original conflict and suggestions SHALL provide no selection. Explicit choice SHALL run the whole plan again before offering a separately confirmed write.

#### Scenario: Release one pin and reconsider the buffer
- **WHEN** a walk after 15:30 has two pinned stops and a 16:00 meeting may move at most 30 minutes with a requested 15 minutes free
- **THEN** each single visit is checked alone. The bridge returns at 16:25 with five minutes and the arch at 16:30 with a zero-buffer warning. A choice requires explicit acceptance of both the released pin and the smaller buffer.

#### Scenario: Shortening alone is insufficient
- **WHEN** the traveler wants both visits and 15 minutes free before 16:30 and can shorten the 14:30–15:30 meeting to 30 minutes
- **THEN** review explains why finishing at 15:00 leaves only six minutes, shows the latest finish 14:51 and the feasible starts 14:00 through 14:21 after check-in. Moving to 14:15–14:45 requires explicit agreement. The checked walk returns at 16:09 with 21 minutes free.

#### Scenario: No minimum exists for the original walk
- **WHEN** the original two-stop walk after 16:45 would cross 18:00 regardless of the delay
- **THEN** a 17:15 meeting movable to 17:45 still permits checked single visits or a shorter first meeting. The conflict includes no invented minimum or save selection.

#### Scenario: Another appointment or a tighter limit
- **WHEN** an unmarked interval or a tighter limit prevents a proposed change
- **THEN** no infeasible choice is issued. Neither walking hours nor the stay window expand.
