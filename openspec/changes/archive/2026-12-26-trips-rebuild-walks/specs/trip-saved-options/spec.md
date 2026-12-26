## ADDED Requirements

### Requirement: Save the accepted rebuilt programme

After an explicit acceptance Trips SHALL save only the rebuilt card using its own current protected selection and that card's expense estimates. Cancellation SHALL leave the previous choice available. A comparison, rebuild or acceptance alone SHALL create no plan.

#### Scenario: Reopen the accepted evening walk

- **WHEN** the owner accepts the new evening programme, saves separately and returns after a restart
- **THEN** the stored flight, stay, price and ordered stops match the proposal. No generation runs during the read and no other owner can access the plan.
