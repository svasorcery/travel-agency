# Design

## Context

The comparison pool accepts four flights and four hotels at most. A two-day visit with an evening arrival and an 11:00 return has no walking window. The existing weekday fixture and saved selections must keep their meaning.

## Goals / Non-Goals

Provide a repeatable, strictly fictional two-day journey under the October Testing profile. Keep the date guard, weekday offers, recorded December profile, history, schema and real-time selection expiration unchanged. No live search or model access.

## Decisions

- Select a bounded inventory by the exact Saturday and Sunday dates within each existing fictional catalogue. Use distinct offer IDs and the same route, occupancy, schedule, price, budget and itinerary checks. Avoid expanding the ranking bound or rewriting historical offers.
- Both flights return Sunday evening. Noon checkout leaves Sunday morning for a walk even after a late arrival. Use one whole-room Saturday price and explicit party fares.
- Reuse the comparison discovery dates to advertise the weekend. Single-preview discovery keeps its weekday example. The local form offers an explicit matching date choice after discovery. A weekend request alone never fills in dates.
- Keep the existing weekday comparison assertions and add weekend coverage through the actual API and browser. Only a selected card can be saved.

## Risks / Trade-offs

The fixtures cover one weekend only. Other date pairs must not be shifted. A capped budget may yield fewer options. Neither the catalogue nor the walking evidence is current travel advice.
