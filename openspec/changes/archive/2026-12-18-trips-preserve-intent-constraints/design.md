# Design

## Context

Local rules v1 returns one candidate per message. Only a concrete value can be the previous alternative. A blocked or missing field has no such value. Transferring a value clears its evidence and reconfirmation only validates the brief. See proposal.md.

## Goals / Non-Goals

Keep conditions for the current local creation session independently of that field lifecycle. No transcript, additional HTTP call, new model, supplier or availability claim. Keep the existing rules API and ordinary manual mode.

## Decisions

- Derive a bounded set of typed conditions from each explicitly submitted turn after successful decoding. Keep canonical values only. Use existing candidate issues and the same validated date and money helpers. No prompt concatenation or side effects.
- Check proposals, explicit choices and form values with the same predicates. A weekend means the range covers Saturday and Sunday. A shorter overlap needs a decision. A named duration counts calendar days inclusively or hotel nights separately. A total money limit stays manual and in its stated currency. A group size does not waive children.
- Keep uncheckable requirements visible with individual decisions. Do not equate relaxed pace with a walking limit, a single displayed flight with proof of no stops, or a known subtotal with an all-in price.
- A compatible edit satisfies a condition without deleting it. Only explicit removal or a clear targeted change releases it. Reset, manual exit, page exit and identity changes dispose of the session.

## Risks / Trade-offs

- Finite Russian vocabulary misses some phrasing. Explain supported scope, expose unresolved requirements and keep manual editing available.
- Multiple conflicting wishes or size limits must fail closed without losing the previous review. Guard stale actions and keep the comparison and saved-selection contract unchanged.
