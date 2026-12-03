## MODIFIED Requirements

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
