# trip-option-preview Specification

## Purpose

Путешественник может увидеть в форме Trips один воспроизводимый демонстрационный вариант поездки, в котором согласованы перелёт туда и обратно, ночи в гостинице и прогулки по дням.

## Requirements

### Requirement: Preview from the current trip form

The system SHALL offer an explicit private preview from the current unsaved creation form, using origin, destination, inclusive dates, adult count, currency, optional total budget, interests and pace. A supported request is Moscow to Saint Petersburg and back, one room, 1–2 adults, 2–3 days within the existing itinerary horizon. Preview SHALL preserve the form and require no saved plan or title.

#### Scenario: First request from the form
- **WHEN** an authenticated traveler leaves the title blank and changes the visible dates to 28–30 October 2026 for two adults, architecture and relaxed pace without applying the fields to a calendar
- **THEN** choosing «Подобрать вариант» sends the displayed brief once and displays the result. The form stays in creation mode with its edits. There are zero plan-create, apply or save actions.

#### Scenario: Missing origin or a day trip
- **WHEN** the origin is absent
- **THEN** the form asks for the departure city without silently choosing Moscow.

#### Scenario: Valid manual trip outside the pilot
- **WHEN** the traveler selects a one-day trip, three adults, another city pair or dates outside the supported horizon
- **THEN** the form identifies the unsupported condition and keeps the values available for ordinary manual planning.

#### Scenario: Pilot limits are known before reading evidence
- **WHEN** a valid brief is outside the supported direction, day count, group size or horizon and the evidence was withdrawn or both computation slots are busy
- **THEN** the request returns the same unsupported reasons as in a healthy profile, without reading evidence or occupying a slot. The declared release identity remains available for wire compatibility. A supported brief still requires admitted computation and valid evidence.

### Requirement: One compatible round trip and hotel stay

For a single preview, the system SHALL select at most one intact round-trip offer and one whole-stay offer. A pair SHALL match cities, local dates, party, occupancy, all nights, and modelled arrival/check-in and departure/check-out constraints. A returned option SHALL include both flight legs, hotel, stay dates, nights, calendar days and a reason for the selection. The October profile SHALL label its offers fictional. The December profile SHALL label its quotes as dated observations.

#### Scenario: Two nights for two adults
- **WHEN** one room covers two adults on the nights of the 28th and 29th and another offer covers only the first night
- **THEN** only the whole stay is eligible and the calendar shows arrival and check-in on the 28th and check-out and departure on the 30th.

#### Scenario: No compatible pair
- **WHEN** a return flight is absent, rooms cannot accommodate the party, or the only hotel's check-in closes before the modelled arrival
- **THEN** the traveler sees the specific missing or incompatible component and receives no complete option.

### Requirement: Walks fit local time windows

The system SHALL select outdoor stops within each day's local available window after flight, hotel and declared transfer allowances. It SHALL use the traveler's interests and pace, unique stops, reviewed directed paths and conservative modelled durations. The result SHALL expose window assumptions, walking coverage and unmet interests; unknown access hours SHALL remain visible.

#### Scenario: Early and late fixtures through the same form
- **WHEN** the October example uses RT1/H1, the early flight arrives at 09:00, check-in is at 14:00, and the daily walking period is 10:00–18:00 with 20 minutes reserved at each hotel end
- **THEN** on the 28th the stop window is 14:20–17:40 and the ordered stops are spb-general-staff and spb-pevchesky-bridge. On the 29th the window is 10:20–17:40 with spb-green-bridge and spb-stroganov-palace. On the 30th check-out at 08:00 for the 11:00 flight leaves zero stops.
- **WHEN** only the outbound flight times change to an arrival at 20:00
- **THEN** check-in moves to 21:30 and the 28th has zero stops with a reason. The 29th and 30th, the winning offer IDs, two nights and 30,000 RUB known subtotal stay the same.

#### Scenario: Independent verification of a finished route
- **WHEN** a proposed route within the relaxed daily cap needs 80 minutes inside a 50-minute stop window, or a 30-minute visit plus a 20-minute return is proposed with 40 minutes until mandatory hotel departure
- **THEN** independent verification rejects that finished option before publication. A valid route returning exactly at the deadline is accepted; known access intervals constrain the entire visit, and unknown hours are disclosed.

#### Scenario: No eligible walk on any day
- **WHEN** a valid package has no eligible stops in any available window
- **THEN** the result identifies missing walking coverage and does not present a complete trip option.

### Requirement: Reproducible choice and honest costs

The system SHALL first exclude infeasible pairs and known subtotals above the entered budget. It SHALL rank by distinct requested interests covered, then stops within pace, then price completeness for flight and stay, then lower comparable complete price, then stable flight/hotel IDs. Equal inputs, source versions and evaluation time SHALL yield the same selection and explanation under reordered input.

#### Scenario: Explain the winning option
- **WHEN** two eligible pairs have equal price coverage but one covers more requested interests
- **THEN** that pair wins and the response identifies the preference it meets. An exact tie resolves by stable offer IDs.

#### Scenario: Preferences and partial costs compete
- **WHEN** A covers two requested interests and has 30,000 RUB known plus an unknown mandatory fee, while B covers one interest and has a complete flight and stay price of 24,000 RUB
- **THEN** A wins without a budget and with a 30,000 RUB budget, with the unknown fee and indeterminate final fit visible. With a 25,000 RUB budget A is excluded and B wins.

### Requirement: Component-level traveler costs

The system SHALL count every known mandatory traveler component in the requested currency once as a lower bound for the whole party and stay. Included taxes SHALL NOT be re-added. Unknown fees, net prices, other currencies and unpriced trip expenses SHALL retain their individual meanings. A known subtotal within budget SHALL NOT imply a complete trip price.

