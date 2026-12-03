## Context

The validated map candidate has manifest SHA-256 `222a6b48126efee5cd354c56763fb0523e967f53b75d8ac2c25c080240f6f089` and walking payload SHA-256 `90687ca80b09bad874399c680d1a913e681156c40e83ccd2dc10806351fa15f9`. The two observed SVO–LED round trips have a shared return leg. Prices were observed on 2 December for two adults, without checked baggage. The selected room without breakfast is 12,200 RUB for two nights and two adults.

## Decisions

- Use the profile `compare-spb-december-2026` and a distinct catalogue D. Fix its offer observation at 2 December 2026, 15:38:37.137 UTC. Use real time for identity, keys and save capabilities.
- Stage the exact test fixture included in the repository, or an explicitly supplied copy, only after checking its manifest and file digests. Preserve the existing historical profile and public package identity. Keep both map versions readable inside the local run.
- Reuse the ordinary planner, comparison endpoint, selection protection, EF snapshot and cold read. Check the December tuple in both backend and client when writing or reading an observed snapshot. Match the December quote identifier and cost independently in the browser verification.
- Use standard hotel check-in at 14:00, check-out at noon and the end of the arrival day as the planner's limit for the late reservation. The hotel policy holds confirmed rooms beyond midnight. The test marks meal and transfer prices as unknown.

## Verification

Verify the two displayed offers, the first-day walk difference, the selected token and persisted private snapshot. Restart the owned services and confirm the selected plan and its protected storage survived while generation is unavailable. Also exercise the October comparison regression.
