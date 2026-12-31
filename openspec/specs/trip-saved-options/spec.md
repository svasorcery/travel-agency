# trip-saved-options Specification

## Purpose

Позволяет владельцу в один шаг сохранить показанный вариант в личном плане и после нового входа увидеть выбранную поездку по дням вместе с историческими ценами.

## Requirements

### Requirement: Explicit creation from one displayed option

An explicit save SHALL create one owner-private Trips plan at revision 1 and its complete historical option atomically. The new plan SHALL be reachable from the success response and the ordinary owner's list. The operation SHALL accept only a valid owner-bound selection. It SHALL perform zero model, supplier, order, payment or reservation actions.

#### Scenario: Save with an empty title
- **WHEN** the traveler clicks «Сохранить поездку» on the evening option with a blank title
- **THEN** Trips opens the created plan with a destination-and-date title; that same plan appears once in the owner's list. A valid explicit title is retained if supplied.

### Requirement: Atomic admission to the last owner slot

Ordinary creation and saving a selection SHALL serialize admission for the same issuer and subject. The limit is 100 active plans. A replay of a committed selection SHALL be resolved before first-use expiry and capacity checks. A failed transaction SHALL leave no partial plan, historical snapshot or receipt.

#### Scenario: Two requests redeem one selection at 99 plans
- **WHEN** two independent connections submit the same selection for an owner with 99 manual plans
- **THEN** one returns 201 and the other 200 with the same trip ID. A third connection sees exactly 100 plans, one new historical snapshot, one receipt and revision 1 for the new plan.

#### Scenario: Ordinary create wins the last slot
- **WHEN** the ordinary create holds the owner lock first, the selection save waits, and the ordinary create commits
- **THEN** the ordinary create returns 201 and the selection save returns 409 Trips.CapacityExceeded. The owner has 100 plans and no snapshot, plan or receipt for the losing selection.

#### Scenario: Selection save wins the last slot
- **WHEN** the selection save holds the owner lock first, the ordinary create waits, and the selection save commits
- **THEN** the selection save returns 201, the ordinary create returns 409 Trips.CapacityExceeded, and a repeat of the winning selection returns 200 for the same plan at full capacity. Exactly one new snapshot and receipt exist.

#### Scenario: First writer rolls back while the other waits
- **WHEN** a selection save has written uncommitted rows for the last slot, another create waits for that owner's lock, and a failure rolls the first transaction back
- **THEN** the waiter can create the 100th plan. Independent observations show only the winner's records. A retry of a rolled-back selection that now competes with 100 committed plans receives the capacity conflict.

### Requirement: Historical calendar and price meaning

Reopening SHALL display the selected flight legs, local times, hotel and nights, walking dates, windows and ordered stops exactly as saved. Flight and hotel SHALL be labelled «Запланировано». The saved view SHALL retain the recorded provenance (fictional catalogue or dated offer snapshot), reference instant, versions, attribution, price components in their original currencies and unknown expenses. It SHALL distinguish these amounts from editable user estimates.

#### Scenario: Cold reopen of the evening plan with generation disabled
- **WHEN** the owner saves B, closes the browser, stops Host, Keycloak and PostgreSQL, resumes with the same database and keys, keeps Trips and historical reads enabled, but disables walking generation, option preview and selection issuance/creation
- **THEN** a fresh authenticated browser opens the same ID from the owner's list without a selection token. The revision and digest of the canonical historical snapshot match the values before restart.
- **AND** it shows planned RT1/H1 for two adults and two nights, arrival at 20:00 and check-in at 21:30 on 28 October 2026, no walk that evening, Green Bridge then Stroganov Palace on the 29th for 38 minutes, check-out at 08:00 and return departure at 11:00 on the 30th. Known costs remain 18,000 RUB plus 12,000 RUB; the trip total remains unknown.
- **AND** reading the saved calendar requires no preview, discovery response, current data release, repricing, model, supplier, order, payment or new mutation.

#### Scenario: Changed catalogue and expired source
- **WHEN** B is reopened with generation enabled and A selected, or after the previously used source has expired
- **THEN** the saved B facts are returned without regenerating an option. These checks are additional to cold reopening with generation disabled.

#### Scenario: Different price basis and later manual edits
- **WHEN** a one-night option with a supplier net amount or a trip with a 1 EUR budget is saved and reopened
- **THEN** net remains distinct from traveler price and foreign charges retain their currency. No currency conversion or budget-fit claim is invented.
- **AND** ordinary title, notes or calendar edits preserve the historical option, keep the manual subtotal separate and never double-count the saved price.

### Requirement: Idempotent and recoverable save of one selection