#### Scenario: Base price known and fee unknown
- **WHEN** a flight is 18,000 RUB, the room costs 12,000 RUB for both nights and a separate local fee is unknown
- **THEN** the known subtotal is 30,000 RUB and the fee remains unknown. At a budget of 25,000 RUB this pair is excluded. At 30,000 RUB it remains eligible with indeterminate total cost.

#### Scenario: Unknown traveler price
- **WHEN** the flight costs 18,000 RUB for the party and the hotel has only a supplier net amount
- **THEN** the result identifies 18,000 RUB of known traveler costs, unknown hotel price and indeterminate budget fit; it never treats the hotel as free.

#### Scenario: Traveler prices are known in a different currency
- **WHEN** the flight costs 18,000 RUB and the room costs 12,000 RUB for the whole stay, but the traveler enters a budget of 1 EUR
- **THEN** the card shows 30,000 RUB in known traveler charges and explains that comparison with 1 EUR requires an exchange rate. It makes no within-budget claim and never presents a zero EUR price for the trip. Net, included charges and unpriced expenses retain their individual meanings.

#### Scenario: Known costs exceed budget
- **WHEN** every compatible pair already exceeds the entered budget on known comparable costs alone
- **THEN** the result explains the budget conflict and presents no option as affordable.

### Requirement: Independent demo and fresh evidence

The preview SHALL require Trips, walking generation and its own switch together in the named isolated Testing profile. An authenticated traveler SHALL see source and reference date before selection. Manual inspection and automated acceptance SHALL use the same historical scenario and actual Host with zero model or supplier calls. The ordinary interactive stack SHALL retain wall-clock behavior.

#### Scenario: Open and inspect the example manually
- **WHEN** the developer starts the local spb-option inspection profile and opens its loopback URL
- **THEN** the actual form stays open for human input. It identifies the fictional catalog and 27 October 2026 reference date; the preview evaluates the immutable package at the scenario instant. Authentication, certificates and execution deadlines use real clocks.

#### Scenario: Feature discovery before selection
- **WHEN** the owner opens the new form in the enabled profile
- **THEN** availability metadata provides the server-owned profile ID, reference instant and example dates without creating an option. The button appears after successful discovery.
- **WHEN** either walking generation or the preview flag is disabled, or the ordinary demo or Production is used
- **THEN** discovery and preview are both 404, the button stays hidden and the ordinary form can still create a plan wherever Trips itself is enabled.

#### Scenario: Historical profile and expired package
- **WHEN** the named profile evaluates the released Petersburg package at its supported historical instant
- **THEN** it can produce a labelled historical demonstration with attribution and a working link to the offered data.
- **WHEN** that package is expired at the server's evaluation instant, withdrawn or damaged
- **THEN** the result reports unavailable data without substituting a fixture date, city or package.

### Requirement: Transient private result

The preview SHALL have no persistence or commercial side effects. Changing any input or leaving the creation context SHALL invalidate the displayed result. Only the latest matching response within the same authenticated session SHALL be displayed. Responses SHALL be private and non-cacheable.

#### Scenario: Edit during selection
- **WHEN** the traveler changes dates while a request is in flight, navigates to an existing trip or signs out
- **THEN** the former result and any late response disappear without modifying the draft, creating a plan, linking an order, reserving a room or initiating payment.

#### Scenario: Original Host response is visible in the browser
- **WHEN** the acceptance run exercises the reference brief against the actual Host with each catalog version
- **THEN** each click yields exactly one original preview response. Flight/hotel IDs, local flight times, nights, ordered stop IDs, windows, known subtotal and reported uncertainty in that response agree with the reference case and its visible representation. No browser fixture can fulfil the preview request.

#### Scenario: Disabled or unauthenticated
- **WHEN** the feature is off or an active profile receives a request without a valid owner session
- **THEN** the route returns 404 or 401 respectively before selection and shows no private result.

### Requirement: Optional save authorization on the current successful preview

For an authenticated owner, an explicitly negotiated save-capable preview SHALL bind the exact validated brief and displayed option to a server-issued selection. Issuance SHALL have zero persistent or commercial side effects. The existing preview contract SHALL remain available to clients using its original request.

#### Scenario: Open the evening result without saving
- **WHEN** a save-capable client requests catalogue B and receives an eligible option
- **THEN** it can display a save action alongside that exact result. Merely generating or viewing it creates zero plans and zero durable receipts.
- **AND** changing the brief, starting a new selection, leaving the form or changing owner invalidates the old action in that client.

#### Scenario: Uncertain save already in flight
- **WHEN** the save of a displayed option becomes uncertain and the owner checks the issued ID or refreshes the plan list
- **THEN** those reads neither request a new preview nor replace the original selection. In the current session the traveler can check again or explicitly retry that selection; choosing to abandon recovery is a separate action.

#### Scenario: Partial availability
- **WHEN** the save capability is unavailable, the server cannot issue a protected selection, or the result is unsupported or noMatch
- **THEN** the existing preview outcome remains usable and the UI offers no actionable save for that result.

#### Scenario: Original client
- **WHEN** the caller requests the original preview format
- **THEN** the response has its original strict shape, outcome semantics, privacy and zero-write behavior.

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

### Requirement: Explicit comparison from one current brief

An authenticated traveler SHALL be able to request a comparison from the current eligible manual or locally reviewed brief in the enabled Petersburg Testing demo. One action SHALL send one structured request and use a single catalogue, evaluation instant and walking dataset. The existing single-option formats SHALL remain compatible.

#### Scenario: Two arrivals in the same catalogue

- **WHEN** a traveler confirms Moscow to Petersburg, 28–30 October 2026, two adults, architecture and relaxed pace, then clicks «Сравнить варианты»
- **THEN** one POST to `/api/trips/option-comparison` reaches the Host. Both visible cards match the two items in the original response with their fictional round trips, complete stays and day plans. The click causes zero single-preview, save, model or supplier requests.

#### Scenario: Unresolved review and obsolete results

