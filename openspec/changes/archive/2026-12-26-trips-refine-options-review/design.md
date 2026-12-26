## Context

The comparison already owns the active days, estimate fields and owner-bound selections. The surrounding plan form accepts implicit submission.

## Goals / Non-Goals

Address the five review findings. Keep existing application deadlines, coverage, ownership, restart, data and privacy checks. Leave other profiles alone.

## Decisions

- Detach the input from implicit form submission. Only plain Enter or an explicit button evaluates the request. Store a pending flag, never the draft text, with the comparison.
- Keep expired cards readable. Check availability again at the moment of choice and show why saving is blocked. Watch refinement text in browser requests before the first keystroke.
- Bind the Windows comparison setup to its owned state. Allow a bounded cold database start, account for Docker probe latency and stage the same verified fictional map in the container.

## Risks / Trade-offs

Cold setup can take longer. Local copies must fail closed on missing files or different contents. Cleanup must retain its ownership checks and legacy saved state must remain readable.
