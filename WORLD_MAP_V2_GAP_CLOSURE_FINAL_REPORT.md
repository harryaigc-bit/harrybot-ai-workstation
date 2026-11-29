# WorldMap V2 final engineering gap-closure report

Date: 2026-10-22, Asia/Taipei. Executor: Codex. Acceptance owner: ChatGPT.

**Final engineering status: PARTIAL — REMAINING ENGINEERING LIMITATIONS DOCUMENTED.**
This is an isolated engineering delivery. It is not production release readiness.

## Git and scope

- Branch: `codex/worldmap-v2-gap-closure`.
- Worktree: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`.
- Exact implementation/source commit: `07ac4addc28e3d537b6add4a9ebff39b6302cbdb`.
- Verified parent: `a30cee88b6445b9130d3445512d5893860a5d21b` on the original
  `codex/worldmap-v2-full` worktree. The implementation commit directly descends
  from that parent. The original worktree remains clean at its original HEAD.
- Reports and atlas updates are committed separately after the implementation.
  The final documentation HEAD is supplied in the delivery message; the exact
  source commit above identifies the code tested and benchmarked. Resolve the
  report commit with `git log -1 --format=%H -- WORLD_MAP_V2_GAP_CLOSURE_FINAL_REPORT.md`.

Completed subsystems were reused: terrain ownership/sampling, scene command and
construction planners, immutable RevisionStore, native packages/templates,
GLB/glTF/OBJ exporters, offline ScenePlan and V1 resource ownership. No production
UI, Open Design `workstation.html`, Director Core, FACS or M14 product module was
changed. No merge, rebase, push, release or real-project database migration occurred.

## Gates

| Required flag                            | Status                    | Evidence / limit                                                                                                                                                           |
| ---------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WMV2_GAP_CLOSURE_TERRAIN_PERFORMANCE     | PARTIAL                   | 759.6881→131.5596 ms p95, 82.6824% improvement; candidate100ms not met                                                                                                     |
| WMV2_GAP_CLOSURE_ASYNC_DISK_PAGING       | PARTIAL                   | Async disk authority, bounded residency, recovery and actual18-check Electron flow pass; scene-bearing session promotion/overlays and paged structural undo remain unwired |
| WMV2_GAP_CLOSURE_2D_DIRECT_DRAWING       | PASS                      | Real mouse paths/polygons, preview handles, selection, vertex and object dragging                                                                                          |
| WMV2_GAP_CLOSURE_3D_DIRECT_DRAWING       | PASS                      | Authoritative ray coordinates; real3D river/building/export-region input and paged numeric ray input                                                                       |
| WMV2_GAP_CLOSURE_ROADS_WATER             | PASS                      | Direct paths/lakes, width/control points, construction switching, atomic grading/carving undo                                                                              |
| WMV2_GAP_CLOSURE_BUILDING_FOOTPRINTS     | PASS                      | Custom polygons, pre-confirmation edits, later handles, invalid-geometry rejection, editable mass/interiors                                                                |
| WMV2_GAP_CLOSURE_FLOOR_ROOM_FURNITURE    | PASS                      | Parent-local rooms, selected floors, furniture drag/transforms, cutaway; stable floors/deletion approval preserved                                                         |
| WMV2_GAP_CLOSURE_DIRECT_EXPORT_SELECTION | PASS                      | Rectangle/polygon/vertex editing; actual clipping and complete building trees; parser regressions                                                                          |
| WMV2_GAP_CLOSURE_SAVED_HISTORY           | PASS                      | Existing immutable revision tests, exact undo/reload, restart and saved SHA256 unchanged after paging/unsaved edits                                                        |
| WMV2_GAP_CLOSURE_DATA_INTEGRITY          | PASS                      | Verified bounded contracts, hashes/CAS, scope and stale-generation rejection, fault injection; scoped engineering evidence                                                 |
| WMV2_GAP_CLOSURE_REGRESSION              | PASS                      | 1211 relevant tests, zero failures/skips; actual runtime commands exit0                                                                                                    |
| WMV2_LIVE_PROVIDER                       | NOT_CONFIGURED            | No credentials invented or provider calls made; offline ScenePlan preserved                                                                                                |
| WMV2_OPEN_DESIGN_ALIGNMENT               | PENDING_EXTERNAL_APPROVAL | Final visual/gesture specification and comparison absent                                                                                                                   |
| WMV2_PRODUCTION_INTEGRATION              | PENDING_EXTERNAL_APPROVAL | Claude integration and production Main grants/routes not authorized or implemented                                                                                         |
| WMV2_FINAL_ENGINEERING_STATUS            | PARTIAL                   | Performance target and combined live paged semantic editor remain engineering limits                                                                                       |

PASS applies to the documented isolated engineering scope, not to production
authorization, final design or unlimited world size.

## Interfaces and implementation

`AsyncPagedTerrain` implements the existing editable terrain contract over a
bounded resident set and immutable disk page descriptors. Its public async API
loads/releases/flushes/reopens/snapshots pages and performs explicit bounded flat
expansion. Reads distinguish VALID, OUTSIDE, NO_DATA, INVALID_COORDINATE and
PENDING(owner ID). Numeric/patch planning never invents unloaded values.

`DraftPageDiskStore` is an asynchronous Main-only SHA256/CAS store with staged,
fsynced page publication and atomic head replacement. Dirty flushes are temporary
draft recovery; they do not create or acknowledge a saved MapRevision. Retained
versions and crash orphans count against quota and are not cache garbage.

The standalone `PagingService` validates the sender's grant, scope/epoch/generation,
current page identity/version/hash and exact allowed fields. Roots come only from
Main. Persistent draft quotas survive process restart. Renderer paths are rejected.
The preload's `paging` method and `wmv2:paging` are real standalone-only interfaces;
no production IPC registration is claimed.

`PagedDocumentSession` owns its document privately and exposes a frozen reader,
validated async commands, exact sample undo/redo and explicit Save. Unmanaged core
mutations mark the session dirty and reject commands/Save. `snapshotPagedTile`
streams the nine-owner derivative halo within even one-page residency; `pagedRayHit`
uses current authoritative samples. Display coverage is explicitly selected-tile
only and both-view tags include identity, epoch and draft revision.

`DirectSceneController` and `DirectSelectionController` reuse the existing session,
scene validation, atomic construction and exporter. Preview and commit are separate.
Both views share the same controller; controls accept world coordinates and invert
parent transforms once. A gesture commits once; cancel/stale/locked/read-only and
invalid operations do not partially mutate business data. Export fixes were limited
to demonstrated custom-polygon/lake clipping and rotated-footprint selection defects.

Performance changes use exact incremental saved-content difference tracking,
detached scene metadata readers, clean backing eviction, dirty-tile extrema and
pixel caches, and reused Float64 raster scratch data. No sample decimation,
independent editable render state, lossy history or lower-accuracy Save was introduced.

Full public APIs and actual controls are in
`docs/world-map-v2/GAP_CLOSURE_UI_CONTROL_ATLAS.md`; the original Claude atlas links
to that supplement. The initial assessment/plan was written before code changes.

## Performance and bounded larger-world evidence

Original baseline was reproduced before optimization with the unchanged
`node scripts/world-map-v2-final-performance.mjs`: actual Electron,768×768 cells,
769² samples, nine full display tiles, nineteen semantic objects and two560² canvases.
The final equivalent diagnostic script uses the same12 alternating mouse strokes
and pointer-to-both-revision convergence definition. All slow samples remain.

On Ryzen9 8945HX /32 logical CPUs /33.52GB RAM /RTX5070Ti Laptop /Windows26200 /
Electron33.4.11, final committed-source measurements were:

| Metric                      |    Baseline |       Final |
| --------------------------- | ----------: | ----------: |
| Both-view brush p95         | 759.6881 ms | 131.5596 ms |
| Improvement                 |           — |    82.6824% |
| CPU renderer submission p95 |    20.10 ms |    23.60 ms |
| Explicit Save               |   293.48 ms |   349.17 ms |
| Verified load               |    62.40 ms |    60.20 ms |
| Sampled used JS heap        |    116.0 MB |     72.2 MB |

Save and CPU rendering submission did not improve in this final run; no contrary
claim is made. GPU completion/presentation is NOT_MEASURED. Worker mesh/contour
building, exact halo reads and first changed-tile raster/composition remain costs.
Not every requested internal stage is independently instrumented; those gaps and
all intermediate measurements are retained in the performance report.

Larger runtime:1536×1024 cells,1,575,425 samples,35 backing pages, at most8 resident
pages. Disk tests also exercise128 pages with two resident pages. Separate sequential
IO measurement:11,468,800 verified bytes /106.2285ms =102.96MiB/s, two resident pages,
35 loads,33 evictions. OS caches were not flushed. This is not raw disk bandwidth.
Hard limits remain128 owner pages,8,388,608 logical samples,8 resident pages,
32 queued operations,16,384 samples per command and65,536 history/baseline samples.
Explicit materialization/expansion has a bounded40MiB buffer plus adapter/IPC copies.
Main permits eight persisted draft scopes ×64MiB; disk-adapter maximum is256MiB
per scope. No unlimited-memory/storage claim is made.

Three repeated benchmark remounts and final disposal are recorded with actual GPU
resource counts. They show bounded resources in those runs, not a long-run leak
proof. Detailed traces, timings and limitations are in the performance and streaming
reports and their raw JSON artifacts.

## Reproducible verification and exit codes

All paths below are relative to the isolated worktree. Final relevant suites:

| Working directory       | Exact command                                                                                                                                            |   Passed | Failed | Skipped |  Exit |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------: | -----: | ------: | ----: |
| packages/world-map-core | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2`                                                                                           |      594 |      0 |       0 |     0 |
| apps/desktop            | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/renderer/world-map-v2 src/main/world-map-v2 src/renderer/world-map-3d`                 |      517 |      0 |       0 |     0 |
| packages/database       | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/world-map-v2 src/migrations/pre-m14-terrain-version-snapshot-migration.native.test.ts` |      100 |      0 |       0 |     0 |
| Total,89 test files     | Relevant suites only; focused reruns are not counted twice                                                                                               | **1211** |  **0** |   **0** | **0** |