- **WHEN** the rule-based review still lacks an exact date or contains an unresolved city, or the traveler changes the brief, owner or creation context while comparison is pending
- **THEN** the former cannot start comparison and the latter cannot publish its superseded reply or authorize a save. A new comparison requires an explicit action.

#### Scenario: Old client and unavailable comparison

- **WHEN** comparison is disabled or an old client requests the ordinary preview with or without save negotiation
- **THEN** the former exposes no comparison action or route to the traveler and the latter receives its established one-option response. With comparison enabled, unauthenticated comparison requests disclose no trip facts and all private responses use no-store.

### Requirement: At most two distinct independently valid options

Comparison SHALL show the highest-ranked feasible candidate and at most one further candidate in the established ranking order with a traveler-visible difference. Each displayed itinerary SHALL pass the same date, group, stay, schedule, walk and budget checks as a single option. A technical identifier alone SHALL NOT count as a difference.

#### Scenario: Stable results with duplicates

- **WHEN** candidates include a duplicate differing only by IDs and two materially different journeys, or the source order is reversed
- **THEN** the same two journeys appear in the same order. Their visible differences come from flight times, stay, daily walks or costs. If all feasible choices are visibly equivalent, only one appears. When more than two differ, the ranking selects which two appear.
- **WHEN** a hidden duplicate ranks second and the evening itinerary ranks third
- **THEN** the first card explains its position relative to the displayed evening itinerary. With only one distinct result the label states that one option is shown.

#### Scenario: Budget narrows the choice

- **WHEN** the known costs of flight and room in the two-adult example are 30,000 and 24,000 RUB, and the budget is 25,000 RUB
- **THEN** only the 24,000 RUB card appears. With a 23,000 RUB budget the result contains zero cards, a budget reason and the editable form. Unsupported briefs carry their supported-scope explanation. Unavailable evidence or internal validation failure yields an availability error distinct from zero matches.

### Requirement: Explain the trade-off in comparable terms

Each card SHALL show both flight legs, arrival and check-in times, walks by date, whole-party flight cost, whole-stay price, known mandatory charges, missing amounts and unpriced expenses. A difference in money SHALL be described as a saving only when both compared flight-and-stay totals are complete and in the same currency for the same party and dates.

#### Scenario: The traveler trades an afternoon for 6,000 RUB

- **WHEN** the example compares arrivals at 09:00 and 20:00, check-ins at 14:00 and 21:30, round-trip fares of 18,000 and 12,000 RUB and an identical two-night room for 12,000 RUB
- **THEN** the traveler can see the first-day walk on the early option, the first available walk on day two on the evening option, and a 6,000 RUB difference for flights and room together. Meals and transfers remain unpriced on both.

#### Scenario: Complete RUB prices with a EUR budget

- **WHEN** all mandatory flight and room charges for the same party and dates total 30,000 RUB for the morning option and 24,000 RUB for the evening option, and the budget is in EUR
- **THEN** the traveler sees a saving of 6,000 RUB on flights and room. The budget assessment explains that an exchange rate is needed. No EUR total or claim of fitting the budget is inferred.

#### Scenario: Incomplete or non-comparable traveler prices

- **WHEN** one option has an unknown mandatory fee, only a supplier net room cost, or the two complete flight-and-room totals cannot be expressed in one currency without conversion
- **THEN** both cards show the available components with their currencies and limits. They make no exact savings claim or guarantee of meeting the whole-trip budget.

#### Scenario: Choose the evening option by its accessible name

- **WHEN** both demo cards appear and a traveler uses the keyboard to select «Вечерний прилёт, 20:00»
- **THEN** a screen reader distinguishes «Утренний прилёт, 09:00» from «Вечерний прилёт, 20:00». Each control and card uses its own heading. Only the evening card is selected, and saving uses its selection if available. Options with equal arrival times use another meaningful difference in their accessible names.

#### Scenario: A card can be compared but cannot be saved

- **WHEN** the service cannot issue a usable selection for one card, or saving is unavailable for both
- **THEN** the traveler can still compare all returned facts. Only a card with a current selection can enable the save action.
- **WHEN** comparison finishes within its shared two-second computation budget but the optional save-readiness check times out after one additional second
- **THEN** both cards are readable with no actionable selections. Exhausting the computation budget itself yields a timeout instead of a partial comparison.

### Requirement: Compare the dated December offers in Testing

The system SHALL offer a separate, explicitly enabled Testing profile for comparing the observed Moscow–Saint Petersburg round trips and one stay for two adults on 15–17 December 2026. The profile SHALL bind the observed offers and the exact validated Petersburg v2 package. It SHALL identify prices as a dated observation and keep meals and transfers unpriced.

#### Scenario: Compare morning and evening arrivals

- **WHEN** an authenticated owner compares the matching brief in the December profile
- **THEN** the system returns the morning trip at 32,532 RUB and the evening trip at 33,732 RUB, with a first stop at 14:53 on arrival day for the morning trip and no arrival-day walking window for the evening trip.

#### Scenario: The hotel walks determine the stop window
- **WHEN** this profile schedules a day using the pinned v2 walking estimates between the hotel and the chosen first and last stops
- **THEN** the stop window starts after the modelled walk from the hotel and ends early enough for the walk back, within the applicable hotel opening, closing and departure constraints. The displayed hotel-walk allowances are the longest planned approaches and returns across days with a walk.

#### Scenario: Identify a separate test profile

- **WHEN** the October Testing profile is selected or the app runs outside Testing
- **THEN** the December offers are unavailable and the existing profile and its package retain their ordinary behavior

### Requirement: Traveler-entered expenses in trip comparison

The comparison SHALL let a traveler enter a whole-party estimate in the comparison currency for each unpriced meal or transfer category on each option. The view SHALL show the updated sum from valid estimates and known mandatory charges without counting charges already included in another price. An empty field SHALL remain unknown. The calculator SHALL accept an explicit zero and mark invalid or negative entries without treating them as zero.

#### Scenario: Expenses change the cheaper option

