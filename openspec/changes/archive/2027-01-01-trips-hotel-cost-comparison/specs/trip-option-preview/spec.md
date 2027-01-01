## ADDED Requirements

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
- **WHEN** either meeting stays at the original address or the answer is unknown
- **THEN** show only conditional entrance timings for the alternative and explain that travel time and price between addresses are unknown.

#### Scenario: Temporary input
- **WHEN** a traveler enters values, changes baggage, switches addresses or leaves the comparison
- **THEN** cost edits make no requests or persistent changes. Keep them through a baggage recalculation for the same address and revision. Reset them on address change, exit or revision invalidation. Only the original hotel's checked choices can proceed to a separate save.
