## Context

Catalogue C and the existing RT5/H4 weekend provide the saved calendar, the evening eligibility check and the prepared walking durations. The original hotel is fictional and has no verified address.

## Goals / Non-Goals

Explain both journeys for a single fixed meeting venue. Keep the saved itinerary, timings from the entrances, independent Sunday restrictions and selection checks intact. No travel provider, itinerary optimizer, scheduling or separate cost ledger.

## Decisions

Resolve two Saturday marks by walkAfter and secondBlockId. Use half-open intervals and the current calendar including unmarked appointments. Retain the checked evening deadline and blocked reasons. Decline a positive day result on ambiguous inputs, invalid minutes, unavailable departure or conflict. Separate walking time from the two manual travel estimates.

Treat the transfer field as the price of all transport for the group. Clear it across the fixed mode boundary. Keep temporary data only while comparing the same entrance and saved revision. Reuse 2.5 cost arithmetic.

## Risks / Trade-offs

A 19:50 appointment overlaps the original 18:45–20:09 walk. It blocks the original evening, so an earlier checked departure is needed for a numerical shortfall. No alternative calculation may create a selection.