- **GIVEN** two options with complete RUB flight-and-stay prices and unpriced meals and transfers
- **WHEN** the traveler fills both estimates for both options
- **THEN** the view shows each estimated total and the difference, or an equal-price result when both estimates match.

#### Scenario: Expenses or prices remain incomplete

- **WHEN** a required price is unknown, an expense is missing or invalid, or the charges span currencies
- **THEN** the view labels the calculated amount as partial, shows amounts by currency, and withholds an estimated difference until both options have complete totals in one common currency.

#### Scenario: Selection uses the original offer

- **WHEN** the traveler enters estimates and explicitly saves one of the options
- **THEN** the save uses the original selection and only the valid nonempty estimates entered for that option. An invalid estimate on the chosen card requires correction or clearing before dispatch.

#### Scenario: Another comparison starts with empty estimates

- **WHEN** the traveler starts another comparison after entering estimates
- **THEN** the new comparison starts with empty estimate fields.

### Requirement: Fictional Petersburg weekend

The October Testing profile SHALL advertise 31 October–1 November 2026 in comparison discovery and support that exact pair for one or two adults on both preview and comparison. Comparison SHALL rank two distinct fictional round trips with a one-night stay using the same feasibility checks and owner-bound saving rules as the existing weekday journey.

#### Scenario: Two weekend choices

- **WHEN** an authenticated traveler compares the Moscow–Petersburg weekend for two adults, architecture and relaxed pace without a budget
- **THEN** both options return on Sunday, charge for Saturday night only and allow a Sunday walk. The earlier arrival allows a Saturday walk too. Both show complete flight and room prices with meals and transfers unpriced.

#### Scenario: Budget and scope

- **WHEN** the budget excludes the more expensive option or the traveler requests dates without offers
- **THEN** only eligible options appear and the system never moves the trip to a different date. Weekday offers and the December profile retain their existing schedules and prices.

#### Scenario: Historical weekend plan

- **WHEN** the owner explicitly saves one weekend card and later reopens it
- **THEN** only the selected round trip, one night, both dates, programme and prices are restored without a new comparison.

### Requirement: Refine a comparison by price and walking day

Trips SHALL answer Russian requests for a cheaper option with a walk on a named weekday using only displayed cards, local dates with stops and complete same-currency flight and stay prices, excluding meals and transfers. Each walk requirement SHALL persist until explicitly released or the comparison ends. A request SHALL NOT change the brief, choice or estimates, send data or persist text. Saving SHALL require a separate action on an explicitly chosen compatible card.

#### Scenario: Evening arrival prevents a Saturday walk

- **GIVEN** the fictional October weekend for two with the 09:00 arrival at 24,000 RUB as reference
- **WHEN** the traveler asks «Хочу дешевле, но сохрани прогулку в субботу»
- **THEN** the view shows the 6,000 RUB saving and the missing Saturday walk on the 20:00 option. The reference stays unchanged and the conflicting option cannot be chosen or saved without explicitly dropping that condition.

#### Scenario: Sunday walk remains possible

- **WHEN** the same comparison starts with only a request to keep the Sunday walk and pay less
- **THEN** Trips offers the 18,000 RUB option and discloses the loss of Saturday. The traveler can keep the original or explicitly choose the alternative. Saving uses only the chosen selection and its own estimates.

#### Scenario: Ambiguity and repeated requests

- **WHEN** the traveler adds another day, asks just for a lower price, or enters a condition outside the supported language
- **THEN** earlier walk requirements remain active. Unsupported phrases are rejected in full. An unselected comparison identifies its reference without choosing a card.

#### Scenario: No demonstrable saving

- **WHEN** only one option is available, charges are incomparable or equal, or the reference is already cheapest
- **THEN** Trips makes no cheaper offer. A replaced or invalidated comparison discards its temporary refinement and no expired selection becomes savable.

### Requirement: Safe refinement edits and decisions

The refinement field SHALL NOT implicitly submit the surrounding plan form. Pending nonblank edits SHALL suspend decisions and saving until checked or discarded. The UI SHALL withhold actionable suggestions for expired selections, keep facts readable and explain invalid estimates before suggesting a save.

#### Scenario: Modified Enter

- **WHEN** a traveler uses Shift+Enter in the refinement field with a valid plan title
- **THEN** the form neither creates a plan nor discards the comparison.

#### Scenario: An unreviewed condition changes the decision

- **WHEN** the Sunday proposal is visible and the traveler types a request to keep Saturday
- **THEN** the previous choice action, direct card changes and saving are blocked. Submitting preserves both required days. Discarding the draft preserves the previous submitted condition.

#### Scenario: Stale selection or invalid expense

- **WHEN** a cheaper card expires or its entered expense is invalid
- **THEN** an expired card has no actionable recommendation. An invalid expense on the chosen card prompts correction instead of a save instruction. Neither case permits saving.

### Requirement: Rebuild walks with required and excluded places

Before saving, the traveler SHALL be able to request new walks for a displayed Petersburg flight and stay. A proposal SHALL preserve the brief, exact offer, walking dates, itinerary constraints and budget checks, include each pinned place once, and omit excluded places. Only explicit submission SHALL recompute. Conflicts, stale replies and failed requests SHALL NOT replace the original choice or cause any write.

#### Scenario: Cheaper weekend with favourite stops

- **WHEN** the traveler requests the evening arrival with the General Staff arch and Pevchesky Bridge required and Green Bridge excluded
- **THEN** the checked Sunday route includes both requested stops, costs 18,000 RUB for flight and room, and shows the loss of Saturday against the 24,000 RUB morning journey. The original remains available.

#### Scenario: No compatible programme

- **WHEN** the relaxed traveler requires three stops in the only available walking day or requires a Saturday walk with evening arrival
- **THEN** Trips explains the conflict without relaxing pace, moving dates or replacing the flight. The traveler can revise the conditions or return to the original.

#### Scenario: Private structured request

