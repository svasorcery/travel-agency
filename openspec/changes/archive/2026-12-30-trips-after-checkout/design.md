## Context

The saved catalogue C Petersburg weekend supports a single ordered walk, fixed hotel meetings and a separate pre-check-in choice.

## Decisions

Reuse the existing planner, hotel calendar checks, baggage choices and revision commands. The afterCheckout request explicitly replaces the walk-after condition and allows moving this walk to Sunday. Preserve explicit required dates and do not overwrite existing Sunday visits. The room remains available only through the recorded checkout.

Use checkout as the earliest departure. Storage uses 15 minutes for handover and 10 for pickup. Keep the final 15 minutes before the existing airport reserve free for both choices. Check all timed entries on the walking day and the uninterrupted buffer before the second meeting. Never reuse Saturday's confirmation. Estimates carry no selection.

## Scope

Historical fictional weekend only. No evening walks, new locations, paid storage or comparison redesign.
