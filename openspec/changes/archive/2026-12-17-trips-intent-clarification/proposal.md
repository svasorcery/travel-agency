# Proposal

## Why

A traveler who gives dates or group size in a second message currently has to repeat the whole trip or switch to manual corrections. A new review can also mistake a default for an answer.

## What Changes

- Ask a focused question and accept follow-up Russian phrases or explicit field choices in the same transient review.
- Keep independent decisions and manual edits, surface conflicting values, and require fresh confirmation before comparison.
- Allow a clean restart and a return to the manual form without sending an implicit request.

## Capabilities

### New Capabilities

### Modified Capabilities

- `trip-rule-based-brief` gains multi-turn clarification within the existing local rules mode.

## Impact

Angular Trips creation and offline tests. Reuse the version 1 rules endpoint, option comparison and saved selections. No new transport, persistence, model access, supplier calls or changes to M3.
