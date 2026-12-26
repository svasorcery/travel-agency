## Context

The comparison already contains at most two validated journeys for one confirmed brief. Their local calendar dates, stops, price components and individual selection tokens are sufficient to answer this request.

## Goals / Non-Goals

Support cheaper flight and accommodation while keeping walks on specified days. A walk means at least one scheduled stop that day. Individual stops can change. Exclude new inventory, arbitrary replanning, models, editing saved trips and guarantees about total travel cost.

## Decisions

- Interpret a bounded Russian phrase locally only on submission. Reject the whole request on extra or negated conditions. Keep only weekday constraints and review state in the current comparison. Discard them on invalidation. Do not retain source text in storage or send it to Host.
- Use the selected card as reference or explicitly name the first ranked card when none is selected. Never preselect a radio. Reuse component-level exact price comparison. Separate estimates for meals and transfers from the compared amount.
- Read local calendar dates directly, independent of browser timezone. Accumulate requested walk days across turns. Require an explicit release for a conflicting day. Guard manual choice and save as well as the proposed action. Keep the existing expiry, recovery, ownership and separate save paths.
- Exercise both outcomes on the same October weekend. Changing the requested day from Saturday to Sunday demonstrates a feasible saving without adding inventory. The evening journey loses Saturday in both cases.

## Risks / Trade-offs

Limited vocabulary can reject a valid paraphrase. Show the supported format and keep prior decisions on rejection. A walk on a given day may have a different route, so the interface must state what is being compared. A new search ends this local review.
