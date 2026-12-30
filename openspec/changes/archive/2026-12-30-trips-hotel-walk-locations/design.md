# Design

## Context

The saved weekend already has a verified departure and time to the next commitment for each available day. The two example properties are locations only. The fictional H4 remains the traveler's stay.

## Goals / Non-Goals

Isolate the effect of walking distance while holding departures, appointments, airport reserve and baggage handling fixed. Leave hotel selection and evening walks for later.

## Decisions

Show an optional read-only view within the two-day comparison. Reuse its baggage switch and calendar results. Keep only the two measured legs per entrance for the Arch followed by the Singing Bridge, with the existing hotel approach pace of 45 m/min rounded up separately. Use the actual programme duration and include the walking segment between visits in the walking total. Compare the projected return with the same nearest deadline, including unmarked appointments. Exact equality leaves zero minutes.

## Risks / Trade-offs

The estimates answer whether the same departure would fit. A blocked source period has no departure to compare. Keep its reason and do not infer a new route. Do not extrapolate to other stop orders or known access windows. Hotel availability, storage and transfer times for the example properties are unverified. Keep the saved itinerary, decisions and price separate from the examples.