Suite logs: `.tmp/gap/{core,desktop,database}-regression-final.log`.
Focused review-fix logs: `review-fixes.log`, `paging-core-review.log`, `quota-final.log`.
No assertions were suppressed or failing tests changed to skips. The added manifest
budget tests use the explicitly documented1MiB ceiling. Native SQLite was verified
as NodeABI137; ElectronABI130 lives separately under `.tmp/full/electron-native`.
The original worktree's dependencies/bindings were not mutated or ABI-switched.

Build/type/lint/format gates, all exit0:

```powershell
# Root: package references, every output redirected to .tmp/
node scripts/world-map-v2-check-build.mjs
node node_modules/typescript/bin/tsc --noEmit -p .tmp/full/typebuild/apps-desktop.json
node node_modules/eslint/bin/eslint.js packages/world-map-core/src/v2 apps/desktop/src/renderer/world-map-v2 apps/desktop/src/main/world-map-v2 apps/desktop/src/preload/world-map-v2-standalone.ts packages/database/src/world-map-v2 packages/shared-types/src/world-map-v2.ts
node scripts/world-map-v2-workbench.mjs --build-only
# apps/desktop:
node node_modules/vite/bin/vite.js build --config vite.config.renderer.ts --outDir ../../.tmp/full/production-renderer
```

