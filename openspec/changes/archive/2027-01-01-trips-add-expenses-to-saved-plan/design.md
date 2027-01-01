## Context

The editor hid both inputs when the optional estimates object was absent and ignored the first change. The workspace client already negotiates expenses on read and write.

## Goals / Non-Goals

Allow first entry, editing and clearing on a saved plan. Keep initial plan creation and saved historical option facts unchanged.

## Decisions

Keep the draft object absent until the first value. When a traveler undoes all new estimates, restore the original absence. Clearing previously saved amounts still sends explicit nulls. Use the existing editor validation, subtotal and revision checks. Keep the totals section independently addressable.

## Risks / Trade-offs

An empty object can make an otherwise untouched plan appear dirty. Tests cover clearing before save and the distinct case of explicitly erasing saved amounts.
