## Context

The comparison already owns the original cards. The event check returns one result per card. December hotel transfers depend on the first and last stops.

## Goals / Non-Goals

Preserve the selected flight and expense estimates, validate responses against their request and describe only proven conflicts. Do not modify old plans or automatically persist proposals.

## Decisions

- With no remaining marks, use the displayed original card for the same pair only if every required walking day still fits. Do not send an empty rebuild or synthesize a selection.
- Focus the chosen schedule on explicit switching. List all walking days in the summaries.
- Use the selected day's window end and its binding return deadline, independent of other days. Prioritize unavailable required dates and the actual remaining time over generic explanations.
- Separate unrequested events from bound and historical events. Validate empty-day windows even when there are no stops.

## Risks / Trade-offs

The December aggregate return allowance can differ from the final day's. Expired choices remain readable only. Empty-day windows must remain consistent after a cold read.