- **WHEN** the user submits a rebuild
- **THEN** exactly one bounded private request carries the brief, offer identifiers and constraints without free text. Invalid identifiers, duplicate or overlapping decisions and out-of-trip dates fail closed. No supplier, model or booking is invoked.

### Requirement: Revise a walk without losing the last accepted programme

Trips SHALL keep the accepted programme available during another edit, expose new stops for marking and show every new comparison from its heading. Calculation SHALL be independent of saving. An inconsistent schedule SHALL be rejected before acceptance.

#### Scenario: Another edit fails

- **WHEN** a traveler accepts a rebuild, edits it again, obtains a conflict and cancels that edit
- **THEN** the last accepted programme, place decisions and selected expenses remain available. A separate return restores the original comparison.

#### Scenario: Revise a new place and review on a narrow screen

- **WHEN** a proposal adds a new place and the traveler edits the conditions
- **THEN** the new place can be pinned or excluded alongside earlier decisions. A successful calculation focuses the heading and brings the beginning of the comparison into view before acceptance.

#### Scenario: Readable comparison without saving

- **WHEN** the original selection is unavailable or expired
- **THEN** the traveler can explicitly recalculate. A proposal without a selection is readable but cannot be saved. Expiry of a previous selection never marks a current new choice as expired.

#### Scenario: Walk before arrival

- **WHEN** a response schedules a walk before arrival or outside the local stay and transfer limits
- **THEN** the client rejects the proposal, preserves the draft and offers no acceptance or save for that response.

### Requirement: Check one mandatory event at the hotel

A traveler SHALL be able to specify, edit and remove a single same-day hotel event before saving. Only explicit submission SHALL check the displayed pairs, once per pair. Walks SHALL preserve the brief, required days and marked places and allow the complete outbound walk and return outside the event. A required event SHALL fit between check-in and checkout in destination time. The UI SHALL show the trade-off and require an explicit choice.

#### Scenario: Short Sunday call

- **WHEN** the relaxed traveler requires the General Staff arch and Pevchesky Bridge and a Sunday call from 10:00 to 10:30 in the fictional Petersburg weekend
- **THEN** the evening option keeps both places, costs 18,000 RUB for flight and room and shifts the Sunday walk to 10:50–11:34, allowing a return by noon.

#### Scenario: Move the walk or explain a conflict

- **WHEN** the same call runs from 10:30 to 11:30
- **THEN** the morning option can put both visits on Saturday while the evening option cannot fit them. Trips explains the conflict without switching flights, removing the event or losing the last accepted proposal.

#### Scenario: Invalid or incompatible conditions

- **WHEN** time is malformed, the day is outside the trip, the event is outside the stay, a required walking day is blocked or a reply changes the event
- **THEN** Trips withholds the invalid proposal, preserves the earlier choice and permits correction. No booking, model call, supplier request or automatic save occurs.

### Requirement: Review hotel event changes against the selected journey

Trips SHALL support removing a sole event without losing the selected pair or its estimates. It SHALL show each walking day, focus the chosen schedule after switching and explain blocked dates and time using the actual daily constraints. Preview and comparison SHALL reject unsolicited events and contradictory windows.

#### Scenario: Remove the last constraint

- **WHEN** a traveler accepts a different flight with only a call and then removes the call
- **THEN** the traveler can explicitly keep that flight without the call, retaining its estimates and any required walking dates. No automatic save occurs.

#### Scenario: Inspect travel time and all days

- **WHEN** a traveler inspects another offer on a narrow screen
- **THEN** the chosen comparison comes into view with focus. The summary includes days without pins. Return time uses that day's return journey and respects the event deadline.

#### Scenario: Explain the actual conflict

- **WHEN** a required day is unavailable or the event occupies the only possible day
- **THEN** Trips identifies that day and the constraint without inventing required places or blaming a feasible day.

#### Scenario: Validate event scope

- **WHEN** an ordinary preview or comparison includes an unrequested event or a returned window overlaps the event even on an empty day
- **THEN** the client rejects the result and withholds selection.

### Requirement: Rebuild a saved fictional journey explicitly

The owner SHALL be able to request new walks for a saved fictional Petersburg option using the current saved brief, calendar event and known place decisions. Unavailable old preferences SHALL require explicit review. Viewing history or editing the draft SHALL NOT create plans or change the saved option.

#### Scenario: An appointment moves

- **WHEN** the owner changes a Sunday hotel call on a saved evening weekend and keeps the arch and bridge
- **THEN** Trips compares compatible walks, flight times and costs with the saved programme. A changed flight requires a separate choice.

#### Scenario: No compatible itinerary

- **WHEN** a required Sunday walk cannot fit around the appointment and hotel journeys
- **THEN** no conflicting variant can be saved. The traveler can edit the conditions or leave with the original intact.

### Requirement: Compare saved journeys without implicit substitutions

The saved rebuild SHALL require a separate flight decision whenever the saved flight is absent from the returned options. A change in the party SHALL be identified on both sides and SHALL NOT be described as a saving.

#### Scenario: Only the evening flight fits the new budget

- **WHEN** a saved morning flight is over budget and a fresh comparison contains only the evening flight
- **THEN** the traveler must explicitly inspect that flight before either save action is available.

#### Scenario: Fewer travelers

- **WHEN** a plan for two is changed to one adult
- **THEN** the old and new amounts show the corresponding group sizes without a saving claim.

### Requirement: Schedule saved walks around confirmed hotel entries

For a saved fictional Petersburg rebuild the owner SHALL be able to mark multiple timed manual blocks at the hotel and optionally require a walk after a selected block on its date. Trips SHALL resolve distinct references against the owned revision, respect the separate event, stay, transfers, walking limits, budget, required dates, pins and exclusions, and consider every eligible gap including both hotel journeys. Titles and notes SHALL NOT determine manual locations. Unmarked entries SHALL retain collision protection.

