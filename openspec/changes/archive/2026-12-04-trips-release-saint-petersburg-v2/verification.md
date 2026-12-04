# Petersburg v2 Testing verification

## Package and source

The seven installed files equal the former December fixture byte for byte. The earlier Moscow and Petersburg v1 offers remain available under their original version directories. The Petersburg offer keeps its source, attribution, model assumptions and validity in the package.

- BBBike publication `2026-11-29T04:15:27Z` and SHA-256 `ee3c4c703e635700eb057b77bb757ed108d5d8c835050d3f0cc54b52ebd294fb`.
- Manifest SHA-256 `222a6b48126efee5cd354c56763fb0523e967f53b75d8ac2c25c080240f6f089` and payload SHA-256 `90687ca80b09bad874399c680d1a913e681156c40e83ccd2dc10806351fa15f9`.
- Both local `reproduce-current` builds matched every installed file. They each produced 20 places and 62 directed paths. The slower build took 18.072 seconds, and peak working set was below 80 MiB. The strict reader validated the package through the pinned release validity of `2026-12-29T04:15:27Z`.
- The December 4 source check identified the v2 baseline as valid and the upstream publication as unchanged. Geometry, modeled minutes and anchors match the previous Petersburg offer. Human suitability and field calibration remain pending.

## Source checks

- API client passed 490 tests. Angular passed all 44 itinerary page tests, including the link to the complete v2 offer.
- Maintenance passed 19 tests. The Trips HTTP option and Petersburg quality filter passed 27 tests. The local stack suite passed its launcher, TypeScript and 18 Chromium response tests.
- All three Host package lifecycle tests passed on disposable PostgreSQL. The added test read the installed v1 package, switched the Testing Host to installed v2, and generated a candidate with the exact v2 data offer. After the next restart with Petersburg withdrawn, availability and new generation returned 503. The saved v1 plan, protected row and key hashes matched throughout.
- All 291 architecture tests passed.
- The December Chromium run `d4a97b0a1598876d11c98d3d85916993` on D passed discovery, startup, browser verification and owned cleanup. It exercised the relocated map v2, one comparison, a complete service restart, and reopening and editing the saved budget. Receipt SHA-256 `cb59453fe6c65d213572f148d26024946d30a80ab6b5f2e3ca82793dbf4c0361`.