Prettier3.9.6 `--write` and final `--check` were run over the changed TS/MJS/HTML/MD
inventory; `git diff --check` is clean. Production renderer build's existing chunk
size warning is retained; no source entry or production wiring was changed.

Actual runtime commands from the root, all exit0:

| Command                                            | Actual result                                                                                                         |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `node scripts/world-map-v2-gap-direct-runtime.mjs` | 36 checks,6 screenshots; real pointer editing, undo, Save/process restart/reload                                      |
| `node scripts/world-map-v2-gap-paging-runtime.mjs` | 18 checks,2 screenshots;2D/3D authority, resident bounds, saved SHA256 preserved after unsaved edits/eviction/restart |
| `node scripts/world-map-v2-electron-runtime.mjs`   | 9 existing standalone Save/history/exit workflow groups                                                               |
| `node scripts/world-map-v2-phase5-runtime.mjs`     | 9 package/template/export/independent parser groups                                                                   |
| `node scripts/world-map-v2-phase6-runtime.mjs`     | 6 offline generation/hierarchy/persistence groups                                                                     |
| `node scripts/world-map-v2-gap-performance.mjs`    | Final exact-source9-tile fixture,12 strokes, no runtime exceptions                                                    |
| `node scripts/world-map-v2-runtime.mjs`            | Browser renderer9 groups including context loss/recovery and remount                                                  |
| `node scripts/world-map-v2-phase3-runtime.mjs`     | Existing terrain source/expansion and larger renderer workflow                                                        |