#### Scenario: An afternoon meeting displaces the saved walk
- **WHEN** a traveler marks the 31 October 14:30–15:30 meeting, keeps the Sunday 10:30–11:30 call and both pins, and requests a later walk
- **THEN** the morning flight can retain both places after the meeting, allowing travel each way. The review explains the changed times and the alternative's constraints before saving.

#### Scenario: No complete walk fits
- **WHEN** events leave insufficient time including approach and return or fall outside the stay for every displayed flight
- **THEN** each flight has a reason, no option can be saved and cancellation leaves the source unchanged.

#### Scenario: Local request is ambiguous
- **WHEN** a written request cannot be matched completely to a unique timed entry, confirmed call and known places
- **THEN** no partial edits or calculation are made and the owner can correct the request or select entries manually.

### Requirement: Review walks against the current saved calendar

The saved editor SHALL use the current workspace event as the baseline for additions, changes and removals. It SHALL preserve the draft on ambiguous requests, require review of outdated hotel decisions, and explain blocked dates using local walking limits.

#### Scenario: An instruction contradicts an earlier decision

- **WHEN** a request contains a conflicting place in either clause or asks to retain an incomplete call
- **THEN** the text remains available for correction and no partial choices, calculations or writes occur.

#### Scenario: Calendar changed since the previous programme

- **WHEN** the current call differs from the historical one
- **THEN** review shows the actual before and after times or explicit removal and only labels identical calendar events unchanged.
- **WHEN** a previously marked hotel interval moves, loses its time or disappears
- **THEN** the old choice is disclosed and calculation waits for explicit review without silently reapplying it.

#### Scenario: The requested day has no time for a walk

- **WHEN** another day has a hotel meeting or the selected meeting ends at or after the walking deadline
- **THEN** the explanation names the blocked required day or the deadline and does not display a reversed interval.

#### Scenario: Enter or return to the saved editor on a phone

- **WHEN** the owner opens the saved editor or edits the conditions again
- **THEN** focus starts at the saved form heading before the calendar controls. Calculation still brings the result heading into view.

### Requirement: Explain a feasible delay for one hotel meeting

For a saved fictional Petersburg option Trips SHALL let the traveler identify one confirmed timed manual hotel entry, set a maximum later shift and request a minimum return buffer. It SHALL calculate the earliest feasible meeting after a complete walk with both journeys, retaining flight, stay, budget, visits, pins, exclusions, required days, other dates and appointments. It SHALL distinguish the exact minimum from buffered and rounded choices. An out-of-bounds result SHALL NOT provide a save selection.

#### Scenario: Room to return before the meeting
- **WHEN** the two pinned visits require a return at 16:54 after leaving at 15:30 and a 16:00–18:00 meeting may move by 90 minutes with 15 minutes of buffer
- **THEN** review distinguishes the 54-minute minimum, the six minutes available at 17:00, the 17:09 boundary and a checked 17:15–19:15 choice with 21 minutes remaining. Sunday stays unchanged.

#### Scenario: A call changed in the calendar
- **WHEN** the saved original had a Sunday 10:30–11:30 call and the current calendar has 11:00–11:45
- **THEN** calculations, conflicts and the chosen review use 11:00–11:45. A change to unused free time does not change Sunday visits.

#### Scenario: Half an hour is insufficient
- **WHEN** the same meeting can start no later than 16:30
- **THEN** the traveler sees that 60 minutes leave a 24-minute shortfall even without a buffer. No proposal can be saved. Viewing or cancelling changes nothing.

### Requirement: Compare explicit concessions between hotel meetings

After a bounded delay fails on the saved fictional Petersburg itinerary, Trips SHALL check alternatives against the same revision, stay, flight, budget, other dates, current calendar and required walking dates. Each suggestion SHALL show precise changes, departure, timed visits, return and uninterrupted free minutes immediately before the second meeting. The original conflict and suggestions SHALL provide no selection. Explicit choice SHALL run the whole plan again before offering a separately confirmed write.

#### Scenario: Release one pin and reconsider the buffer
- **WHEN** a walk after 15:30 has two pinned stops and a 16:00 meeting may move at most 30 minutes with a requested 15 minutes free
- **THEN** each single visit is checked alone. The bridge returns at 16:25 with five minutes and the arch at 16:30 with a zero-buffer warning. A choice requires explicit acceptance of both the released pin and the smaller buffer.

#### Scenario: Shortening alone is insufficient
- **WHEN** the traveler wants both visits and 15 minutes free before 16:30 and can shorten the 14:30–15:30 meeting to 30 minutes
- **THEN** review explains why finishing at 15:00 leaves only six minutes, shows the latest finish 14:51 and the feasible starts 14:00 through 14:21 after check-in. Moving to 14:15–14:45 requires explicit agreement. The checked walk returns at 16:09 with 21 minutes free.

#### Scenario: No minimum exists for the original walk
- **WHEN** the original two-stop walk after 16:45 would cross 18:00 regardless of the delay
- **THEN** a 17:15 meeting movable to 17:45 still permits checked single visits or a shorter first meeting. The conflict includes no invented minimum or save selection.

#### Scenario: Another appointment or a tighter limit
- **WHEN** an unmarked interval or a tighter limit prevents a proposed change
- **THEN** no infeasible choice is issued. Neither walking hours nor the stay window expand.

### Requirement: Check the saved arrival-day walk before hotel check-in

For the saved fictional Petersburg weekend, Trips SHALL offer an explicit morning alternative to walking after a marked meeting. It SHALL keep the hotel stay, flights, budget, ordered visits, other days and both meetings. It SHALL use the first feasible interval after arrival and transfers, respecting all timed entries, walking limits, baggage handling, check-in, preparation and the requested uninterrupted buffer before the second meeting.

