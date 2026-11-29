# Gap-closure asynchronous streaming

Source implementation commit: 07ac4addc28e3d537b6add4a9ebff39b6302cbdb.
Worktree: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`.
Gate: **PARTIAL** for combined workbench integration; the bounded terrain paging
subsystem and isolated Electron workflow are verified.

## Authority and public interfaces

`packages/world-map-core/src/v2/async-paged-terrain.ts` exports `AsyncPagedTerrain`:
`create`, `open`, `fromSnapshotAsync`, `describe`, `scope`, `readSample`, `applyPatch`,
`ensurePages`, `ensureSamples`, `releasePages`, `flush`, `snapshotAsync`, `recover`,
`expand`, `stats`, `close`. Supporting modules split seed, state validation, IO,
bounded flat expansion and portable adapter contracts. The package barrel exports
the class and `AsyncTerrainStore/Scope/Page/Manifest/PageWrite` types.

One terrain authority consists of loaded mutable owner pages plus immutable disk
descriptors for unloaded pages. Render buffers and snapshots are disposable copies.
There are no per-view writable heights. `TerrainHeightResult` and command errors
now include `PENDING`; an unloaded sample reports its owner page ID. Sampling
propagates it, and command/patch/brush planning rejects it instead of treating it
as NoData or valid zero. Numeric coordinates remain ENU meters, Float32 heights,
Float64 coordinate arithmetic and the existing SW–NE triangulation.

`packages/database/src/world-map-v2/draft-page-store.ts` exports Main-only
`DraftPageDiskStore(root,scope,options)`: asynchronous `readManifest`, `load`,
`commit`, `recover`. Scope contains project/map/document IDs and session epoch.
Pages are 327680-byte owner blocks: 256² ×(Float32LE height +validity byte).
SHA256 content-addressed blobs remain immutable; CAS validates storage generation
and expected page version. A staged, fsynced manifest is atomically renamed only
after page resources exist. Old/orphan blobs are retained and counted against
quota, never removed through cache eviction or recovery.

`PagingService` authenticates the active grant and generation. Public LOAD must
match the current manifest's page ID/hash/version; low-level trusted historical
descriptors remain readable by the disk adapter. Main constructs every root under
its isolated profile. Renderer messages have no path/root fields. Generation
revocation survives switching away and back to the same scope.

`PagedDocumentSession` exposes a frozen `TerrainReader` and async apply/history/
Save methods over its private document. Tokens bind epoch, identity and revision.
Exact sample undo works across unloaded pages; divergent edits invalidate redo.
External core mutations mark the session dirty and reject further commands/Save
as unmanaged mutations. The workbench does not expose raw writable documents.

## Bounded resources and lifecycle

| Resource                             |                                          Bound |
| ------------------------------------ | ---------------------------------------------: |
| Logical samples                      |                                      8,388,608 |
| Owner pages/backing samples          |                       128 /40 MiB packed bytes |
| Resident pages                       |            configurable1–8; default8 (2.5 MiB) |
| Async queued document operations     |                                             32 |
| Requested owner IDs per call         |       128, then unique resident-capacity check |
| Requested/edited samples             |                                         16,384 |
| Session undo /baseline sample budget |                                         65,536 |
| Manifest metadata                    |                                          1 MiB |
| Disk adapter default /maximum quota  |                              256 MiB per scope |
| Standalone Main quota                | 64 MiB per draft; eight persisted draft scopes |

The Main namespace therefore bounds retained draft file content to512 MiB across
restarts. Its trusted owner is one Main process; production multi-process ownership
is not supplied here. Filesystem allocation overhead/free physical disk are not
assumed infinite; IO failures preserve the previous head and are recoverable.

Explicit Save/import and atomic expansion may allocate bounded transient full
buffers up to40 MiB, plus adapter/IPC copies. Resident-page accounting does not
claim to be total process memory. The 1 MiB manifest ceiling accommodates the
existing bounded terrain-continuation metadata; it replaces the initial64 KiB
candidate and has hard-limit tests.

Dirty eviction first acknowledges an atomic temporary draft flush. Clean pages
can be released. Releasing or closing dirty pages without an explicit discard
fails. Late acknowledged commits retain their storage generation despite caller
cancellation; canceled/stale reads are dropped. Failed reads never fabricate a
sample. Expansion checks lifecycle after publication so a delayed reply cannot
resurrect a closed document.

## Draft storage is not Save

Paging manifests use an independent storage generation and record business draft
revision in metadata. They do not create SQLite MapRevisions or clear dirty state.
Only explicit Save invokes the existing RevisionStore through authenticated Main.
Failed Save leaves the draft and exact history usable. Saved resources remain in
their separate immutable revision store. No production schema or real database
was changed.

The development workbench can resume the last temporary draft by its saved scope
metadata. Closing/switching flushes temporary terrain pages without acknowledging
Save. Recovered drafts are conservatively dirty. Undo stacks are session-local;
immutable saved revision history survives restart. Interrupted initial seeding
is marked incomplete and fails closed; it cannot be presented as a complete map.

## Actual Electron and IO measurements

`node scripts/world-map-v2-gap-paging-runtime.mjs` exits0 with18 checks and no
renderer errors. Fixture:1536×1024 cells /1,575,425 samples /35 backing pages /
at most8 resident pages, larger than the original fully resident benchmark.
Actual mouse input from both views changes one document. The test verifies dirty
release/reload, exact undo/redo, positive exterior and negative samples, explicit
Save, later unsaved edits, process restart, preserved saved bytes, wrong-session
and arbitrary-path rejection, and matching displayed revision tags.

Artifacts: `.tmp/gap/paging-runtime/results.json` plus two PNGs. Timings in that
file are actual creation, page+projection and Save measurements; they are not the
same fixture as the nine-tile performance acceptance benchmark.

`draft-page-benchmark.test.ts` measured35 sequential hash-verified loads, including
sample validation and eviction:11,468,800 bytes in106.2285 ms, 102.96 MiB/s, with
2 resident pages (655360 bytes),35 backing pages and33 evictions. Creation450.46ms.
OS disk caches were not flushed; this is an application read-throughput result,
not physical storage bandwidth. Process RSS sampled73.83→94.54 MB includes Vitest.
See `.tmp/gap/paging-benchmark/results.json`.

## Tests and remaining integration limits

Final relevant regression: core594, desktop517, database100 tests; all exit0,
no skips or failures. Focused paging tests cover real128-page backing, exact
NoData/exterior encoding, four-tile halo mesh/contour/normal parity with one resident
page, negative addresses, concurrent/stale/aborted operations, malformed validity,
wrong scope/version/hash, memory/disk limits, interrupted commits and actual process
termination at four disk publication stages. Expansion preserves previous samples
and NoData and is tested beyond the old dense allocation guard. V1/native history
and immutable saved-resource regressions remain enabled.

Remaining engineering limits:

- The disk mode draws one explicitly selected tile at a time with a declared
  contour range and `coverage=SELECTED_TILE_ONLY`; CURRENT refers to that coverage.
  It is not an unlimited renderer/paging or LOD implementation.
- Existing semantic direct editing remains in the standard document session.
  A scene-bearing document is deliberately rejected at the terrain-only paging
  import boundary. Promotion of an existing semantic editing session into a live
  paged session, unified semantic overlays in that mode and paged structural
  expansion undo are not wired. Core expansion must occur before binding a new
  paged editing session; unmanaged structural changes are rejected.
- No page garbage collector deletes retained draft versions. Quota exhaustion is
  an explicit error. Incomplete initial seed cleanup/resume and a production draft
  recovery browser remain unfinished.
- Full geometry export retains its existing1,000,000-cell guard; larger paging
  fixtures do not silently bypass export budgets.
- Windows file fsync/atomic rename is tested for process crashes; power-loss
  durability and directory fsync are platform limitations, not asserted guarantees.

These limitations keep combined large-world editor acceptance PARTIAL. They are
engineering work remaining, distinct from Open Design or provider credentials.