One issued selection SHALL identify at most one plan across concurrent submissions and lost responses. The UI SHALL suppress a second in-flight click and SHALL NOT automatically resend a mutation. An explicit replay SHALL identify the original plan without changing its title, revision or contents. Replay SHALL NOT resurrect a deleted plan.

#### Scenario: Commit succeeded and the original response was lost
- **WHEN** the first POST commits but its response is dropped before the browser receives it
- **THEN** the UI keeps the issued trip ID and token in the owner's current session, shows an uncertain result and sends no automatic mutation. A check of that specific ID opens the committed option; an explicit retry with the same token returns 200 and the original ID, including at full capacity. The original title, snapshot and revision are preserved.

#### Scenario: A read returns 404 before the original transaction commits
- **WHEN** the first save is still uncommitted, the user checks the issued ID, receives 404 and refreshes the list
- **THEN** the operation stays uncertain. The UI preserves the original ID and token, keeps ordinary creation blocked for this operation and permits an explicit retry with that same token. Releasing the original transaction and the waiting retry produces exactly one saved plan.
- **AND** starting a distinct trip while the result is uncertain requires an explicit decision to abandon recovery. A late response cannot navigate the user away from the new trip.

#### Scenario: Expired token used for a committed or unused selection
- **WHEN** a genuine owner-bound token is submitted after its first-save expiry while the write route is enabled
- **THEN** the committed, still-existing selection returns 200 with its original ID even at full capacity. An unused expired token is refused. When writes are disabled the owner can still verify a committed result via GET by ID.

#### Scenario: Deleted selection and receipt cleanup
- **WHEN** a saved plan is deleted and its selection is replayed before or after the receipt is pruned
- **THEN** neither attempt recreates the plan. First-use admission and receipt pruning use the same authoritative expiry boundary, including for requests delayed by the owner lock.

### Requirement: Private bounded storage and compatibility

The server SHALL derive ownership from the authenticated principal, validate the issued selection and bound decrypted payloads and responses. The snapshot SHALL be protected at rest and removed with its plan. Reads SHALL conceal foreign plans. Old manual plans, versioned workspace APIs and confirmed-order links SHALL retain their existing behavior.

#### Scenario: Foreign owner or substituted data
- **WHEN** a second owner tries to redeem another owner's selection, read its plan, or submits altered selection bytes or client-supplied prices
- **THEN** no private option is disclosed and no write occurs. Private responses use no-store; tickets and snapshot details stay out of URLs, logs, browser persistence and SSR.

#### Scenario: Historical and ordinary plans coexist
- **WHEN** a traveler reopens an old manual plan and a new plan saved from a preview
- **THEN** the old plan opens normally; only the latter has a historical option. A storage or protection failure is shown distinctly from the absence of a saved option.

### Requirement: Schema-first compatibility for stored options

The additive saved-option schema SHALL be installed and verified before a new Host serves Trips traffic. The preceding Host SHALL support ordinary manual plan reads and creates on the expanded schema. With the migration missing, the new Host SHALL report Trips unready, including when option saving is disabled; normal startup SHALL NOT apply migrations.

#### Scenario: Upgrade with manual plans already present
- **WHEN** the old Host and schema contain a manual plan, the additive migration is applied, and the old Host remains active
- **THEN** that Host can read the existing plan and create another with no historical option. The new Host on the expanded schema can read both and create an ordinary plan with saving off. Enabling saving is a separate step.

#### Scenario: Missing schema or unreadable stored evidence
- **WHEN** the new Host is checked against an unmigrated schema, or the historical payload of an existing saved plan cannot be read with the configured keys
- **THEN** the former fails readiness without changing the schema. In the latter case the historical view reports unavailability; only an authorized manual plan with a genuine NULL snapshot reports no saved option.

### Requirement: Save the explicitly selected comparison card

Each savable card SHALL carry its own owner-bound selection and future plan ID. Choosing a card SHALL be local. A separate save SHALL send its original selection, optional title and any entered estimates for that card. The resulting private plan SHALL contain only that card's historical facts. The comparison and switching choices before saving SHALL create zero plans, historical snapshots or receipts.

#### Scenario: Change selection and save the evening arrival

- **WHEN** the traveler compares the two example cards, chooses the morning card, switches to the evening card and explicitly saves
- **THEN** one save uses the evening card's selection. The result is one revision-1 plan and one receipt for that ID, with arrival at 20:00, check-in at 21:30, no first-day walk and the 24,000 RUB flight-and-room price. The other card's future ID does not open a plan.

#### Scenario: Expired or missing selection

- **WHEN** the selected card has no usable selection or expires before first use
- **THEN** its save action cannot create a plan. The UI keeps both cards readable and clearly marks availability. Changing only the title before dispatch preserves a current choice.

### Requirement: Recover and reopen the same compared journey

