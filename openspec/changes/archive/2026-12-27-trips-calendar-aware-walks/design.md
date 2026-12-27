# Design

## Context

The source revision binds the private calendar. One editable event is already linked by ID.

## Goals / Non-Goals

Support multiple confirmed hotel commitments. Keep the existing one-walk-per-day model. Exclude arbitrary addresses, geocoding, supplier calls and model use.

## Decisions

Resolve manual IDs against the owned revision. Split local stay windows before deducting travel. A walk requested after a meeting requires its date. Keep the final veto for unmarked entries. Untimed notes impose no intervals.

Persist selections with their original intervals in protected walk decisions and restore unchanged matches only. Reuse existing atomic writes. Parse only complete local requests tied to unique timed entries and known places.

## Risks / Trade-offs

Three dates, eight blocks per day and the existing deadline bound the search. Earlier histories have no additional marks.
