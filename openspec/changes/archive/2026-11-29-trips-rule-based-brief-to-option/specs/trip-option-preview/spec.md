## ADDED Requirements

### Requirement: One explicit option request from reviewed local fields

In local rules mode preview SHALL become available only for the current confirmed draft with a supported route, party and date range, no unresolved blocking fields, and valid manual money. Discovery, editing, parsing, correction and confirmation SHALL trigger zero previews. One explicit «Подобрать вариант» action SHALL use the existing option-preview contract once and display only the matching original Host response.

#### Scenario: One click on the reviewed historical brief

- **WHEN** the traveler confirms the historical Moscow to Petersburg brief, leaves the title and budget empty, retains RUB and clicks «Подобрать вариант»
- **THEN** exactly one POST to `/api/trips/option-preview` carries only the structured brief, including the reviewed origin, both dates, two adults, architecture and relaxed pace. Duplicate clicks while pending send no second request. There are zero plan, receipt or commercial writes.
- **AND** the original response and card agree on round-trip RT1, hotel H1, two nights, the ordered walks per day, 18 000 RUB for the party's flights, 12 000 RUB for the stay, and the unknown final total. For A the arrival is 09:00 and the first-day walk starts at 14:20. For B arrival is 20:00 and no walk fits on day one.

#### Scenario: Incomplete, unsupported or stale review

- **WHEN** exact dates are unresolved after «на выходные», the destination is Казань, or a valid Trips brief exceeds the pilot's party, length or horizon
- **THEN** the local workflow explains the affected field and sends zero preview requests, including through the ordinary preview button while this mode is active.
- **WHEN** a traveler edits the phrase or a reviewed parameter after dispatch, starts another review or signs out
- **THEN** the old card, its save action and late replies are invalidated. An intentional subsequent selection requires the current reviewed values. Network failure or view refresh never retries a preview automatically.

### Requirement: Save the option actually shown after local review

Only a separate explicit save on an eligible, current card SHALL pass its original owner-bound selection to the existing saved-option contract. Saving, checking an uncertain write and opening a saved trip SHALL require zero new parsing or preview requests. A failed or unavailable selection SHALL NOT offer an actionable save.

#### Scenario: Save B then reopen cold

- **WHEN** the owner receives catalogue B from the one preview and clicks «Сохранить поездку»
- **THEN** one POST to `/api/trips/saved-options` uses its selection token and optional title. The owner can open the one revision-1 plan by its returned ID. Its protected historical snapshot contains the confirmed trip facts with no source phrase or evidence.
- **WHEN** Host, Keycloak and PostgreSQL are restarted on the same data and keys with parsing, preview, walking generation and selection saves disabled
- **THEN** a fresh signed-in session opens the same B plan from the owner's list, sees arrival at 20:00, check-in at 21:30, no first-evening walk and the recorded second-day stops. Reading requires no token, parsing, regeneration, supplier or model call.

#### Scenario: Partial availability and lost save response

- **WHEN** the preview has no match, is unsupported, or the displayed option has a missing or expired selection
- **THEN** the traveler sees the existing outcome or readable card and cannot save it as a selected option.
- **WHEN** a save response is lost
- **THEN** recovery keeps the issued ID and original selection for the owner and uses the existing check-by-ID or explicit replay. No automatic mutation, second preview or duplicate plan occurs.
