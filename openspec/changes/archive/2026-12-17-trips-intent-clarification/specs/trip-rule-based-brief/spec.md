## ADDED Requirements

### Requirement: Clarify the same local trip over multiple turns

Local rules SHALL ask one focused Russian question at a time about missing or ambiguous required route, inclusive dates and adult count, or a blocking issue. Subsequent answers SHALL update the same transient review, preserve unrelated decisions and keep the evidence for each field tied to its source. Defaults SHALL NOT silently answer questions. Unmentioned interests, pace, title and optional money SHALL NOT require a question.

#### Scenario: An incomplete weekend request

- **WHEN** a traveler starts with «В Питер на выходные», supplies «Из Москвы», exact dates and then «двое взрослых»
- **THEN** the destination survives, each answered question gives way to the next, the date pair stays together and the summary shows the proposed trip for explicit review.

#### Scenario: Correction, contradiction and manual edits

- **WHEN** a traveler explicitly corrects a prior proposal or gives incompatible counts or ranges without a clear correction
- **THEN** the correction replaces only that proposal while competing values require a field-specific choice. Unrelated accepted fields, manually corrected values and exact money survive. No text overwrites a manual decision without explicit acceptance.

#### Scenario: Unrecognised or unsupported answer

- **WHEN** an answer cannot resolve the question or requests an unsupported city or party
- **THEN** the issue stays visible with a repair path. Earlier valid fields survive and no unsupported default enables comparison.

### Requirement: Contain clarification within the current creation session

Each free-text turn SHALL require explicit submission to local rules and disclose only that turn. Editing, clarifying and confirming SHALL have zero comparison, preview, save and booking side effects. Only the current confirmed structured brief SHALL enable comparison in local mode. Restart and return to manual entry SHALL discard the conversation while preserving the form.

#### Scenario: Compare and save after clarification

- **WHEN** the traveler confirms the completed review, explicitly compares and chooses one of two options
- **THEN** one comparison receives only structured fields. Only a separate save submits the chosen selection. A subsequent edit before saving invalidates the previous result and requires fresh confirmation.

#### Scenario: Try the fictional comparison interactively

- **WHEN** a developer starts the disposable fictional comparison profile with interactive inspection
- **THEN** the same local clarification, comparison and save actions are available until the developer closes the demo. Closing the workspace removes its test plans. Inspection supplies no automated acceptance result.

#### Scenario: Interrupted or unavailable turn

- **WHEN** an answer fails, times out or the local capability disappears
- **THEN** the manual form remains usable and there is no automatic retry or model fallback. A recoverable failure allows another attempt without losing prior decisions.

#### Scenario: Obsolete reply or departure

- **WHEN** input or the form changes even if reverted, the traveler restarts, cancels, leaves creation or changes owner during a turn
- **THEN** obsolete replies cannot alter fields or authorize comparison. Restart, cancellation and session exit remove private questions, evidence and answers.