#### Scenario: Explicit free storage or no handover
- **WHEN** arrival at the hotel is 10:30, check-in is 14:00 and the same walk takes 84 minutes
- **THEN** assuming free storage gives a conditional 10:45–12:09 walk without a selection. Confirming free storage reserves 10:30–10:45 and 13:50–14:00. Carrying belongings allows 10:30–11:54 without handover.

#### Scenario: A calendar boundary
- **WHEN** the walk would return exactly at pickup
- **THEN** the walk fits. Returning one minute later, occupied pickup, insufficient time to check in or a broken meeting buffer prevents that plan. No meeting is moved automatically.

### Requirement: Move a saved walk to the departure day after checkout

Trips SHALL only move the saved fictional weekend walk from Saturday to Sunday with explicit agreement to replace the walk-after condition. It SHALL preserve the ordered visits once, required days, current calendar and travel choices. A fresh baggage choice SHALL protect storage handling and the full airport reserve plus 15 free minutes before it.

#### Scenario: Explicit move after the Sunday call
- **WHEN** checkout is at noon, the flight is at 18:00 and the same route takes 84 minutes
- **THEN** free storage confirmed by the traveler allows 12:15–13:39 with pickup 14:35–14:45. Carrying belongings allows 12:00–13:24. Both protect the 15:00 airport departure.

#### Scenario: Incompatible calendar
- **WHEN** a required Saturday walk, existing Sunday visits, a timed entry or insufficient time prevents the move
- **THEN** no conflicting selection is offered. A blocked pickup can be checked separately without storage.

### Requirement: Compare the two saved hotel walk periods

Trips SHALL let the traveler explicitly compare the same saved walk before check-in and after checkout without moving meetings or releasing places. Both results SHALL use the same source revision, meeting buffer and baggage mode. Comparison alone SHALL NOT select or save a change.

#### Scenario: Compare baggage choices
- **WHEN** the traveler compares the two days with hotel storage or with belongings
- **THEN** show both checked itineraries, handling times, return times and the interval until the next relevant deadline. Treat storage as conditional until the traveler confirms free storage for the selected day. Recheck that day before separate save confirmation.

#### Scenario: One period conflicts or the source changes
- **WHEN** a calendar conflict prevents one period, Saturday is mandatory, Sunday already has visits or the source is stale
- **THEN** show a checked refusal without a selection alongside any feasible option, do not offer a prohibited move and discard stale choices. Keep the existing individual checks available where applicable.

### Requirement: Compare two hotel entrances for the saved weekend walk

Trips SHALL let a traveler compare the same Arch to Singing Bridge walk from two prepared Petersburg hotel locations for each checked departure before check-in and after checkout. The estimate SHALL keep the calendar, programme, baggage mode and flight reserve fixed and SHALL NOT select a hotel or modify the trip.

#### Scenario: Compare a departure with and without baggage handling
- **WHEN** a traveler inspects the locations for a checked day or switches baggage mode
- **THEN** show the two directions of travel, total time walking including the link between stops, return and time left or missing before the nearest deadline for that mode. Make the common timing assumptions and conditional storage clear.

#### Scenario: Respect calendar limits and coverage
- **WHEN** a timed entry comes first, a day has no checked departure or the ordered route is unsupported
- **THEN** use the earlier commitment, preserve a blocked day's reason and never substitute fictional hotel allowances for missing directions. Returning exactly at the deadline fits.

#### Scenario: Return to the saved comparison
- **WHEN** the traveler leaves the location comparison
- **THEN** only the original hotel's checked choices can proceed to a fresh calculation and separate save confirmation.

### Requirement: Check a Saturday evening return after two hotel meetings

After a failed meeting delay review for a saved fictional Petersburg weekend, Trips SHALL offer an explicit estimate of the same Saturday walk after the second meeting. It SHALL keep both meetings, Sunday, the stay, flight, price, required days and place decisions. It SHALL include 15 minutes of rest with luggage in the room, both journeys and ordered visits. The default 18:00 limit SHALL remain unchanged.

#### Scenario: Return by 20:00
- **WHEN** the current meeting ends at 18:00 and the saved hotel journeys and programme take 20, 44 and 20 minutes
- **THEN** the traveler sees departure at 18:15, return at 19:39 and 21 minutes to spare. Exactly 20:00 also fits.

#### Scenario: Late return or occupied time
- **WHEN** the meeting instead ends at 18:30
- **THEN** the estimate shows departure at 18:45 and return at 20:09, nine minutes late. A conflicting calendar entry, including an unmarked one, or an unmet required day prevents a positive result.

#### Scenario: Unverified access
- **WHEN** evening opening hours or temporary passage are unknown
- **THEN** explain the uncertainty and possible closures. Only the reviewed outdoor Arch to Singing Bridge route for the October H4 weekend may proceed to a separate server check as a plan. Checking, going back and cancelling leave the trip intact and keep the existing alternatives available.

#### Scenario: Select a planned evening
- **WHEN** the traveler explicitly chooses a feasible evening with belongings in the room
- **THEN** the server rechecks the current revision, uninterrupted rest, both meetings and the full journey. No payable service or guaranteed access is implied. A late or conflicting return has no save selection.

### Requirement: Compare three saved walk periods together

After a failed meeting delay review for the fictional October Petersburg weekend, Trips SHALL show before check-in, after both meetings with a requested 20:00 return, and after checkout together for one saved revision. Each period SHALL show its timing, nearest deadline and conditions or its refusal. The existing individual checks and concessions SHALL remain reachable.

#### Scenario: Sunday is unavailable
- **WHEN** Saturday is required or Sunday already contains visits
- **THEN** compare morning and evening without requesting or offering a Sunday move and explain why it is unavailable.

#### Scenario: Compare and choose
- **WHEN** the traveler switches baggage mode or reviews the three periods
- **THEN** keep evening rest and belongings in the room independent of daytime handling. Require day-specific free storage confirmation when applicable and explicit agreement to move to Sunday. Only an explicit choice of a feasible original-hotel period can lead to a fresh server check and separate save confirmation. Back, cancellation and stale responses cannot commit a change.

