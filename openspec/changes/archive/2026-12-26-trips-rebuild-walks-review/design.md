## Context

The two original cards, a proposed programme and an accepted programme have different lifetimes. Saving is independent of comparison.

## Goals / Non-Goals

Preserve the accepted walk and its own estimates on a failed or cancelled revision. Keep both original cards accessible. Do not retain revision history or persist draft choices.

## Decisions

- Keep one accepted checkpoint while editing. Restore it on cancellation. A separate return from the accepted programme restores the original comparison.
- List original and proposed places with stable IDs. Keep all active decisions visible. Focus the heading and show the top of the comparison after each successful calculation.
- Submit a structured rebuild even when a selection is absent. Only the current accepted selection can save. Expiring an older selection must not invalidate a newer one.
- Check time bounds against arrival, stay, departure and the displayed offer. Keep the date-dependent approach and return allowances of the December package.

## Risks / Trade-offs

Retain a bounded set of places only within the current comparison. Use the original local stack for the normal path and isolated browser responses for exceptional availability, expiry and malformed schedules.
