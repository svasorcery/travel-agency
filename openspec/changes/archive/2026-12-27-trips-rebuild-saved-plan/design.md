## Context

Historical options remain readable independently of the current demo. Existing manual calendar changes must survive an explicit revision.

## Goals / Non-Goals

Support the fictional Petersburg comparison and one hotel commitment. Keep notes, manual stays, estimates, party, pace, prices with their provenance and required days. Avoid linked orders, external quotes, destination changes and automatic writes.

## Decisions

- Store structured place decisions and walking dates without transcript, bind the appointment to its editable block and ask for confirmation of unknown legacy decisions.
- Use fresh bounded calculations for displayed pairs. Bind new selections to the owner, source and revision. The user explicitly chooses between leaving, copying and applying.
- A copy keeps the source untouched. Apply retains the current ID and atomically creates a private copy of the previous version using the normal plan capacity, receipt, protection and concurrency checks. Both writes use the latest saved workspace.
- No silent overwrites, automatic retries or substitutions when a booking, conflict, unavailable calculation or newer revision intervenes.

## Risks / Trade-offs

Both actions require a free private plan slot. Manual calendar notes are carried forward. Their locations and journeys are not inferred. Historical costs are separate from user estimates.
