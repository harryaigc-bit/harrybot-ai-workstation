# WorldMap V2 continuous engineering implementation plan

> Execution: superpowers:executing-plans; independent bounded tasks may use dispatching-parallel-agents. The user explicitly authorizes automatic sequential phase continuation; no routine design/phase approval pause.

Goal: deliver the remaining independently runnable WorldMap V2 engineering work on an isolated branch with truthful gates.

Architecture: keep one validated terrain/session mutation boundary, add immutable content-addressed storage through Main-owned capabilities, then extend the same document with sparse terrain, semantic objects, portable packages and validated generation. Renderers and previews are disposable projections. Persistence remains explicit.

Tech stack: existing TypeScript, Vitest, Three.js, better-sqlite3, Node guarded filesystem, Vite and isolated Electron harness. No provider credentials fabricated.

Spec: [CONTINUOUS_IMPLEMENTATION_ORDER.md](./CONTINUOUS_IMPLEMENTATION_ORDER.md).

## Global constraints

- Parent `bb5ff04252dadd536bd56d2d9adb36074785ea1e`; branch `codex/worldmap-v2-full`; worktree `D:/hairuibo-worktrees/hairuibo-worldmap-v2-full`.
- Main `7c661e5955fe4b13396ba2565bc9ba6f601c453b`, M14 `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`, Phase 1–2B, sealed tag, FACS and Director Core preserved. No real DB access, merge, push or production-route replacement.
- Temporary databases, logs, captures and export/build staging under this worktree `.tmp/`.
- Batch implementation and focused tests, then static/build/regression gates. Phase reports include implementation hashes and evidence. Mandatory integrity blockers stop dependent work; missing final visual/provider/host integration is disclosed and does not block safe independent code.

## Review focus

1. Lost save acknowledgments and later edits: idempotency and content-based dirty tracking cannot discard a newer draft.
2. Stale/cross-project capability, forged paths, symlinks: reject before IO or mutation.
3. Crash between file publication and SQLite commit: only unreferenced orphans, never a committed missing resource; recovery is repeatable.
4. Sparse topology changes and composite scene edits: exact undo and no partial mutation.
5. Historical/portable content: retained dependencies, validated hashes/size/IDs and fresh-project isolation.

## Task 1 — Phase 2C persistence gate

Files: core `v2/terrain-snapshot.ts` and snapshot restoration in `terrain-document.ts`; shared snapshot contract; database `world-map-v2/{schema,blob-store,revision-store}.ts`; renderer `world-map-v2/{document-session,save-controller,exit-guard}.ts`; focused native/core/session tests.

Interfaces: `TerrainSnapshot` carries version, validated blank metadata and canonical packed Float32+validity samples; `captureTerrain/restoreTerrain`; `RevisionStore.save/load/list/recover` consumes trusted Main authority, operation UUID, expected saved head and snapshot. Main owns every filesystem path. Renderer manual-save controller uses a transport interface, tracks acknowledged content and never auto-saves. `ExitGuard.request(reason,decision)` implements Save/Don't Save/Cancel for a host adapter.

- [x] Verify ancestry/worktrees and inspect migrations on parent/M14. No Phase 2C continuation exists.
- [ ] Add namespaced `wmv2_001` migration, explicitly installed only by V2 service; leave production builtin registry unchanged. Test unique migration ID and coexistence with sealed schema.
- [ ] Implement bounded snapshot encoding/reconstruction, immutable staged blobs and SQLite CAS/idempotency transactions with fault hooks.
- [ ] Implement content-baseline save acknowledgments, reopen/history restoration and coalesced exit guard.
- [ ] Test exact elevations/validity, conflicts/retries, security, injected IO/DB failures/recovery/GC reachability, lifecycle decisions; verify Node native ABI first.
- [ ] Run focused regressions, type/lint/build; commit implementation and `PHASE2C_GATE_REPORT.md`. Continue only if integrity/security gates pass.

## Task 2 — Phase 3 terrain sources and expansion

