# trip-rule-based-brief Specification

## Purpose

Allow a traveler creating a Petersburg demonstration trip to review fields extracted by local Russian-language rules before requesting an option.

## Requirements

### Requirement: Explicit local processing mode

Trips SHALL offer local rules as an explicit choice on the authenticated new-trip form. Before dispatch, it SHALL identify the first-party Trips Host, the historical demo and its supported direction. This mode SHALL be independently default-off, available only in the enabled Petersburg option Testing profile and usable with M3 and all model access disabled.

#### Scenario: Dispatch requires an action

- **WHEN** a traveler opens the form, types or pastes text, or selects the local mode
- **THEN** discovery can read public capability metadata but the text stays in the browser until the traveler explicitly requests parsing. Parsing produces a temporary review and zero preview, save or plan creation requests.

#### Scenario: Disabled, unauthenticated or failed

- **WHEN** the local switch or its preview prerequisites are off, including in Production
- **THEN** both local routes return no-store 404 before authentication, reading text or resolving processing dependencies. The local choice is hidden.
- **WHEN** the local route is enabled without a trusted authenticated owner, or an admitted request fails
- **THEN** authentication/ownership fails with 401/403 or the UI displays a bounded processing error, respectively. Neither case retries automatically or invokes M3. The ordinary manual form is still available to its authorized owner.

#### Scenario: Existing extraction client

- **WHEN** a client uses the model-assisted v1 contract with «из Москвы в Петербург» and a budget
- **THEN** origin and money remain manual-only in that contract. Local mode uses its own version and discovery and is never an automatic fallback for a model failure or vice versa. Local acceptance does not satisfy M3 evaluation task 6.3.

### Requirement: Evidence for a bounded route and dates

Local rules SHALL propose origin, destination, paired date-only dates, explicit adults, supported interests and pace only when supported by bounded evidence in the source text. Each slot SHALL distinguish extracted, missing, ambiguous, unsupported and invalid. The same rules version and text SHALL give identical field values, states and evidence. City roles, negation and date bounds SHALL be checked before transfer.

#### Scenario: The historical Petersburg phrase

- **WHEN** the traveler enters «Из Москвы в Питер с 28 по 30 октября 2026 года, двое взрослых. Хочется посмотреть архитектуру, гулять в спокойном темпе»
- **THEN** the preview of fields offers origin `moscow`, destination `saint-petersburg`, dates `2026-10-28` and `2026-10-30` inclusive, adults 2, interests [architecture] and pace `relaxed`. Each value points back to the original phrase, including the shared month/year for both dates. Budget and currency come only from the manual form.

#### Scenario: Weekend with no departure or party

- **WHEN** the traveler enters «В Питер на выходные» in a new form
- **THEN** only the destination is extracted. The UI requests origin, exact start/end dates and confirmation of the adult count. Interests and pace can be retained visibly from the form. No dates are inferred from the current weekend or demo example, and the initial one adult cannot enable selection silently.

#### Scenario: A city outside the demo despite a populated form

- **WHEN** the traveler enters «Из Москвы в Казань» over a form already complete for Petersburg
- **THEN** Moscow is evidenced as origin, «Казань» is shown as an unsupported destination and the UI explains the Moscow–Petersburg round-trip limit. The traveler can edit the phrase or explicitly change the requested destination. Generic confirmation or keeping the Petersburg default cannot unlock preview.

#### Scenario: Conflicting or impossible fields

- **WHEN** a brief names two competing destinations, two adult counts, incompatible paces, an impossible/reversed range, or three inclusive days with an explicit four-day duration
- **THEN** the affected field or date pair carries a blocking issue and its evidence. The UI requires an explicit resolution and accepts independent valid fields. No value wins by order and no value is silently clamped.

#### Scenario: Wishes outside supported interpretation

- **WHEN** text contains a negated interest, “нас двое”, a group with a child, a missing year or only a relative date expression
- **THEN** a negated interest is never offered as positive, an unclear party needs an explicit adult count, a child cannot silently be omitted, and exact dates require clarification. The composition or date conflict must be resolved for a supported option.

### Requirement: Selective transfer and explicit use of form values

Local review SHALL keep the source phrase, candidate and editable form distinct. It SHALL show old and proposed values, their provenance and unresolved issues. Transfer choices SHALL start unchecked. The traveler SHALL be able to accept selected fields, keep valid form values explicitly, or enter validated corrections. Only the date pair can transfer together. Budget and currency SHALL stay manually editable.

#### Scenario: Partial form and corrections

- **WHEN** a form already has Moscow, 28–30 October 2026, two adults and a 25 000 RUB budget and the text says «В Питер, архитектура»
- **THEN** destination and architecture alone are attributed to the phrase. Selected fields transfer to the draft, the other values survive, and retained inputs are identified as coming from the form. A traveler-entered adult count or revised date pair is identified as a correction. The full reviewed structured values govern any later preview.

#### Scenario: Amount appears in the phrase

- **WHEN** a phrase mentions a budget or currency
- **THEN** review flags the span for a field-specific decision. The traveler can explicitly accept the visible amount/currency, edit them in the form or explicitly choose no budget. General confirmation cannot dismiss a mentioned budget or conflicting paces. Earlier values survive until changed, and absence of an amount never becomes zero.

