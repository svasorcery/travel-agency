## ADDED Requirements

### Requirement: Reopen the selected December trip as a private snapshot

The system SHALL preserve the exact dated offer, v2 package identity, programme and prices of the explicitly selected December trip in its protected historical record.

#### Scenario: Read the saved option after an owned stack restart

- **WHEN** the owner selects and saves one of the December trips and reopens it after Host, Keycloak and PostgreSQL restart with comparison disabled
- **THEN** the system returns the original saved option and a foreign owner cannot read it

## MODIFIED Requirements

### Requirement: Historical calendar and price meaning

Reopening SHALL display the selected flight legs, local times, hotel and nights, walking dates, windows and ordered stops exactly as saved. Flight and hotel SHALL be labelled «Запланировано». The saved view SHALL retain the recorded provenance (fictional catalogue or dated offer snapshot), reference instant, versions, attribution, price components in their original currencies and unknown expenses. It SHALL distinguish these amounts from editable user estimates.

#### Scenario: Cold reopen of the evening plan with generation disabled
- **WHEN** the owner saves B, closes the browser, stops Host, Keycloak and PostgreSQL, resumes with the same database and keys, keeps Trips and historical reads enabled, but disables walking generation, option preview and selection issuance/creation
- **THEN** a fresh authenticated browser opens the same ID from the owner's list without a selection token. The revision and digest of the canonical historical snapshot match the values before restart.
- **AND** it shows planned RT1/H1 for two adults and two nights, arrival at 20:00 and check-in at 21:30 on 28 October 2026, no walk that evening, Green Bridge then Stroganov Palace on the 29th for 38 minutes, check-out at 08:00 and return departure at 11:00 on the 30th. Known costs remain 18,000 RUB plus 12,000 RUB; the trip total remains unknown.
- **AND** reading the saved calendar requires no preview, discovery response, current data release, repricing, model, supplier, order, payment or new mutation.

#### Scenario: Changed catalogue and expired source
- **WHEN** B is reopened with generation enabled and A selected, or after the previously used source has expired
- **THEN** the saved B facts are returned without regenerating an option. These checks are additional to cold reopening with generation disabled.

#### Scenario: Different price basis and later manual edits
- **WHEN** a one-night option with a supplier net amount or a trip with a 1 EUR budget is saved and reopened
- **THEN** net remains distinct from traveler price and foreign charges retain their currency. No currency conversion or budget-fit claim is invented.
- **AND** ordinary title, notes or calendar edits preserve the historical option, keep the manual subtotal separate and never double-count the saved price.
