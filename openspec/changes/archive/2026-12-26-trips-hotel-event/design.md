## Context

The comparison already has at most two displayed pairs, with one validated local walk per day. A hotel event splits the time available to leave and return. The event is a personal intention.

## Goals / Non-Goals

Support one same-day event at the chosen hotel during the stay. Keep original cards, required days, pin and exclude decisions, party, pace, budget, cancellation and separate saving. Exclude general routing to arbitrary venues, live schedules, invitations and updates to existing plans.

## Decisions

- An explicit hotel-event check requests one rebuild per displayed pair, at most two. The existing single-pair action remains unchanged without an event. No free text travels. Validate the date, local HH:mm times and event kind. Fail closed on missing, stale or inconsistent replies.
- Evaluate the windows before and after the event, including both hotel walks. Retain the existing cross-day search and independently replay the selected route. Explain time conflicts. A result for the other flight never silently becomes a selected trip.
- Bind the event to the protected proposal and create one ordinary timed block at revision one in the same save. Historical data is immutable and the personal calendar remains editable. Older payloads omit the optional field.

## Risks / Trade-offs

The day has one continuous outing. An event may require moving it to another day. Travel time is modelled. A proposal does not verify opening hours or booking availability.
