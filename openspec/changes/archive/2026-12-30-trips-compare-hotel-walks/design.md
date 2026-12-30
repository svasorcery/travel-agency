## Context

Both periods already have server calculations with calendar, owner, revision, baggage and travel checks. The user can choose Sunday only when Saturday is optional and there is no existing Sunday route to replace.

## Decisions

Use the saved meeting conflict as the entry point. Keep the two individual checks. An explicit comparison checks each period once in sequence against the same source revision, with the same meeting buffer and baggage mode. Replace the pair only when both checks finish. A business refusal remains visible next to the feasible day. An error or obsolete revision cannot mix results.

For hotel storage show conditional estimates and require separate confirmation for the selected date. Carrying belongings needs no storage confirmation. Both the comparison and the selected day show the time from return to the first calendar appointment, pickup, check-in or preparation for the airport, whichever comes first. Name the endpoint. Clear storage confirmations when switching modes, even if a request fails. No score or automatic preference.

Only a fresh single-day check after an explicit choice can enter the existing copy or update flow. Back, cancel and baggage switches do not write. Test the narrow layout and heading focus.
