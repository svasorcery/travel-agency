## ADDED Requirements

### Requirement: Add the first estimates after saving a plan

The saved plan editor SHALL offer meal and transfer inputs even when the current workspace omits expense estimates. Viewing empty fields SHALL preserve a clean draft and existing calendar totals.

#### Scenario: Add one estimate
- **WHEN** a traveler enters an amount for only one category and explicitly saves
- **THEN** the ordinary revision-checked update includes that amount, preserves an unknown second category, and reopening shows the saved value. An explicit zero remains a known amount.

#### Scenario: Undo first entry or erase a saved value
- **WHEN** both newly entered amounts are cleared before saving a plan that had no estimates
- **THEN** the original absence is restored and no update is needed for those fields.
- **WHEN** a previously saved amount is cleared and saved
- **THEN** the submitted object explicitly clears that category, preserves any other category, and the fields remain available for future entry.