Files: core `v2/{sparse-terrain,terrain-generation,terrain-expansion,heightmap-import,mesh-conversion}.ts`, bounded storage loaders; renderer contour configuration, floating-origin views and import/expansion controls.

Interfaces: seeded generator/provenance; validated raster/model import previews; sparse tile source with shared ownership and cancellable page loading; topology+triggering edit transaction. Preserve original models and disclose conversion losses. Camera remains read-only.

- [ ] Implement deterministic terrain and directional/target expansion preserving old samples, valid flat/natural transitions, bounded sparse residency/disk.
- [ ] Add 8/16-bit calibrated rasters, independent model placement and explicit mesh conversion diagnostics using supported secure parsers.
- [ ] Add configurable globally aligned contour levels and larger-fixture measurements.
- [ ] Test expansion permutations, negative corners/seams/undo, import failures, NoData, cancel/stale/budgets and camera nonmutation; commit/report, continue.

## Task 3 — Phase 4 semantic editor

Files: shared scene contracts; core `v2/{scene-document,scene-commands,terrain-constraints,selective-restore,world-scale}.ts`; renderer semantic projections/selection/engineering controls.

Interfaces: stable UUID graph separate from layer membership, typed road/water/building/floor/room/object payloads; atomic terrain+scene transactions through the same revision/history/save; validated preview operations.

- [ ] Implement layers, graph validation/local transforms, terrain anchors and stable model replacement.
- [ ] Implement paths/roads, water overlays+carving, building footprints/interiors, repeated objects, reversible cutaway.
- [ ] Add deterministic slope/control points, selective-history dependency preview, units and uniform rescale.
- [ ] Wire standalone controls; test interactions, composites, containment/locks/dependencies/rescale/undo, save round trips; capture; commit/report, continue.

## Task 4 — Phase 5 portability and real geometry exports

Files: core/package `v2/{native-package,package-import,export-selection,scene-export}.ts`, Main job staging and independent global template store; workbench controls.

- [ ] Versioned hashed native package with all retained history/assets by default, validated fresh-project ID remapping, immutable template copies.
- [ ] Actual parseable GLB/glTF/OBJ, rectangle/polygon clipping of terrain/paths, whole intersecting buildings with descendants, global/local reversible transforms, merged/separate organization and accurate materials/textures limitations.
- [ ] Bound jobs and staging; cancellation/progress/final publication. Independent parser and package roundtrip/security tests; commit/report, continue only after integrity gates.

## Task 5 — Phase 6 complete-scene plans

Files: shared generation contracts; core `v2/{scene-plan,offline-generation,generation-preview}.ts`; Main provider capability adapter and engineering controls.

- [ ] Inspect secure providers without accessing credentials; explicit NOT_CONFIGURED when no live route is available.
- [ ] Deterministic offline complete semantic scene, strict untrusted plan validation/budgets/scope, preview/accept/reject/cancel, one undoable atomic apply, independently editable placeholders/replacement.
- [ ] Test hostile/malformed/stale/cancel/timeout/missing dependencies/rollback/save/history; commit/report, continue.

## Task 6 — Final consolidation and handoff

- [ ] Verify combined workflows and larger fixture; real screenshots under `.tmp/evidence/`; attempt isolated Electron with disposable user data and ABI-safe native boundaries.
- [ ] Run broader regression once; static/build/native/IO/runtime gates with exact commands/counts/exits. Resolve remaining touched-module lint warnings.
- [ ] Produce interface atlas, Open Design UI gap/control inventory and full requirements/status matrix with Claude integration hooks and exact protected state.
- [ ] Commit final reports, verify clean worktree and stop before merge/push/production integration.

## Migration preflight decision

The parent uses string migration IDs sorted lexically. M14 adds `m14_*` character migrations, absent from the sealed-main-derived V2 parent. V2 will use `wmv2_001_document_history`, distinct tables prefixed `wmv2_`, and an explicit V2-only installer using the existing MigrationRunner. No existing executed migration or production registry is edited; Claude must register the namespaced definition during separately authorized integration. Native tests will install the existing project migrations plus the V2 migration in disposable databases and verify V1 rows remain unchanged.