Recovery from an uncertain write SHALL refer only to the selection already sent, including for explicit replay. Once saved, a fresh owner session SHALL reopen that single journey without generating, ranking or comparing again. Previous A/B snapshots and ordinary plans SHALL remain readable.

#### Scenario: Unknown write outcome

- **WHEN** the response to saving the second card is lost
- **THEN** the client keeps its original future ID and selection for check-by-ID or explicit replay. A premature 404 does not authorize saving the other card. Replaying a committed selection returns the same ID with one plan and receipt. There is no automatic save or comparison.
- **WHEN** the traveler explicitly leaves recovery
- **THEN** both old cards are cleared and a fresh comparison is available. A late reply cannot navigate away from the new context. A committed plan remains discoverable in the owner's list.

#### Scenario: Cold reopen with option features disabled

- **WHEN** the services restart on the same data and keys with comparison, preview, parsing and save disabled and the owner reopens the evening plan from the personal list
- **THEN** its flights, hotel, daily stops and historical prices match the chosen original card. No selection token is needed. A second owner sees a 404 for the plan, and a foreign or tampered selection creates no plan.

### Requirement: Reopen the selected December trip as a private snapshot

The system SHALL preserve the exact dated offer, v2 package identity, programme and prices of the explicitly selected December trip in its protected historical record.

#### Scenario: Read the saved option after an owned stack restart

- **WHEN** the owner selects and saves one of the December trips and reopens it after Host, Keycloak and PostgreSQL restart with comparison disabled
- **THEN** the system returns the original saved option and a foreign owner cannot read it

### Requirement: Keep the selected option's editable expense estimates

The optional expense estimates SHALL accept only entered meal and transfer amounts for categories marked unpriced in the protected selection. Missing or null category values SHALL mean no supplied amount. The server SHALL use the selected brief's currency and ordinary planning-money validation. The first save SHALL store each supplied amount, including zero, in the editable whole-trip budget at revision 1. The original offer facts SHALL remain in the protected historical snapshot. A replay SHALL leave the committed entries and revision intact.

#### Scenario: Edit the budget after a cold reopen

- **WHEN** the owner saves the evening option with meal and transfer estimates, stops Host, Keycloak and PostgreSQL, restarts them with the same storage and keys, and opens the saved plan
- **THEN** both expense amounts appear in the existing editable plan and its user estimate subtotal.
- **WHEN** the owner edits and saves both amounts, then opens the plan again
- **THEN** the ordinary revision-checked update preserves the changed amounts and subtotal and the historical offer still matches the originally selected card.

### Requirement: Save the accepted rebuilt programme

After an explicit acceptance Trips SHALL save only the rebuilt card using its own current protected selection and that card's expense estimates. Cancellation SHALL leave the previous choice available. A comparison, rebuild or acceptance alone SHALL create no plan.

#### Scenario: Reopen the accepted evening walk

- **WHEN** the owner accepts the new evening programme, saves separately and returns after a restart
- **THEN** the stored flight, stay, price and ordered stops match the proposal. No generation runs during the read and no other owner can access the plan.

### Requirement: Save the accepted hotel event in the personal calendar

An explicitly saved proposal with a hotel event SHALL create one timed calendar entry at revision one from the protected selection, alongside the exact historical programme. Replaying a save SHALL NOT duplicate the event. Historical plans without events SHALL remain readable.

#### Scenario: Reopen the accepted call

- **WHEN** the traveler saves the rescheduled walk and later opens that trip
- **THEN** the event appears once in the editable calendar on the correct date at the accepted local times, with the selected walk in the historical programme. A later manual calendar edit leaves the historical option intact.

### Requirement: Check recorded hotel event windows even without visits

The protected history validator and the historical reader SHALL reject a displayed walking window which crosses the hotel event even if no visit was scheduled.

#### Scenario: Reopen a day without stops

- **WHEN** an empty day has a hotel event and a nonempty window spanning that event
- **THEN** validation fails. A day without any window or a valid non-overlapping window remains readable.

### Requirement: Preserve the previous version of a revised saved journey

A reviewed source-bound selection SHALL support an explicit separate copy or an atomic update that preserves the previous version as another private plan. The server SHALL check owner, revision, absence of linked reservations and capacity. The operation SHALL keep manual notes, estimates and stays and avoid duplicate events and repeated writes.

#### Scenario: Apply or keep a separate variant

- **WHEN** the owner accepts an updated proposal
- **THEN** the same plan ID shows the new schedule and its previous version remains accessible. Saving as a separate variant instead leaves the previous plan and revision unchanged.

#### Scenario: Reject stale or repeated changes

- **WHEN** a different owner tries to reuse a selection, the source changed before saving or the proposal expired before first use
- **THEN** no partial change occurs. Retrying an already successful decision does not duplicate the plan or calendar event.

