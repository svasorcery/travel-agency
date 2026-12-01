# Comparing historical Petersburg trip options

## ADDED Requirements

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