The two browser commands used the existing built preview, started from apps/desktop:
`node node_modules/vite/bin/vite.js preview --config vite.config.world-map-v2.ts --host 127.0.0.1 --port 5183 --strictPort`.
Browser checks supplement the actual Electron checks; they do not replace them.
The renderer preview server was stopped after verification.

## Review, integrity and diagnosed intermediate issues

Read-only peer review found three important issues: delayed expansion could revive
a closed core document, direct core structural mutation could leave a session
marked clean, and rotated box selection used an axis-aligned footprint. All were
fixed with regression assertions; focused rereview reported no remaining critical
or important findings. Main's persisted namespace quota was also reviewed.

Implementation testing caught noncanonical exterior page initialization, which was
fixed and checked by exact snapshot/mesh parity. Intermediate setup/path/format
errors were fixed before final gates. The paging runtime initially missed a canvas
after layout growth and could poll the old CURRENT revision; it now scrolls into
view and requires a new converged revision. Pending session work is reflected in
the workbench updating state. Test process cleanup was corrected to terminate its
own Electron child tree. Earlier failure artifacts remain in `.tmp/`; they are not
passed evidence. Final command results supersede those diagnosed attempts.

Tested security/integrity includes wrong projects/epochs/versions, revoked and
out-of-order replies, corrupt hashes/validity, duplicate owners, negative and positive
boundaries, exact four-tile halo normals/contours, resource/disk quotas, untrusted
paths, symlink/hardlink rejection, atomic partial-failure handling, concurrent Save,
saved revision resources, native packages and process crashes at staged publication
boundaries. These tests use isolated fixtures only. No real user database was opened.

## Remaining engineering and external requirements

1. The100ms candidate optimization target remains unmet. GPU presentation and some
   internal timing subdivisions remain unmeasured; no universal hardware acceptance.
2. Live promotion of a scene-bearing standard session into async disk paging is
   not implemented. The paging mode is terrain-only, selected-tile display coverage;
   semantic overlays/direct scene editing in that mode and paged structural undo
   remain engineering work. Scene-bearing terrain imports fail explicitly rather
   than drop scene/asset state. Unmanaged structural edits cannot be silently saved.
3. Retained page garbage collection, incomplete seed resume/cleanup and a production
   recovery browser are not implemented. Quota exhaustion is explicit. Production
   multi-process paging ownership needs its own locking/integration contract.
4. Existing full geometry export retains its1,000,000-cell budget. Paged Save supports
   the documented larger bounded terrain; exporters do not silently bypass budgets.
5. Final Open Design controls, gestures, camera settings, colors/layout and visual
   fidelity require approved specifications/comparison. Interior3D editing uses
   authoritative terrain-plan coordinates, not a complete architectural CAD system.
6. Production project capability issuance, workstation routing, Claude integration
   and any main/M14 merge are separate unauthorized work. Live AI remains
   NOT_CONFIGURED; deterministic offline ScenePlan remains available.

## Protected state and delivery locations

Verified unchanged protected refs:

