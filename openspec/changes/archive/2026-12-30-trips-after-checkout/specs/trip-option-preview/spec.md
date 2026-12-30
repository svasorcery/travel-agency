## ADDED Requirements

### Requirement: Move a saved walk to the departure day after checkout

Trips SHALL only move the saved fictional weekend walk from Saturday to Sunday with explicit agreement to replace the walk-after condition. It SHALL preserve the ordered visits once, required days, current calendar and travel choices. A fresh baggage choice SHALL protect storage handling and the full airport reserve plus 15 free minutes before it.

#### Scenario: Explicit move after the Sunday call
- **WHEN** checkout is at noon, the flight is at 18:00 and the same route takes 84 minutes
- **THEN** free storage confirmed by the traveler allows 12:15–13:39 with pickup 14:35–14:45. Carrying belongings allows 12:00–13:24. Both protect the 15:00 airport departure.

#### Scenario: Incompatible calendar
- **WHEN** a required Saturday walk, existing Sunday visits, a timed entry or insufficient time prevents the move
- **THEN** no conflicting selection is offered. A blocked pickup can be checked separately without storage.