#### Scenario: Partial confirmation

- **WHEN** the traveler transfers only a valid origin while dates are unresolved
- **THEN** only the selected origin enters the draft, unresolved questions stay visible, and neither a calendar mutation nor a preview can result. A retained value that conflicts with the text requires a field-specific resolution.
- **WHEN** the traveler transfers architecture, then resolves an outstanding adult-count conflict in the same review
- **THEN** the first transfer preserves the issue for the resulting draft revision and the second decision can finish review without resending the phrase. An intervening unrelated edit cannot be accepted as part of that transfer.

#### Scenario: Edit, change of context or late reply

- **WHEN** there is a manual edit during parsing, a new phrase, a switch of mode, owner or form, or an edit followed by a reset to the previous value
- **THEN** a reply or confirmation from the old attempt cannot overwrite the form or authorize preview. An edit within review is explicitly correctable and requires fresh confirmation of the resulting values. Leaving the creation context discards the transient candidate.

### Requirement: Transient private processing with zero model spend

The source phrase SHALL be processed transiently in the browser and first-party Trips Host only. Local parsing SHALL invoke zero models, model transports, accounting writes or suppliers and incur USD 0. Responses including failures SHALL be no-store. No raw text, quotes or text hash SHALL reach the preview, selection token, saved plan, logs, traces, analytics, messages, URLs, browser persistence, SSR or test receipts.

#### Scenario: Size, invalid data and failures

- **WHEN** the input exceeds 1000 Unicode scalars, 4096 UTF-8 bytes of text or an 8 KiB body, including a body of unknown length, or contains malformed Unicode or invalid structure
- **THEN** the request fails with 413 for excess size or 400 for invalid input, before processing. A result must fit 16 KiB and error details never echo the phrase.

#### Scenario: Observable zero and private disposal

- **WHEN** the demo exercises a success, a clarification, an unsupported request and a processing error with fictional identifiable test text
- **THEN** processing records show zero model/bus dispatches, supplier calls, accounting reservations/charges, model tokens and USD spent. The marker is absent from durable/browser/observability outputs. Completing or discarding review, signing out or leaving the page clears the source and evidence from the UI.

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

### Requirement: Preserve conditions when a value is clarified

Local review SHALL keep recognised trip conditions separate from the current values. New messages, quick picks, partial transfer, manual edits and reconfirmation SHALL recheck applicable conditions. Conflicting fields SHALL stay out of bulk selection and transfer. No general confirmation, preview, comparison or save of a stale option SHALL bypass a conflict.

#### Scenario: Weekend followed by weekdays

- **WHEN** a traveler requests a weekend and supplies 28–30 October 2026 in another turn or selects those demo dates
- **THEN** the review identifies the Wednesday–Friday mismatch, keeps the route and asks to change dates or explicitly give up the weekend. Selecting the example alone does not grant that decision.

#### Scenario: Compatible dates are not a lasting waiver

- **WHEN** dates include Saturday and Sunday, then a later manual edit changes the trip to weekdays
- **THEN** the weekend becomes a conflict again, even after previous confirmation. Compatible dates do not guarantee any offer.

#### Scenario: More than one condition

- **WHEN** a duration, calendar condition, party restriction, manual money limit or excluded preference is followed by incompatible values
- **THEN** each supported condition is checked separately. Resolving one leaves the others in effect, and a correction to a different field cannot withdraw them.

### Requirement: Make unverified constraints explicit in the private review

The system SHALL disclose when recognised requirements cannot be checked by the fictional profile. Continuing without an unmet requirement SHALL require a specific decision. Conditions SHALL stay transient and leave no transcript or additional fields in option or save requests.

#### Scenario: Inexpressible requirements

- **WHEN** a traveler requests no stops, limited walking or travel with a child
- **THEN** ordinary dates, an adult count and a pace alone cannot make those requests disappear. The traveler can explicitly drop each condition or return to manual planning.

#### Scenario: Session boundaries and side effects

- **WHEN** a turn is cancelled or obsolete, or the traveler restarts, leaves local mode or changes account
- **THEN** a late reply adds no conditions. Leaving the session clears them. No resolution starts a search, booking, or save.

### Requirement: Explicit compatible weekend example

In the enabled fictional comparison profile the local review SHALL offer the advertised Saturday–Sunday pair as an explicit answer to a weekend date question. The suggestion SHALL NOT transfer dates, remove conditions or request options without the corresponding user action.

#### Scenario: From a weekend wish to comparison

- **WHEN** the traveler starts with «Хочу в Питер на выходные», supplies Moscow, chooses the proposed weekend and confirms the party
- **THEN** the weekend condition remains active and the valid fields can be confirmed. Only a separate comparison requests both options.

#### Scenario: Weekdays are still a conflict

- **WHEN** the traveler supplies Wednesday–Friday despite the weekend request
- **THEN** confirmation remains blocked until the dates change or the traveler explicitly withdraws the condition. Choosing different dates can return to the weekend example.
