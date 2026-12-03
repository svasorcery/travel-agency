## ADDED Requirements

### Requirement: Keep the selected option's editable expense estimates

The optional expense estimates SHALL accept only entered meal and transfer amounts for categories marked unpriced in the protected selection. The server SHALL use the selected brief's currency and ordinary planning-money validation. The first save SHALL store each supplied amount, including zero, as one editable whole-trip expense block on the first plan day in revision 1. The original offer facts SHALL remain in the protected historical snapshot. Empty estimates SHALL remain absent. A replay SHALL leave the committed entries and revision intact.

#### Scenario: Edit the budget after a cold reopen

- **WHEN** the owner saves the evening option with meal and transfer estimates, stops Host, Keycloak and PostgreSQL, restarts them with the same storage and keys, and opens the saved plan
- **THEN** both expense amounts appear in the existing editable plan and its user estimate subtotal.
- **WHEN** the owner edits and saves both amounts, then opens the plan again
- **THEN** the ordinary revision-checked update preserves the changed amounts and subtotal and the historical offer still matches the originally selected card.

## MODIFIED Requirements

### Requirement: Save the explicitly selected comparison card

Each savable card SHALL carry its own owner-bound selection and future plan ID. Choosing a card SHALL be local. A separate save SHALL send its original selection, optional title and any entered estimates for that card. The resulting private plan SHALL contain only that card's historical facts. The comparison and switching choices before saving SHALL create zero plans, historical snapshots or receipts.

#### Scenario: Change selection and save the evening arrival

- **WHEN** the traveler compares the two example cards, chooses the morning card, switches to the evening card and explicitly saves
- **THEN** one save uses the evening card's selection. The result is one revision-1 plan and one receipt for that ID, with arrival at 20:00, check-in at 21:30, no first-day walk and the 24,000 RUB flight-and-room price. The other card's future ID does not open a plan.

#### Scenario: Expired or missing selection

- **WHEN** the selected card has no usable selection or expires before first use
- **THEN** its save action cannot create a plan. The UI keeps both cards readable and clearly marks availability. Changing only the title before dispatch preserves a current choice.
