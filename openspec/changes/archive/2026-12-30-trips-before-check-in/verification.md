# Local verification on 2026-12-29

Started `feat/trips-before-check-in` at origin/dev `8592de54ee144156f66d7adb60cd925d6c3837f8`. Rebuilt the stopped fictional `compare-spb-options` profile, matched the Trips assemblies in tool and Host and checked the browser files and served Angular bundle. Testing only. No external provider, model or booking calls.

## Automated checks

| Check | Result |
| --- | --- |
| Trips unit | 524 passed |
| Trips integration, SavedOption and TripOption filter | 92 passed |
| Host preview OpenAPI and actual Host document | 2 passed |
| Shared API client | 494 passed |
| Angular web | 1,234 passed in 73 files |
| Angular production build, web and api-client lint, Biome CI, changed C# formatting and Git whitespace checks | Passed |

The first web test worker timed out before running tests during stack startup. Reran the full web suite without changing timeouts. Existing style budget, analyzer and Biome warnings remain.

## Chromium

Two visible tabs opened the same unchanged version of a saved weekend for two adults, 31 October to 1 November 2026. A 30-minute delay still left 60 minutes for an 84-minute walk. The conditional calculation had no selection or save control. Neither displayed choice issued a write.

| Choice | Leave hotel | General Staff Arch | Pevchesky Bridge | Return |
| --- | --- | --- | --- | --- |
| Free storage confirmed by traveler, handover 10:30–10:45 and pickup 13:50–14:00 | 10:45 | 11:05–11:25 | 11:34–11:49 | 12:09 |
| No handover | 10:30 | 10:50–11:10 | 11:19–11:34 | 11:54 |

Both kept RT5, H4, RUB 24,000 for flight and room against RUB 30,000, both pins, the Green Bridge exclusion, meetings 14:30–15:30 and 16:00–18:00 and the Sunday call. Check-in used 14:00–14:15, leaving 15 minutes before the first meeting and 30 before the second. Catalogue C uses 20 minutes each way. A separate data check for D gives 53 + 44 + 55 = 152 minutes. D is outside the saved weekend feature.

A separate fictional account at 390 × 844 verified heading focus and page width, changing baggage, cancel without writing, the existing single-bridge and shorter-meeting choices, an explicit storage copy, a no-handover update and the previous version. Reopening kept block IDs, notes, estimates, both hotel marks without walk-after, both pins and the exclusion. An older tab received HTTP 412 and the saved update was unchanged. A manual Sunday change to 11:00–11:45 survived a fresh copy. A 13:55–14:00 entry prevented pickup but allowed a separate walk with belongings. Leaving at 12:26 allowed return exactly at 13:50. Leaving at 12:27 prevented storage selection.
