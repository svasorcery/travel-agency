## ADDED Requirements

### Requirement: Safe refinement edits and decisions

The refinement field SHALL NOT implicitly submit the surrounding plan form. Pending nonblank edits SHALL suspend decisions and saving until checked or discarded. The UI SHALL withhold actionable suggestions for expired selections, keep facts readable and explain invalid estimates before suggesting a save.

#### Scenario: Modified Enter

- **WHEN** a traveler uses Shift+Enter in the refinement field with a valid plan title
- **THEN** the form neither creates a plan nor discards the comparison.

#### Scenario: An unreviewed condition changes the decision

- **WHEN** the Sunday proposal is visible and the traveler types a request to keep Saturday
- **THEN** the previous choice action, direct card changes and saving are blocked. Submitting preserves both required days. Discarding the draft preserves the previous submitted condition.

#### Scenario: Stale selection or invalid expense

- **WHEN** a cheaper card expires or its entered expense is invalid
- **THEN** an expired card has no actionable recommendation. An invalid expense on the chosen card prompts correction instead of a save instruction. Neither case permits saving.