### Requirement: Preserve a revision command and validate active links

Trips SHALL isolate a submitted command from concurrent editing and retain a lost-response command for same-token replay until explicitly abandoned or the session ends. Authorization refusal SHALL clear private data for that identity only. The store SHALL check active links both before calculation and under the write lock. OpenAPI SHALL describe eligibility and revision semantics.

#### Scenario: Refresh after losing a copy response

- **WHEN** the traveler refreshes the list after losing the response
- **THEN** recovery retains the original action and selection without automatic submission or allowing another copy.

#### Scenario: Remove the final link

- **WHEN** the last order or reservation is detached and its protected record remains
- **THEN** a verified empty record allows rebuilding. Active links and unreadable records prevent it.

#### Scenario: Reuse the initial card

- **WHEN** an event is removed without place marks and an obligatory walk survives on the original card
- **THEN** the confirmed calendar date is sent with the original selection and retained on reopening.

### Requirement: Preserve confirmed manual hotel entries across revisions

The protected selection and saved history SHALL retain confirmed calendar decisions alongside place and day preferences. Explicit copy and update SHALL preserve manual block identities, titles, notes, estimates, stays and brief. Only the chosen later meeting and, if expressly agreed, the shorter interval of the preceding marked walk-after meeting MAY change time. Trips SHALL recheck the selected shift, durations, buffer, other entries, permitted pin release and source revision when saving. Updating SHALL retain the previous version. Unknown, untimed, duplicate or stale references SHALL NOT authorize a write.

#### Scenario: Reopen after confirmation
- **WHEN** a reviewed programme is saved and reopened
- **THEN** matching hotel entries and the after-meeting choice are restored without duplicating any block. Changed or missing intervals are not silently selected.

#### Scenario: Concurrent calendar edit
- **WHEN** the revision changes after preview
- **THEN** the old selection cannot create a copy or replace the current plan.

#### Scenario: Accept a later meeting
- **WHEN** the traveler explicitly confirms a checked later start for a copy or update without changing the preceding meeting
- **THEN** only that block's start and end move by the chosen delay, preserving its title, ID, duration, note and estimate. The new hotel marks match the revised calendar. The original times remain in the source or previous version.

#### Scenario: Save one visit or two changed meetings
- **WHEN** the traveler confirms a reviewed concession
- **THEN** the single-visit plan releases the other pin without excluding it. The shorter-meeting plan preserves both pins and records both new intervals. Both preserve the current call, other exclusions and walk-after condition. Repeating the same decision does not write again.

### Requirement: Preserve a confirmed morning walk and baggage decision

Only an explicit replacement of the walk-after condition and a checked group baggage choice SHALL permit a separately confirmed copy or update. Trips SHALL validate the source revision, keep both hotel marks and all calendar entries and retain the selected morning times and baggage assumptions in the historical option. Older options SHALL remain readable.

#### Scenario: Reopen the accepted morning
- **WHEN** the owner saves a new morning programme
- **THEN** both meetings, their notes and estimates, the current Sunday call and the place decisions survive. The replaced walk-after mark is cleared. Updating keeps the previous plan and copying leaves the original unchanged.

#### Scenario: A changed plan or unconfirmed storage
- **WHEN** the owner cancels, storage is only assumed or the source revision has changed
- **THEN** the old choice cannot create a new plan or change the current one.

### Requirement: Retain an agreed after-checkout walk

Trips SHALL recheck the current revision and the after-checkout schedule before saving a confirmed copy or update. The saved plan SHALL keep the existing hotel times, current calendar, hotel marks, ordered stops, place decisions and selected baggage timeline. Older plans SHALL remain readable.

#### Scenario: Save and reopen
- **WHEN** the owner accepts an after-checkout programme
- **THEN** the walk appears only on Sunday. The source or previous version remains available and reopening displays the agreed times and baggage choice.

#### Scenario: No implicit save
- **WHEN** storage is assumed, the traveler cancels or another edit has changed the source revision
- **THEN** no change is applied from that preview.

### Requirement: Save a planned outdoor evening walk
Trips SHALL allow a separately confirmed copy or update only for a server-checked evening selection bound to the current saved revision. It SHALL retain the ordered visits once, the second meeting as the walk-after condition, the timing and the access warning. The flight, hotel, price, other day and both appointments SHALL remain intact.

#### Scenario: Reopen the plan
- **WHEN** the traveler updates a saved weekend with the 18:15–19:39 evening and opens it again
- **THEN** the plan shows both timed visits, return and spare time, the 15 minutes of rest, luggage in the room and uncertainty about access. The previous version is available.

#### Scenario: Refuse a stale selection
- **WHEN** the calendar changes before confirmation
- **THEN** no copy or update is committed from that selection.
