# WorldMap V2 unified world final engineering report

Date: 2026-10-22, Asia/Taipei. Executor: Codex. Acceptance owner:ChatGPT.

**WMV2_FINAL_ENGINEERING_STATUS=PARTIAL.** The supported standalone workflow now
uses one scene-bearing paged document, viewport streaming, shared edits/history and
complete manual Save. This is not production release readiness. Performance, larger
temporary asset payloads and pre-publication promotion recovery limits remain explicit.

## Git baseline and delivery

- Branch: `codex/worldmap-v2-unified-world`.
- Worktree: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`.
- Exact verified implementation/source commit:
  `c2d0fa078915f451569652ee32f7b13f3a65bcf4`.
- Direct parent/report baseline: `dcaac9cdc3230d8b8c0442efc49a3edb130655a0`.
- Accepted gap implementation `07ac4addc28e3d537b6add4a9ebff39b6302cbdb` remains an
  ancestor. The previous `codex/worldmap-v2-gap-closure` branch stays at `dcaac9c`.
- A new continuation branch reused the already isolated, initially clean worktree;
  protected and original V2 worktrees were not repurposed or overwritten.
- Reports/atlas updates are a separate child documentation commit. Its exact final
  HEAD is returned in the delivery message and can be resolved with
  `git log -1 --format=%H -- WORLD_MAP_V2_UNIFIED_WORLD_FINAL_REPORT.md`.

No merge, rebase, push, release, real-project database access/migration, production
IPC registration or Open Design `workstation.html` modification occurred. No FACS,
Director Core, M14 product code or sealed V1 behavior was changed.

## Independent acceptance gates

| Flag                             | Status         | Evidence / precise limit                                                                                                                                                                         |
| -------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| WMV2_UNIFIED_SCENE_PAGING        | PASS           | One paged terrain authority plus scene/assets in the same logical session; actual larger scene-bearing workflow                                                                                  |
| WMV2_SCENE_BEARING_PROMOTION     | PARTIAL        | Exact IDs, assets, saved baseline, dirty state and mixed undo/redo verified; oversized recovery payloads reject safely, and no durable complete source checkpoint exists before seed publication |
| WMV2_VIEWPORT_TILE_STREAMING     | PASS           | Actual multi-region 2D/3D coverage; max 16 visible tiles, explicit overflow/loading, camera moves never mutate terrain                                                                           |
| WMV2_PAGED_TERRAIN_SCENE_EDITING | PASS           | Awaited numeric/brush/precision edits, direct polygons/objects, road grade and water proposals share revision/commands                                                                           |
| WMV2_PAGED_STRUCTURAL_UNDO       | PASS           | Exact expansion/shrink undo/redo, including scene/hierarchy/assets, after page eviction                                                                                                          |
| WMV2_PAGED_MANUAL_SAVE           | PASS           | Complete immutable Save, exact retry journal, restart and separate temporary draft                                                                                                               |
| WMV2_PAGED_HISTORY_RESTORE       | PASS           | Complete actual saved restore; object/layer/terrain selective APIs and regression tests                                                                                                          |
| WMV2_TEMP_DRAFT_RECOVERY         | PARTIAL        | Published drafts and lost acknowledgements recover; explicit safe incomplete-seed/orphan cleanup and live-source retry pass; partial seeds cannot reconstruct unpublished source samples         |
| WMV2_LARGE_WORLD_PERFORMANCE     | PARTIAL        | Original fixture117.9413 ms; larger paged fixture184.8954 ms p95;100 ms candidate not met                                                                                                        |
| WMV2_REAL_ELECTRON_WORKFLOW      | PASS           | 32 unified checks plus existing standalone/direct/paging/package/export/offline runtime regressions                                                                                              |
| WMV2_SECURITY_AND_INTEGRITY      | PASS           | Scoped standalone evidence: hashes/CAS, wrong/stale scopes, quota/fault/crash handling, immutable AssetVersions/history and parser regressions                                                   |
| WMV2_OPEN_DESIGN_ALIGNMENT       | PENDING        | Capability atlas updated; final design/gesture/fidelity acceptance absent                                                                                                                        |
| WMV2_LIVE_PROVIDER               | NOT_CONFIGURED | No credentials invented or unauthorized provider calls; offline contracts preserved                                                                                                              |
| WMV2_PRODUCTION_INTEGRATION      | PENDING        | Real host capabilities, routing, locking and Claude integration remain unauthorized                                                                                                              |
| WMV2_FINAL_ENGINEERING_STATUS    | PARTIAL        | Supported unified engineering slice verified; remaining durability/resource/performance limits documented                                                                                        |

PASS is bounded engineering evidence. It does not assert unlimited terrain/assets,
every possible gesture, final visual approval or production authorization.

## Architecture and editing behavior

`UnifiedWorldSession` owns one `AsyncPagedTerrain`, scene metadata, exact saved
baseline/head and a mixed terrain-patch/structural-snapshot history. Both views share
project/map/document/session/epoch and draft revision; only derived buffers are cached.
Promotion locks the existing session, transfers exact current/saved content and history,
checks incompatible states, creates the verified paged replacement, then disposes
the source. Pending Save requests block promotion instead of losing idempotency state.

Existing synchronous scene controllers now use a narrow `SceneSessionPort`.
`UnifiedPlanningPort` prepares detached bounded proposals, queues publication and
reports asynchronous failure. Only the committed callback updates the business draft
and invalidates projections. A proposal snapshot is not another editable renderer
truth. Both views retain existing direct roads/rivers/lakes/buildings/handles and
floor/room/furniture/cutaway operations. Pointer events capture world coordinates
before queued processing; rapid polygon points are preserved. Cancelled loading
gestures and session disposal reject stale work without partial commands.

Core `publishSnapshot` validates and atomically publishes complete page sets plus
scene recovery metadata. Shrink removes competing off-bounds descriptors from the new
head without deleting immutable resources. Numeric and spatial brush patches load
their required owners; SMOOTH reads the exact halo. Precision and construction reuse
existing validators. Road grading or water carving plus the semantic change is one
logical reversible action. Undo/redo survives eviction; complete and selective saved
history restoration creates an unsaved draft rather than rewriting old revisions.

Coordinate/sampling rules remain ENU meters, Float32 samples, Float64 coordinates,
floor-based unique256-cell owners and SW–NE triangulation. Positive exterior and
four-tile boundaries are exact. PENDING is never NoData or zero. Scene attachment
readers stream authoritative anchors and path edges; NoData dependencies are omitted
instead of fabricated at zero. Parent transforms are applied once.

2D display bounds and 3D frustum/elevation-envelope coverage request bounded pages.
The previous complete projection remains visible while new work loads. Dirty derivative
halos rebuild only affected tiles when possible; unchanged buffer identities reuse
raster/GPU data after retagging. Per-view applied tags determine convergence. Coverage
above 16 tiles is labelled DISPLAY BUDGET and cannot be reported CURRENT. Camera
navigation never expands terrain or creates a dirty revision.

## Persistence, recovery and security

Manual Save still uses the existing Main-authenticated RevisionStore. It persists
complete terrain, scene graph and exact assets, validates hashes and expected head,
and retains immutable history. Temporary flushes never acknowledge Save. A temporary
operation journal precedes Save; lost acknowledgements/restart reconcile the exact
operation with Main history and content. A newer unrelated saved head remains a
conflict. A durable Save with a failed temporary acknowledgement is identified as
durable with a recovery warning, not reported as rolled back.

AssetVersion identity now stays pinned across current/saved/session history and
all retained saved revisions in its project scope. Removal/reintroduction cannot
silently replace bytes or format. This narrow verified Save defect was fixed before
resource publication. No SQLite schema was changed. The corresponding native-package
regression was strengthened to reject inconsistent bytes at Save while retaining a
valid original revision/export; assertions were not weakened.

`MAINTAIN` is a real standalone Main operation with exact fields, scoped epoch and
generation/CAS. It validates roots/ownership/links and retained resources before
collecting only unreachable temporary blobs/staging. Current complete heads and
explicitly retained manifests are roots; saved RevisionStore resources have another
root and are never traversed. Incomplete-seed discard is explicit and restart-safe.
Wrong project/epoch/version/hash, quota, cancellation, out-of-order and process-crash
tests remain enabled. Renderer paths are never accepted.

Remaining recovery boundary: before a complete paged seed has published, a process
crash cannot reconstruct source samples that were never durably written. Live-source
failure/cancel/retry preserves the original session; saved revisions remain intact.
The incomplete temporary seed fails closed and can be safely discarded, rather than
silently reconstructed. Full resumable promotion from a durable source checkpoint
is not implemented and is why the promotion/recovery flags remain PARTIAL.

## Resource and implementation limits

- Terrain: 8,388,608 logical samples,128 owner pages,1–8 resident pages,32 queued
  operations; at most 40 MiB explicit packed snapshot plus bounded copies.
- Edits: 16,384 numeric/brush candidates,65,536 patch-history samples; required
  patch owners must fit residency. SMOOTH derived halo bound 49,158 samples.
- History: existing32 MiB source transfer guard remains; unified retained snapshot
  history has an explicit64 MiB ceiling with shared equal immutable buffers.
- Rendering: 16 display tiles;32/192 MiB cache; exact display window 259² samples;
  scene dependency copy at most 65,536 samples. No LOD/unlimited paging claim.
- Recovery: 512 KiB encoded scene/asset payload,1 MiB manifest. Larger embedded models
  or semantic metadata currently block promotion before mutation; external chunked
  temporary asset storage is not implemented. Exact small assets are verified.
- Disk: standalone64 MiB per temporary scope, eight persisted scopes; all retained
  page resources count. Explicit cleanup reclaims unreachable resources, not history.
- Undo stacks remain session-local; restart restores complete draft content and
  immutable saved history, not a fabricated gesture stack. Recovered dirty state is
  conservative when no exact saved baseline has been loaded.
- Existing full geometry exporter retains its1,000,000-cell guard and material/format
  limitations. The portability panel now accepts async complete snapshots and reuses
  the existing package/templates/GLB/glTF/OBJ pipeline.
- Main is a single writer. Production multi-process locks/capabilities, physical
  power-loss durability, full architectural CAD picking and final visuals are not
  claimed. Interior3D input retains authoritative terrain-plan/parent-local behavior.

## Verification and actual runtime

**1313 unique relevant tests passed; zero failures, zero skips;108 test files.**
Core599, consolidated desktop599, database112 and final distinct lifecycle files3.
Focused reruns are not added twice. Exact reproducible commands/counts/exits are in
`docs/world-map-v2/UNIFIED_WORLD_TESTING_HANDOFF.md`; logs are `.tmp/unified/`.

Referenced type build, desktop noEmit, Prettier check, isolated Electron build and
production renderer compilation all exited0. Lint exited0 with zero errors and 22
explicit-return-type style warnings; no rule was suppressed. Production renderer
build retains its existing large-chunk warning. Tests use NodeABI137 and a separate
ElectronABI130 binding. Protected dependencies were not ABI-switched.

Actual committed-source `node scripts/world-map-v2-unified-runtime.mjs` exited0
with 32 checks and no renderer exceptions. It preserves an unsaved scene-bearing map
through promotion; displays nine+ tiles; navigates regions; edits in actual2D/3D;
draws/cancels polygons; edits an existing road; checks atomic grading undo/redo;
expands to 1536×1024 cells; brushes a four-owner seam; evicts/reloads and structurally
undoes/redoes; explicitly Saves; restarts; verifies exact terrain/scene/AssetVersion
bytes; restores complete saved history; cleans temporary pages; recovers WebGL.

Existing actual commands also exited0: direct editing 36 checks; old terrain-only
paging 18 checks; standalone persistence 9 groups; phase5 packages/templates/export 9
groups; phase6 offline generation 6 groups. They remain regression fixtures, not
additional final production UI variants. See `runtime-batch.json` and committed-source
`final-runtime-perf.json` for actual exits. No current-source browser-only older
runtime commands are implied by these actual Electron results.

Five genuine unified screenshots and results are in `.tmp/unified/runtime/`:
`promoted-nine-tile-semantic-world.png`,
`paged-direct-building-and-both-terrain-views.png`,
`larger-world-multi-region-streaming.png`,
`larger-paged-semantic-draft-before-restart.png`,
`reopened-complete-saved-world.png`.
The larger performance capture is
`.tmp/unified/paged-performance/larger-paged-world-viewport-and-19-objects.png`.
These are candidate engineering views; no TopoExport/Open Design match is asserted.

Intermediate tests found and fixed expansion scene omission, queued pointer/button
races, stale viewport coverage after shrink/rebase, Save recovery-head handling and
immutable asset-history conflicts. Failing isolated fixtures were stopped before
further Save; no real or previously saved user history was damaged. Intermediate
failure artifacts are retained but are not passed evidence.

## Performance and remaining instrumentation

On the documented Ryzen 9/RTX 5070Ti Laptop machine, exact same-fixture p95 was
118.6882 ms before changes and 117.9413 ms on committed source:0.6293% improvement,
within ordinary small-run variance. The previous accepted131.5596 ms is historical,
not substituted for the new baseline. Save 287.95 ms, verified load 66.80 ms, CPU render
submission p95 19.40 ms and sampled used JS heap 81.4 MB were measured in the final run.

Larger scene-bearing world:1,575,425 samples,35 backing/8 resident pages,19 objects,
nine 2D tiles and 12 actual union display tiles. Final p95 184.8954 ms versus 188.2343 ms
before the bounded window copy; Save 1118.40 ms, load 136.50 ms, sampled heap 109 MB.
All 12 alternating real-pointer samples remain. The slower four-owner interaction
workflow measured 806.20 ms separately and is not hidden from acceptance.

Paged stage p95: exact page/halo snapshot108.80 ms, worker round trip39.20 ms/build 38.80 ms,
brush pages/planning 0.80 ms, mutation 0.70 ms,2D draw 17.30 ms. Reusing11 unchanged display
tiles and bounded window copying preserves exact samples, but verified paging and
derivative work remain costs. Three unified remount measurements and actual GPU
resource counts are retained. CPU submission is not GPU presentation; peak/native
memory, independent queue/IO/hash/undo subdivisions and GPU completion are not fully
instrumented. The 100 ms candidate is not met. No integrity check/resolution was reduced.

Full raw before/after data, methodology and limitations are in
`docs/world-map-v2/UNIFIED_WORLD_PERFORMANCE_REPORT.md` and
`.tmp/unified/performance-summary.json`.

## Handoff and protected state

Architecture/persistence/paging:
`docs/world-map-v2/UNIFIED_WORLD_ARCHITECTURE_AND_PERSISTENCE.md`.
Actual API and Open Design capability mapping:
`docs/world-map-v2/UNIFIED_WORLD_INTERFACE_ATLAS.md`.
Testing and startup:
`docs/world-map-v2/UNIFIED_WORLD_TESTING_HANDOFF.md`.
Existing Claude atlas and Open Design gaps were supplemented accurately. No final
design controls were invented as production-connected services.

Verified unchanged:

- main `7c661e5955fe4b13396ba2565bc9ba6f601c453b`.
- M14 `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`.
- `CR08-FINAL-SEALED` annotated object `75c21278f16657e92009c11a28c4d630ef5632b3`,
  peeled to sealed main above.
- Original full V2 `a30cee88b6445b9130d3445512d5893860a5d21b`.
- Phase1 HEAD sealed main, existing untracked report SHA256
  `AE442D1FF6D724D4CB5AE5890F82E72FB30BD3C9295EC1B58DF9105A7379A375` preserved.
- Phase2A `75d524e9247be2940df27f2af00aad148fa278d8`; Phase2B
  `bb5ff04252dadd536bd56d2d9adb36074785ea1e`, both clean.
- Prior gap branch `dcaac9cdc3230d8b8c0442efc49a3edb130655a0` preserved.

Main/M14/original full worktrees remain clean. No unrelated worktree was reset,
discarded or changed. All generated logs, captures, builds, fixtures and temporary
databases remain inside this isolated worktree `.tmp/`; no Desktop-root outputs.

Standalone startup:

```powershell
Set-Location 'D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure'
node scripts/world-map-v2-workbench.mjs
```

Stop here for ChatGPT engineering acceptance. Open Design visuals, live provider,
Claude production integration, main/M14 merges, push, release and deploy remain
separate pending/unauthorized work.

## Complete changed-file inventory

The implementation commit contains 77 files, including its initial plan. Seven
report/atlas files are delivered in the documentation commit. Full inventory follows.

- `apps/desktop/src/main/world-map-v2/paging-maintenance.test.ts`
- `apps/desktop/src/main/world-map-v2/paging-service.ts`
- `apps/desktop/src/renderer/world-map-v2/async-paged-projection.ts`
- `apps/desktop/src/renderer/world-map-v2/async-scene-reader.test.ts`
- `apps/desktop/src/renderer/world-map-v2/async-scene-reader.ts`
- `apps/desktop/src/renderer/world-map-v2/dev/index.html`
- `apps/desktop/src/renderer/world-map-v2/dev/main.ts`
- `apps/desktop/src/renderer/world-map-v2/dev/unified-entry.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-overlay.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-panel.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-preview-state.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-scene-controller.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-selection-controller.ts`
- `apps/desktop/src/renderer/world-map-v2/document-session.ts`
- `apps/desktop/src/renderer/world-map-v2/operation-metrics.ts`
- `apps/desktop/src/renderer/world-map-v2/paged-brush-plan.test.ts`
- `apps/desktop/src/renderer/world-map-v2/paged-brush-plan.ts`
- `apps/desktop/src/renderer/world-map-v2/paging-adapter.test.ts`
- `apps/desktop/src/renderer/world-map-v2/paging-adapter.ts`
- `apps/desktop/src/renderer/world-map-v2/portability-panel.ts`
- `apps/desktop/src/renderer/world-map-v2/save-controller.ts`
- `apps/desktop/src/renderer/world-map-v2/scene-editor.ts`
- `apps/desktop/src/renderer/world-map-v2/scene-projection.ts`
- `apps/desktop/src/renderer/world-map-v2/scene-session-port.ts`
- `apps/desktop/src/renderer/world-map-v2/session-transfer.test.ts`
- `apps/desktop/src/renderer/world-map-v2/session-transfer.ts`
- `apps/desktop/src/renderer/world-map-v2/terrain-map-2d.ts`
- `apps/desktop/src/renderer/world-map-v2/terrain-map-3d.ts`
- `apps/desktop/src/renderer/world-map-v2/tile-raster-cache.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-cache-reuse.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-content.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-coverage-budget.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-dirty.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-dirty.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-dispose.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-expansion.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-map-bounds.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-metadata.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-navigation.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-operations.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-planning-port.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-planning-port.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-pointers.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-pointers.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-promotion.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-viewport-coverage.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-viewport-lifecycle.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-viewport.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-viewport.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-workbench-api.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-workbench-controls.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-workbench-coverage.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-workbench.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-world-session.test.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-world-session.ts`
- `docs/world-map-v2/UNIFIED_WORLD_ARCHITECTURE_AND_PERSISTENCE.md`
- `docs/world-map-v2/UNIFIED_WORLD_IMPLEMENTATION_PLAN.md`
- `docs/world-map-v2/UNIFIED_WORLD_INTERFACE_ATLAS.md`
- `docs/world-map-v2/UNIFIED_WORLD_PERFORMANCE_REPORT.md`
- `docs/world-map-v2/UNIFIED_WORLD_TESTING_HANDOFF.md`
- `docs/world-map-v2/WORLDMAP_V2_INTERFACE_ATLAS_FOR_CLAUDE.md`
- `docs/world-map-v2/WORLDMAP_V2_OPEN_DESIGN_UI_GAPS.md`
- `packages/database/src/world-map-v2/asset-version-history.native.test.ts`
- `packages/database/src/world-map-v2/draft-page-files.ts`
- `packages/database/src/world-map-v2/draft-page-maintenance.test.ts`
- `packages/database/src/world-map-v2/draft-page-store.ts`
- `packages/database/src/world-map-v2/draft-page-types.ts`
- `packages/database/src/world-map-v2/native-package.native.test.ts`
- `packages/database/src/world-map-v2/revision-store.ts`
- `packages/world-map-core/src/v2/async-paged-expansion.ts`
- `packages/world-map-core/src/v2/async-paged-publication.test.ts`
- `packages/world-map-core/src/v2/async-paged-publication.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-io.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-seed.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-state.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-test-support.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-types.ts`
- `packages/world-map-core/src/v2/async-paged-terrain.ts`
- `packages/world-map-core/src/v2/async-paged-window.test.ts`
- `packages/world-map-core/src/v2/async-paged-window.ts`
- `packages/world-map-core/src/v2/paged-elevation-range.ts`
- `scripts/world-map-v2-unified-performance.mjs`
- `scripts/world-map-v2-unified-runtime.mjs`
- `WORLD_MAP_V2_UNIFIED_WORLD_FINAL_REPORT.md`

**PARTIAL — REMAINING ENGINEERING LIMITATIONS DOCUMENTED**