- `main`: `7c661e5955fe4b13396ba2565bc9ba6f601c453b`.
- `integration/m14`: `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`.
- `CR08-FINAL-SEALED`: annotated object `75c21278f16657e92009c11a28c4d630ef5632b3`,
  peeled to the sealed main above.
- Original V2 full: `a30cee88b6445b9130d3445512d5893860a5d21b`.
- Phase1 HEAD remains sealed main; its existing untracked report remains untracked,
  SHA256 `AE442D1FF6D724D4CB5AE5890F82E72FB30BD3C9295EC1B58DF9105A7379A375`.
- Phase2A: `75d524e9247be2940df27f2af00aad148fa278d8`; Phase2B:
  `bb5ff04252dadd536bd56d2d9adb36074785ea1e`. Their worktrees remain clean.

The original full, main and M14 worktrees remain clean. No unrelated worktree was
reset, discarded or modified. All generated logs/builds/captures and temporary
draft/databases reside beneath this isolated worktree's `.tmp/`.

Standalone startup:

```powershell
Set-Location 'D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure'
node scripts/world-map-v2-workbench.mjs
```

Reports: `docs/world-map-v2/GAP_CLOSURE_{IMPLEMENTATION_PLAN,PERFORMANCE_REPORT,
STREAMING_REPORT,DIRECT_EDITING_REPORT,UI_CONTROL_ATLAS}.md`, plus the supplemented
Claude atlas. Captures/results: `.tmp/gap/direct-runtime`, `.tmp/gap/paging-runtime`,
`.tmp/gap/performance`; baseline/profile in `.tmp/gap/baseline-evidence` and
`.tmp/gap/profile`. Existing runtime artifacts: `.tmp/evidence/{electron,phase3,
phase5,phase6}` and `.tmp/phase2b/runtime`. Raw final runtime command exits are in
`.tmp/gap/runtime-batch/results.json`.

## Complete modified-file inventory

80 source/test/script files in the implementation commit, plus 7 report/atlas files:

