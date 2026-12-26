## Context

The existing comparison returns two validated pairs with individual owner-bound selections. The traveler's places are meaningful across both schedules. A local rearrangement could bypass walking limits or save the wrong historical programme.

## Goals / Non-Goals

Keep required places exactly once somewhere in the trip. Exclude forbidden places everywhere. Preserve explicit walking dates, the confirmed brief, money and the chosen flight and hotel pair. Do not promise exact visit order, opening hours or unchanged walking days that the traveler has not required.

## Decisions

- A separate explicit comparison subroute shares authentication, Testing gates, request size, evidence, admission, deadline and response protection. Send only structured choices. Never send text, hand-authored schedules or prices.
- Enumerate viable paths using the same evidence, pace and transfer checks. Backtrack across dates when a locally attractive day blocks a later required stop. Independently validate the finished programme and the complete set of constraints.
- Preserve both cards and their estimates until a user decision. Never silently relax conditions or substitute another offer. Recheck the time-limited selection on acceptance and save. Invalidate stale requests and results on edits or identity changes.

## Risks / Trade-offs

The catalogue is small and historical. Unknown data, deadlines and impossible constraints must have distinct outcomes. End-to-end evidence must count explicit recalculations separately from comparisons and plan writes.

The first Windows comparison run reached the cold identity deadline with the Host and UI healthy. Keycloak discovery succeeded eight seconds after the final failed probe. Allow up to 480 seconds for this profile’s initial identity import only. Keep the 180-second application readiness and restart limits and require successful discovery.
