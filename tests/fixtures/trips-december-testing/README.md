# December Testing map fixture

The [versioned Petersburg v2 package](../../../modules/trips/Travel.Modules.Trips.Infrastructure/Itineraries/Data/saint-petersburg-outdoor/2/)
contains the exact seven files of the verified build.
The December local stack verifies the manifest and each file before it starts services.
Run this command from the repository root.

```sh
node tools/trips/local-stack.mjs e2e --profile compare-spb-december-2026 --small-subnets
```

The manifest SHA-256 is `222a6b48126efee5cd354c56763fb0523e967f53b75d8ac2c25c080240f6f089`.
The map uses the [BBBike Petersburg extract](https://download.bbbike.org/osm/bbbike/SanktPetersburg/)
published on 29 November 2026. Its source SHA-256 is
`ee3c4c703e635700eb057b77bb757ed108d5d8c835050d3f0cc54b52ebd294fb`.
The [attribution file](../../../modules/trips/Travel.Modules.Trips.Infrastructure/Itineraries/Data/saint-petersburg-outdoor/2/ATTRIBUTION.txt)
records the data credits and reproduction instructions.
Its derived OpenStreetMap data is distributed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
The build was verified at `2026-12-02T15:23:49.346Z` and the package validity ends at
`2026-12-29T04:15:27Z`. The loader filenames identify the file format. The manifest
and containing directory identify the dataset version.

The December launcher stages its own copy of this versioned package.
The web build also serves the historical December URL ending in
`saint-petersburg-v2.manifest.json`. Its bytes match the versioned package
manifest so existing comparison snapshots keep working.
The underlying extract from BBBike is mutable. For byte-identical rebuilding,
use a retained extract matching the recorded SHA-256.
