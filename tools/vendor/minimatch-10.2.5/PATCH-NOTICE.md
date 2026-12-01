# Travel local security backport, revision 2

This remains minimatch10.2.5 with a local patch, not an upstream fixed release.
GHSA-g3hv-75wg-m249 is mitigated by porting the two preprocessing limits from upstream commit77a0f5c4b80bdc641c3c930a1d9edf5ad2db57f8: stop **/.. splitting at braceExpandMax (default100000), and skip pairwise deduplication above1000 patterns. Matching semantics and makeRe/RegExp representation remain on10.2.5.

CommonJS additionally exports the existing minimatch function with all named exports attached; ESM and both declaration entrypoints add that existing function as the default export. This preserves the callable/default API consumed by older tooling without implementing a second matcher. No security fix is claimed for unrelated advisories.

Revision 2 ports the literal-escaping fix for GHSA-c859-jr93-m5j4 from upstream commit 784603e09641970d2ba2caf8c73a95d1015cc67d. It takes both escape.js and unescape.js builds from the verified minimatch 11.0.8 archive and backports the brace-expansion adjustment in the 10.2.5 entrypoints. The existing preprocessing limits and legacy exports carry forward.

Both index.d.ts files receive the default export. Package metadata records the two fixes. The original maps remain for provenance and describe the upstream source. The dependency gate verifies archive inventory, source and installed hashes, and the locked version and integrity.
