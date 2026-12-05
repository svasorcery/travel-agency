## ADDED Requirements

### Requirement: Select the reviewed Petersburg v2 package in Testing

The ordinary Petersburg itinerary flow SHALL select the exact reviewed v2 package when explicitly enabled in Testing. Availability, candidate metadata and data downloads SHALL agree on the dataset version and payload hash. The existing Petersburg v1 identity and derived-data URL SHALL remain readable.

#### Scenario: Testing uses the exact v2 identity
- **WHEN** an enabled Testing Host selects Petersburg v2 and the owner requests the supported itinerary protocol
- **THEN** availability and newly generated candidates identify the v2 package, and the client offers its immutable data URL.

#### Scenario: Historical plan after switch and withdrawal
- **WHEN** the owner reopens a saved v1 plan after the Host switches to v2, restarts or withdraws Petersburg generation
- **THEN** the original plan, protected row and keys remain readable and equal, and a withdrawn source refuses new generation.
