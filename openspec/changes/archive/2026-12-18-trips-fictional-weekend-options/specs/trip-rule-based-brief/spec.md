## ADDED Requirements

### Requirement: Explicit compatible weekend example

In the enabled fictional comparison profile the local review SHALL offer the advertised Saturday–Sunday pair as an explicit answer to a weekend date question. The suggestion SHALL NOT transfer dates, remove conditions or request options without the corresponding user action.

#### Scenario: From a weekend wish to comparison

- **WHEN** the traveler starts with «Хочу в Питер на выходные», supplies Moscow, chooses the proposed weekend and confirms the party
- **THEN** the weekend condition remains active and the valid fields can be confirmed. Only a separate comparison requests both options.

#### Scenario: Weekdays are still a conflict

- **WHEN** the traveler supplies Wednesday–Friday despite the weekend request
- **THEN** confirmation remains blocked until the dates change or the traveler explicitly withdraws the condition. Choosing different dates can return to the weekend example.
