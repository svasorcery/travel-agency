## ADDED Requirements

### Requirement: Maintain Petersburg v2 as an immutable release

The Petersburg maintenance baseline SHALL identify the reviewed v2 package by its exact manifest hash while preserving the original v1 files. Subsequent preparation SHALL require a version greater than the reviewed baseline.

#### Scenario: Inspect and reproduce the reviewed Petersburg package
- **WHEN** an operator inspects or reproduces current Petersburg data
- **THEN** the tool uses the reviewed v2 identity, exact retained source, original build instant and validity. Candidate preparation leaves the reviewed files in place.
