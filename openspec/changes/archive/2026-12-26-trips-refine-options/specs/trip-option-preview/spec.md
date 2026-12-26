## ADDED Requirements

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
