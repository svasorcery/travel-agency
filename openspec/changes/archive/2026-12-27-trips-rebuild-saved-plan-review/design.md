## Context

The saved workspace may change independently from a proposal. Refreshing a list invalidates draft tickets. A submitted decision has its own lifecycle. Link records retain their revision after the last order is removed.

## Goals / Non-Goals

Preserve the exact pending action and selection until success, loss of authorization or explicit abandonment. Reuse local link codecs and owner checks. Keep ordinary saving and legacy history compatible.

## Decisions

- Isolate pending and uncertain operations from edits, new plans, navigation, and list refresh. Do not retry automatically.
- Treat a checked empty link collection or empty hotel slot as unlinked. Keep missing ownership, damaged payloads and active links fail-closed.
- Save required walking dates when the original comparison token is reused. Do not make a flight change implicit. Show group sizes for a changed party and omit savings.
- Publish the history capability header and both revision outcomes.

## Risks / Trade-offs

The link check must run again inside the write transaction. Tagged responses must not invalidate a newer identity. Forced failure cases are local browser fixtures.