#### Scenario: Compare evening entrances
- **WHEN** the reviewed Arch to Singing Bridge programme has a checked evening departure, even if the original return misses 20:00
- **THEN** show the saved reference and two prepared entrances at the same departure, including walking time, return and margin against the earlier of the next commitment and 20:00. Label assumptions and uncertain access. Do not select or save a different hotel, infer missing paths or change transfers.

### Requirement: Compare an entered stay price against the saved Petersburg weekend

In the catalogue C RT5/H4 location comparison Trips SHALL let the traveler evaluate one prepared entrance at a time using a hypothetical whole-party stay price, surcharge or discount. It SHALL preserve the saved option, calendar, budget, revision and usual selection flow.

#### Scenario: Separate the cost of the room from the cost of the trip
- **WHEN** the saved RUB flight and stay cost 18,000 and 6,000, meals and transfers are estimated at 3,500 and 1,500, and the budget is 30,000
- **THEN** a surcharge of 3,000 shows 29,000 versus 32,000 in known costs, a 7,000 room limit and a 1,000 surcharge limit. Changing the alternative transfer to 500 reduces the trip difference to 2,000.

#### Scenario: Incomplete estimates and invalid amounts
- **WHEN** comparing current estimates with a temporary alternative
- **THEN** include each known additional calendar cost once unless excluded from both sides. Show unestimated entries separately. Treat missing meals or transfers as unknown and explicit zero as known. Suppress dependent conclusions for missing or invalid values, unsupported prices and mixed currencies. Never promise full budget fit.

#### Scenario: Meetings and feasible windows
- **WHEN** the traveler says both meetings can take place at the alternative hotel
- **THEN** compare the same checked departures against their deadlines, preserving blocked periods, storage assumptions and evening warnings. Show a latest meeting finish only when later than its start. At an 18:30 finish the saved walk misses 20:00 by nine minutes and the Moika estimate leaves 22 minutes.
- **WHEN** the meeting locations are mixed or unknown
- **THEN** show only conditional entrance timings for the alternative and explain that travel time and price between addresses are unknown.

#### Scenario: Both meetings stay at H4
- **WHEN** the traveler selects the original hotel for both meetings
- **THEN** use independent whole-minute estimates for the outward and return legs. Keep both meetings fixed, allow 15 minutes each for check-in and preparation, stay at the meetings between them, then return to the new hotel before 15 minutes of rest and the same walk. Display this result separately from entrance-only timings. Only an unambiguous pair with both estimates, an eligible checked evening and no calendar conflict can support a positive schedule result.
- **WHEN** check-in starts at 14:00, travel takes 20 minutes and the first appointment starts at 14:30
- **THEN** show the 20-minute shortfall and 13:55 check-in finish requirement. Any evening estimate remains conditional.
- **WHEN** the first appointment starts at 15:00, the second ends at 18:30 and both journeys take 20 minutes
- **THEN** the Moika estimate leaves at 19:05 and returns at 19:58. Returning exactly at the earlier of the next appointment and 20:00 fits. An occupied interval or missing checked departure cannot be bypassed.

#### Scenario: All transfers for the alternative stay
- **WHEN** entering or leaving the fixed-address scenario
- **THEN** clear the alternative transfer input. Until the traveler enters the whole trip transport amount, including both rides where applicable, leave dependent comparisons incomplete. Accept explicit zero, count the amount once and keep the saved estimate unchanged.

#### Scenario: Temporary input
- **WHEN** a traveler enters values, changes baggage, switches addresses or leaves the comparison
- **THEN** cost edits make no requests or persistent changes. Keep them through a baggage recalculation for the same address and revision. Reset them on address change, exit or revision invalidation. Only the original hotel's checked choices can proceed to a separate save.

### Requirement: Compare an isolated historical hotel rate with the saved weekend

For the fictional catalogue C RT5/H4 weekend Trips SHALL support an explicitly isolated inspection build where a traveler can compare one decoded fictional Hotels rate at a time. Ordinary builds SHALL exclude sample offers. The example SHALL make no Hotels requests and SHALL NOT claim live availability or create, attach, replace or save any reservation or plan.

#### Scenario: Verify the rate before use
- **WHEN** a traveler inspects a sample
- **THEN** verify the search and rate snapshots, source, property, room, exact rate, matching dates and occupancy, and the earliest applicable expiry. Distinguish unsupported, failed, empty and limited results. Never use a stale response or infer an entrance from a property name.

#### Scenario: Whole-stay traveler total
- **WHEN** a stay for two has a 9,000 RUB traveler price and 600 RUB separately due, or a 9,500 RUB price and no local charges
- **THEN** show 9,600 or 9,500 for the stay. With 18,000 airfare, 3,500 meals and 2,300 transfers, show known estimates of 33,400 or 33,300. Do not add included amounts, cancellation penalties or duplicate representations. Show the scope of breakfast and cancellation separately.
- **WHEN** only a supplier cost is known or the traveler price or mandatory payments are incomplete, mixed-currency or unsupported
- **THEN** withhold the full alternative comparison, explain the missing evidence and allow a separate manual estimate.

#### Scenario: Different arrival assumptions
- **WHEN** the first meeting is at 15:00 at the original hotel, with a 20-minute ride and 15 minutes each for check-in and preparation
- **THEN** an explicitly assumed 15:00 check-in is 50 minutes too late while 14:00 leaves ten minutes. Preserve calendar conflicts and the checked evening deadline. Withhold positive scheduling when the time or mapped entrance is unknown. Do not transfer the saved hotel's daytime windows or baggage assumptions to the rate.

#### Scenario: Return to manual comparison
- **WHEN** the traveler changes rates, returns to manual input, switches address or revision, or the sample expires
- **THEN** discard obsolete derived facts and check-in assumptions. Preserve the existing manual comparison and independent confirmation of the original walk. Keep private details out of URLs and browser storage.