- `WORLD_MAP_V2_GAP_CLOSURE_FINAL_REPORT.md`
- `apps/desktop/src/main/world-map-v2/paging-quota.ts`
- `apps/desktop/src/main/world-map-v2/paging-service.test.ts`
- `apps/desktop/src/main/world-map-v2/paging-service.ts`
- `apps/desktop/src/main/world-map-v2/standalone.ts`
- `apps/desktop/src/preload/world-map-v2-standalone.ts`
- `apps/desktop/src/renderer/world-map-v2/async-paged-projection.ts`
- `apps/desktop/src/renderer/world-map-v2/contour-range-cache.test.ts`
- `apps/desktop/src/renderer/world-map-v2/contour-range-cache.ts`
- `apps/desktop/src/renderer/world-map-v2/dev/elements.ts`
- `apps/desktop/src/renderer/world-map-v2/dev/index.html`
- `apps/desktop/src/renderer/world-map-v2/dev/main.ts`
- `apps/desktop/src/renderer/world-map-v2/dev/map-pointers.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-geometry.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-overlay.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-panel.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-preview-editing.test.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-preview-state.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-scene-controller.test.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-scene-controller.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-scene-draft.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-scene-proposal.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-scene-types.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-selection-controller.test.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-selection-controller.ts`
- `apps/desktop/src/renderer/world-map-v2/direct-selection-preview.ts`
- `apps/desktop/src/renderer/world-map-v2/document-dirty.test.ts`
- `apps/desktop/src/renderer/world-map-v2/document-dirty.ts`
- `apps/desktop/src/renderer/world-map-v2/document-session.ts`
- `apps/desktop/src/renderer/world-map-v2/export-object-footprint.ts`
- `apps/desktop/src/renderer/world-map-v2/operation-metrics.ts`
- `apps/desktop/src/renderer/world-map-v2/paged-ray.ts`
- `apps/desktop/src/renderer/world-map-v2/paged-session.test.ts`
- `apps/desktop/src/renderer/world-map-v2/paged-session.ts`
- `apps/desktop/src/renderer/world-map-v2/paged-workbench-types.ts`
- `apps/desktop/src/renderer/world-map-v2/paged-workbench.ts`
- `apps/desktop/src/renderer/world-map-v2/paging-adapter.test.ts`
- `apps/desktop/src/renderer/world-map-v2/paging-adapter.ts`
- `apps/desktop/src/renderer/world-map-v2/paging-controls.ts`
- `apps/desktop/src/renderer/world-map-v2/projection-coordinator.ts`
- `apps/desktop/src/renderer/world-map-v2/projection-performance.test.ts`
- `apps/desktop/src/renderer/world-map-v2/scene-arrangement.ts`
- `apps/desktop/src/renderer/world-map-v2/scene-editor.ts`
- `apps/desktop/src/renderer/world-map-v2/scene-export.ts`
- `apps/desktop/src/renderer/world-map-v2/scene-panel.ts`
- `apps/desktop/src/renderer/world-map-v2/scene-projection.ts`
- `apps/desktop/src/renderer/world-map-v2/session-validation.ts`
- `apps/desktop/src/renderer/world-map-v2/terrain-brush.ts`
- `apps/desktop/src/renderer/world-map-v2/terrain-map-2d.ts`
- `apps/desktop/src/renderer/world-map-v2/terrain-map-3d.ts`
- `apps/desktop/src/renderer/world-map-v2/tile-projection.ts`
- `apps/desktop/src/renderer/world-map-v2/tile-raster-cache.test.ts`
- `apps/desktop/src/renderer/world-map-v2/tile-raster-cache.ts`
- `docs/world-map-v2/GAP_CLOSURE_DIRECT_EDITING_REPORT.md`
- `docs/world-map-v2/GAP_CLOSURE_IMPLEMENTATION_PLAN.md`
- `docs/world-map-v2/GAP_CLOSURE_PERFORMANCE_REPORT.md`
- `docs/world-map-v2/GAP_CLOSURE_STREAMING_REPORT.md`
- `docs/world-map-v2/GAP_CLOSURE_UI_CONTROL_ATLAS.md`
- `docs/world-map-v2/WORLDMAP_V2_INTERFACE_ATLAS_FOR_CLAUDE.md`
- `packages/database/src/world-map-v2/draft-page-benchmark.test.ts`
- `packages/database/src/world-map-v2/draft-page-crash.test.ts`
- `packages/database/src/world-map-v2/draft-page-files.ts`
- `packages/database/src/world-map-v2/draft-page-integration.test.ts`
- `packages/database/src/world-map-v2/draft-page-security.test.ts`
- `packages/database/src/world-map-v2/draft-page-store.test.ts`
- `packages/database/src/world-map-v2/draft-page-store.ts`
- `packages/database/src/world-map-v2/draft-page-test-support.ts`
- `packages/database/src/world-map-v2/draft-page-types.ts`
- `packages/shared-types/src/world-map-v2.ts`
- `packages/world-map-core/src/index.ts`
- `packages/world-map-core/src/v2/async-paged-expansion.ts`
- `packages/world-map-core/src/v2/async-paged-integrity.test.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-io.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-seed.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-state.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-test-support.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-types.ts`
- `packages/world-map-core/src/v2/async-paged-terrain.test.ts`
- `packages/world-map-core/src/v2/async-paged-terrain.ts`
- `packages/world-map-core/src/v2/sparse-pages.ts`
- `packages/world-map-core/src/v2/sparse-patch.ts`
- `packages/world-map-core/src/v2/terrain-commands.ts`
- `scripts/world-map-v2-gap-cdp.mjs`
- `scripts/world-map-v2-gap-direct-runtime.mjs`
- `scripts/world-map-v2-gap-paging-runtime.mjs`
- `scripts/world-map-v2-gap-performance.mjs`
- `scripts/world-map-v2-gap-profile.mjs`

Stopped after isolated implementation, verification and reports. No subsequent
phase, Open Design work, production integration, merge, push or release was started.

**PARTIAL — REMAINING ENGINEERING LIMITATIONS DOCUMENTED**
