## Context

The saved fictional weekend already has a revision-bound conflict review, explicit hotel marks, a walking order, a buffer and protected copy/update. Ordinary walks start after check-in.

## Decisions

Offer one replacement for the first day's saved route. Keep the same ordered visits and every other day's visits. Use the existing route search, hotel journey estimates and independent validator with a bounded morning interval only for this request. Keep the stay unchanged. Account for all timed entries, 15 minutes for check-in, 15 uninterrupted minutes before the first appointment and the requested free time before the second.

An estimate assumes hotel storage but cannot be written. The owner can explicitly choose no handover or confirm free storage for the displayed interval. Use fixed 15-minute handover and 10-minute pickup allowances. Reuse protected selection, owner and revision rules and keep the result in the private historical option. No manual calendar entries for baggage. Existing data remains readable.

## Scope

One walk on arrival day in the saved catalogue C weekend. No new location model, commercial actions or change to the December profile. Unknown opening hours stay visible. A refusal must leave the existing alternatives accessible.
