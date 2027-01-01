## Context

The saved option contains historical price components. The current saved workspace supplies the budget and current expense estimates. The existing entrance comparison supplies the three checked windows.

## Goals / Non-Goals

Explain the hypothetical change for a single entrance. Keep hotel replacement, travel between addresses, automatic scheduling, recommendations and price discovery out of scope.

## Decisions

Use a local draft keyed by entrance and workspace revision. Parse amounts with the existing money helpers. Add only known line items once, never the workspace subtotal on top of them. Treat calendar estimates as common extras unless explicitly excluded. Distinguish missing categories, missing block estimates and invalid input.

Use the existing checked departures and deadlines. Only compare feasible periods when both meetings can follow the traveler. A calculated latest finish cannot precede or equal the start of the second meeting.

## Risks / Trade-offs

The two entrances give estimates only. Surface uncertainty about baggage, passage and unchanged transfer times. Reset temporary edits on exit or plan change and never pass them to save or rebuild.
