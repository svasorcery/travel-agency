# Saving a specific comparison card

## ADDED Requirements

### Requirement: Save the explicitly selected comparison card

Each savable card SHALL carry its own owner-bound selection and future plan ID. Choosing a card SHALL be local. A separate save SHALL send only its original selection and optional title. The resulting private plan SHALL contain only that card's historical facts. The comparison and switching choices before saving SHALL create zero plans, historical snapshots or receipts.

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
