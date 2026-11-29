# WorldMap V2 — final continuous engineering report

Engineering status: **PARTIAL**, with all delivered integrity/type/lint/build gates passing.
Phase2C→3→4→5→6 and consolidation were executed continuously in the isolated V2 worktree.
The bounded standalone slice works; asynchronous disk terrain streaming, complete direct drawing/CAD
gestures, final visual approval, live generation and production integration are not claimed complete.

## Git and deliverables

- Branch: `codex/worldmap-v2-full`.
- Worktree: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-full`.
- Verified continuation parent: `bb5ff04252dadd536bd56d2d9adb36074785ea1e` (Phase2B report HEAD).
  Phase2A implementation `b3ddc378e764195937158ce354be2473a9e94916` remains in ancestry.
- Final implementation: `74e373d494603a2f8bc2c6625efe09399e68bd07`.
  This report and the final evidence-script additions are committed afterward; the exact final
  documentation HEAD is supplied in the completion message. No merge, push, rebase or release.

| Checkpoint | Implementation | Gate report |
|---|---|---|
| Phase2C persistence | `16e05db8570da03a1d87af0596c4c3958dcf34e4` | [PHASE2C_GATE_REPORT](docs/world-map-v2/PHASE2C_GATE_REPORT.md), report `af452c68bfea5f0446865c56e9dd2e51eaeb0d85` |
| Phase3 terrain/import/expansion | `199eee4722d69c1c99560141c45c03118c513d23` | [PHASE3_GATE_REPORT](docs/world-map-v2/PHASE3_GATE_REPORT.md), report `82192b1f14cc2196b18f9bdf95d6a7c6dbd33ae3` |
| Phase4 scene/precision | `278d279bde9133a4d87a2871f1a7f8d08f8be470` | [PHASE4_GATE_REPORT](docs/world-map-v2/PHASE4_GATE_REPORT.md), report `6ccbaf215661393b3c5abb824f6f4a5f34feef03` |
| Phase5 portability/export | `74a8b1fcba6784b2e2f7d7728206ae6865ded097` | [PHASE5_GATE_REPORT](docs/world-map-v2/PHASE5_GATE_REPORT.md), report `b1ec09afb9a09699d16cbddf46ea5204f653ca10` |
| Phase6 scene plans | `49e0deeded1f4cdb7f88dab7b630310348092088` | [PHASE6_GATE_REPORT](docs/world-map-v2/PHASE6_GATE_REPORT.md), report `edae72ebad810accd0fbe8380ffd58528f1db811` |
| Consolidation | `23e174ae070295825cf1b161f65eb7220b9b2063` | This report; history sharing, inclusive terrain picking, floor count, physical road templates and final startup/runtime checks |
| Private validated snapshot application | `74e373d494603a2f8bc2c6625efe09399e68bd07` | Final31Save/building/generation regressions passed; apply exactly the private validated snapshot retained in history |

Durable [plan](docs/world-map-v2/FULL_CONTINUOUS_IMPLEMENTATION_PLAN.md), original
[authorized order](docs/world-map-v2/CONTINUOUS_IMPLEMENTATION_ORDER.md),
[complete changed-file inventory](docs/world-map-v2/FINAL_CHANGED_FILES.md),
[Claude interface atlas](docs/world-map-v2/WORLDMAP_V2_INTERFACE_ATLAS_FOR_CLAUDE.md) and
[Open Design gaps/control inventory](docs/world-map-v2/WORLDMAP_V2_OPEN_DESIGN_UI_GAPS.md).

## Requirements matrix

Paths abbreviated here: **C**=`packages/world-map-core/src/v2/`,
**R**=`apps/desktop/src/renderer/world-map-v2/`, **D**=`packages/database/src/world-map-v2/`,
**M**=`apps/desktop/src/main/world-map-v2/`, **S**=`packages/shared-types/src/`.
References map all approved product groups2.1–2.13 and implementation groups3.1–7.7;
subfeatures and unsupported boundaries are stated explicitly rather than inheriting a blanket PASS.

| Requirement | Source / interface | Behavior evidence | Actual status |
|---|---|---|---|
| Inherited2A versioned contracts/identity/units/validation | S`world-map-v2.ts`, C`terrain-validation.ts`, `terrain-document.ts` | C`terrain-document.test.ts`, `terrain-commands.test.ts` | PASS |
| Inherited2A unique ownership/negative edges/exterior corners | C`terrain-ownership.ts`, `terrain-document.ts`, `sparse-pages.ts` | C terrain/sparse integrity tests; R`phase2b.test.ts` | PASS |
| Inherited2A authoritative sampling/NoData | C`terrain-sampling.ts`, R`terrain-ray.ts` | Tile/triangle/NoData tests, new oblique spike vertex regression | PASS |
| Inherited2A session, numeric changes, exact undo | R`document-session.ts`, `session-history.ts` | Session/history/Save tests; no external mutable sample references | PASS |
| Inherited2A V1 diagnostics | C`v1-compatibility.ts` | C`v1-compatibility.test.ts`; uncalibrated scale/units/missing recipe/B08 diagnostics | PASS, read-only; no silent migration/replay |
| 2.1 shared2D/3D, editing, readout, selection, camera/reset/focus | R`projection-coordinator.ts`, `tile-projection.ts`, `terrain-map-2d.ts`, `terrain-map-3d.ts`, `scene-projection.ts` | R phase2B/coordinator/raster/ray tests; actual browser9groups | PASS engineering; professional visual acceptance pending |
| 2.2 blank/procedural/import/numeric/raise/lower/flatten/smooth/slope/controls | C terrain/import/constraints modules; R edit/source controllers | Core terrain/import/precision tests; R source/brush tests | PASS within stated limits |
| 2.3 independent model vs explicit heightfield conversion | C`mesh-conversion.ts`; R`model-import.ts`, terrain and semantic panels | Source/model tests; true textured model replacement/export | PASS for safe static formats; holes/overhang/units/resampling diagnostics; arbitrary mesh losslessness unsupported |
| 2.4 expandable sparse world/manual/automatic edit footprint | C sparse/expansion modules; R`terrain-sourcing.ts` | Four directions/negative/corner/order/undo/camera invariance tests; 3×3 runtime | PARTIAL: bounded synchronous page backing; asynchronous disk streaming not implemented |
| 2.5 layers/selection/hierarchy/direct manipulation | C`scene-validation.ts`, `scene-commands.ts`; R scene panels/projection | Scene graph/locks tests; actual layer hide retains data, place/select/move | PASS engineering controls; advanced handles/multi-selection deferred |
| 2.6 rivers/lakes/overlays/carving | C`scene-construction.ts`; R scene editor/geometry | Atomic construction tests; runtime river, lake and carved terrain | PASS data/geometry; direct vertex drawing gestures remain provisional numeric/JSON controls |
| 2.7 roads/points/curves/templates/width/length/grade | C`scene-spatial.ts`, `road-templates.ts`, `scene-construction.ts` | Core scene/preset tests; actual STREET preset/undo; geometric clipping | PASS functional presets/control points; final drawing UI pending |
| 2.8 footprints/masses/height/floor count/import/floor-room-furniture/cutaway | C`building-floors.ts`; R`scene-editor.ts`, `building-panel.ts`, `scene-panel.ts` | R building tests and actual floor-count/room/cutaway screenshots | PARTIAL product UI: polygon JSON/masses/contained edits work; complete CAD/direct drawing tools absent |
| 2.9 independent primitives/models/point-path-area arrangement/anchors/stable replacement | C scene spatial/commands; R`scene-arrangement.ts`, `scene-editor.ts` | Core scene tests; model replacement retains IDs/children; runtime | PASS bounded engineering subset |
| 2.10 Save/dirty/exit/undo/full and selective history | D revision store; R Save/exit/session/selective panels | Native CAS/crash/security, exact restore and actual process restart/selective saved restore | PASS isolated host; production hooks pending |
| 2.11 meter/km/abstract vs physical scaling | C`world-scale.ts`; R`precision-panel.ts` | Precision history/integrity tests; nested transformations once | PASS; external Place references explicitly reject |
| 2.12 native/GLB/glTF/OBJ/selection/coords/merge/materials | D package modules; R export modules; M portability/publisher | Native ZIP/security/template tests; independent parsers; real texture resources | PASS documented static subset; material/format limits below |
| 2.13 complete fictional semantic scene, replaceable placeholders, preview/accept/undo/manual Save | C scene-generation modules; R controller/panel/worker | 26 editable objects, real Save/restart/package round-trip | PASS offline mock; live NOT_CONFIGURED |
| 3.1 migration preflight | D`schema.ts`, `standalone-database.ts` | Namespaced migration tests and V1 migration regressions | PASS opt-in isolated DB; real DB migration not performed |
| 3.2 authoritative saving | D`revision-store.ts`, R`save-controller.ts` | Exact snapshot/scene baseline, later draft edits stay dirty | PASS |
| 3.3 immutable storage/hashes/resources | D`blob-store.ts`, contracts/scene resources | Hash/size/path/link/corruption/publication tests | PASS within private-root OS boundary |
| 3.4 concurrent sessions/CAS/idempotence | D revision store; M storage router | Stale head, same/different operation payload, sender/epoch tests | PASS |
| 3.5 complete saved history | D revision store/package history; C selective history | All saved revisions retained as GC roots; full/object/subtree/layer/terrain proposals | PASS |
| 3.6 unsaved exits | R`exit-guard.ts`, persistence panel; isolated Main close handshake | Save/Don't Save/Cancel, pending Save dirty state, consumed close permit, actual window Cancel | PASS isolated; production route wiring pending |
| 3.7 failure injection/recovery | D crash/security/budget tests | Actual subprocess abrupt exit5stages, precommit rollback/aftercommit retry | PASS; Windows directory fsync caveat |
| 4.1 deterministic terrain | C`terrain-generation.ts` | Exact seeded samples/provenance/generation tests | PASS |
| 4.2 manual expansion | C`terrain-expansion.ts` | Bounds/extent/direction, unique ownership/order tests | PASS bounded |
| 4.3 automatic editing expansion | R source controller; C expansion | Authorized footprint+brush one undo, cancelled/unauthorized/no camera expansion | PASS |
| 4.4 storage/loading/budgets/cache/origin | C sparse modules; R coordinator/origin | 8resident/128backing pages, bounded caches, dirty revisions | PARTIAL: resident eviction/backing retention implemented; async disk paging absent |
| 4.5 natural/flat continuation | C expansion | Original boundary preserved; deterministic anchored continuation; explicit nearest-border flat profile | PASS |
| 4.6 calibrated heightmaps | C`heightmap-import.ts`; R PNG decoder adapter/panel | Gray8/16, units/spacing/axis/offset/scale/NoData/size validation | PASS supported raw/gray PNG; broader raster formats unsupported |
| 4.7 GLB/glTF/OBJ import/conversion | C mesh conversion; R safe model import | Missing coverage/multiple surfaces/vertical/overhang/precision/resource diagnostics | PASS static self-contained subset; skins/animation/external resources reject |
| 4.8 contours/larger benchmarks | R contour settings/tile pipeline | Configurable full range and 769² actual fixture | PASS correctness/measurement; performance acceptance PARTIAL |
| 5.1 layers | C scene commands; R layer controls | Create/select/visibility/lock/order/active edits | PASS |
| 5.2 stable graph/transforms/dependencies | C validation/spatial/commands | Cycles/parents/budgets/assets/transform tests | PASS bounded graph, not full graph-editor UI |
| 5.3 terrain attachment/local interiors | C spatial resolver; R projections | FOLLOW vs FIXED, unresolved NoData, nested scale once | PASS |
| 5.4 roads | C construction/paths/presets; R scene panel | Real ribbon geometry, points/curves/width/length/grade/undo | PASS engineering controls |
| 5.5 rivers/lakes | C construction; R geometry | Non-destructive overlay or atomic carve/basin | PASS |
| 5.6 obstacles/vegetation/arrangement | R scene arrangement; core budgets | Point/path/area independent UUIDs, spacing and limits | PASS |
| 5.7 buildings | C building floors/construction; R building editor | Polygon extrusion, height/position/rotation/attachment/model/floor count | PASS data core; footprint drawing UI PARTIAL |
| 5.8 floor/room/furniture/cutaway | Core containment, R editor/panels/projection | Individual numeric geometry/transforms, non-destructive view, true floor count/room UI tests | PARTIAL advanced layout/CAD interactions; supported edits PASS |
| 5.9 slopes/control points | C terrain constraints; R preview panel | Deterministic solver/NoData/conflicts/exact controls/undo | PASS |
| 5.10 selective history | C selective history; R saved-selective panel | Actual saved dependency preview, stale rejection, one draft undo; manual Save | PASS; closes earlier Phase4 picker gap |
| 5.11 display units/rescale | C world scale | Terrain/paths/objects/local interiors/provenance scale once; external references reject | PASS |
| 5.12 standalone controls | R dev/main plus panels; isolated Main/preload | Actual Electron workflows; final launcher | PASS development harness; production/design integration pending |
| 6.1 native package/history/provenance/assets | D native package/validation | ZIP2.4, full history default, explicit current-only marker, pinned hashes | PASS |
| 6.2 fresh project import/security/rollback | D package ZIP validation/import | Fresh Main UUIDs; consistent remap/history; corruption/zipbomb/path tests; one transaction | PASS |
| 6.3 global templates | D template library; M portability | Immutable package resources; independent local copies and historical recovery | PASS isolated library; production registry pending |
| 6.4 actual GLB/glTF/OBJ | R scene export/output | GLTFLoader/OBJLoader read actual files, faces/normals/materials | PASS static subset |
| 6.5 world/rectangle/polygon clipping/whole buildings | R export clipping | Concave polygon, LOCAL frame, NoData, road/river width clipping; retained building descendants | PASS simple polygons; holes/multiple polygons not implemented |
| 6.6 local/global coordinates | R scene export/output | Reversible mapping; far-origin LOCAL precision tests | PASS; GLOBAL Float32 loss warning |
| 6.7 combined/separate/hierarchy/layers | R export output | Named glTF group hierarchy/layers; OBJ sidecar; merge tests | PASS; merged single-material loss disclosed |
| 6.8 supported materials/textures | R export output/model import | Actual self-contained diffuse texture GLTF/OBJ resources | PASS supported subset; OBJ PBR/multi-material limits explicit |
| 6.9 progress/budgets/cancel/stage/publish/cleanup | M portability worker/publisher; R export signal | Shared cancel, stale/cross-project reply tests, strict filenames, hash verification/rename | PASS bounded jobs; late cancellation cannot undo completed commit |
| 7.1 versioned generation contracts | S generation2.5; core validators | Strict keys, scope, units, allowed elements, resource budgets/provenance | PASS |
| 7.2 secure provider route | Existing Main settings probe/public provider bridge inspected read-only | No credentials/real registry access or unauthorized live call | NOT_CONFIGURED; live E2E NOT_TESTED |
| 7.3 hostile plan validation | C generation schema/validation/terrain | Code/SQL/path/invalid refs/cycles/overbudget/wrong-scope/stale rejection | PASS |
| 7.4 complete editable scene | C offline layout/terrain staging | Mountains/valley/road/water/buildings/interiors/trees/obstacles, 26 independent objects | PASS deterministic mock; arbitrary NL quality not claimed |
| 7.5 new/add/confirmed replace/preview/accept/reject/cancel | R generation controller/panel and new isolated project | Captured revision, no preview mutation, one undo acceptance, explicit Save | PASS engineering summary preview; full visual difference preview pending design |
| 7.6 detailed model replacement | R scene editor/import; C asset commands | Stable IDs/hierarchy/anchors/transforms; textures retained in supported export | PASS |
| 7.7 async lifecycle | R generation worker/controller; Main scoped IO worker | Timeout/cancel/late/out-of-order/revision/project switch/disposal | PASS supplied offline route; network failures require future real provider E2E |
| 8.1 combined workflows | Scripts runtime/phase3/Electron/phase5/phase6 | Create/edit both views, semantic, undo, Save/restart, histories, import/export/generate and failure guards | PASS isolated workflows; production boundaries explicit |
| 8.2 larger performance | `world-map-v2-final-performance.mjs` | Actual hardware, nine full tiles, 19objects, Save/load/export/remount metrics | PARTIAL performance acceptance; measured, not100ms PASS |
| 8.3 real visuals | `.tmp/evidence/`, `.tmp/phase2b/runtime/` | True rendering/cutaway/layers/room/history/region/generation captures | PASS engineering evidence; visual approval pending |
| 8.4 isolated Electron | Dedicated Main/preload, separate SQLite binding | Disposable profiles, actual process restart and guarded close | PASS |
| 8.5 regression/lint/build | Commands below | Focused V1/core/native/IO/types/lint/build gates | PASS |
| 9 design/10 review quality | UI gaps and this report | No fabricated reference; P0/P1 findings fixed; limited independent review disclosed | External design pending; no blanket independent-review PASS |
| 11 deliverables/12 stop | Reports/atlas/inventory/commits | Isolated committed artifacts, no merge/push/release | PASS; stop after handoff |

## Consolidation corrections

The final audit found and corrected concrete defects instead of recording unsupported success:

- LOCAL export polygons were initially compared to already rebased geometry. Both now use the same
  coordinate frame; nonzero-region regression and actual selected export preserve whole buildings.
- An oblique authoritative ray through an edited spike vertex could miss its inclusive triangle edge
  from floating-point roundoff and select distant ground. A double-precision plane/barycentric edge
  check fixes it; multiple exact orbit rays now hit the intended vertex. Browser numeric tests also
  independently edit a flat3D target, checking both that target and the original2D edit.
- Semantic snapshot undo duplicated unchanged terrain and exhausted32MiB after a few large-world
  object edits. Private exact unchanged sample/asset bytes are now shared and counted once; metadata
  and unique changed bytes remain bounded. External snapshots cannot corrupt shared history. No
  history eviction or lossy reconstruction is used. Eight large-world edits undo/redo exactly.
- Building creation had omitted its requested grade operation when creating interiors. Grade+building
  and all interior objects now commit/undo together. Floor-count edits preserve retained IDs and
  require explicit upper-floor subtree removal; invalid room spacing/locked data rejects atomically.
- Native worker results now check complete project/map/document/epoch, including accidental epoch
  reuse across projects. Shared cancellation and same-scope reconnects have focused tests.

## Actual verification and reproducible commands

Use this worktree root unless a package workdir is stated. Node24.19.0 ABI137, Electron33.4.11 ABI130,
TypeScript6.0.3, Vitest3.2.7, Vite6.4.3 and the existing workspace dependencies were used.

| Workdir and command | Result | Exit |
|---|---|---:|
| core: `node ../../node_modules/vitest/vitest.mjs run` | 27files / 585passed / 0failed / 0skipped | 0 |
| desktop: `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/renderer/world-map-v2 src/main/world-map-v2 src/renderer/world-map-3d` | 33files / 472passed / 0failed / 0skipped | 0 |
| desktop: `node ../../node_modules/vitest/vitest.mjs run src/main/world-map-v2/portability-service.test.ts` | Final additional3scope/cancellation tests PASS | 0 |
| database: `node ../../node_modules/vitest/vitest.mjs run src/world-map-v2 src/migrations/pre-m14-terrain-version-snapshot-migration.native.test.ts` | 11files / 78passed / 0failed / 0skipped, real SQLite/IO/crash processes | 0 |
| `node scripts/world-map-v2-check-build.mjs` | Full affected project references compile into `.tmp/full/typebuild` | 0 |
| `node node_modules/typescript/bin/tsc --noEmit -p .tmp/full/typebuild/apps-desktop.json` | Required desktop no-emit typecheck | 0 |
| `node node_modules/eslint/bin/eslint.js packages/world-map-core/src/v2 apps/desktop/src/renderer/world-map-v2 apps/desktop/src/main/world-map-v2 apps/desktop/src/preload/world-map-v2-standalone.ts packages/database/src/world-map-v2 packages/shared-types/src/world-map-v2-scene.ts packages/shared-types/src/world-map-v2-generation.ts` | 0errors / 0warnings; final scope files also checked | 0 |
| desktop: `node node_modules/vite/bin/vite.js build --config vite.config.renderer.ts --outDir ../../.tmp/full/production-renderer` | Existing production renderer still builds; no page integration | 0 |
| `node scripts/world-map-v2-workbench.mjs --build-only` | Isolated Main+IO worker, preload, renderer+terrain/generation workers, separate native binding | 0 |
| `node scripts/world-map-v2-runtime.mjs` (built preview5183) | 9browser workflow groups, no page errors; 25alternating brush edits | 0 |
| `node scripts/world-map-v2-phase3-runtime.mjs` (preview5183) | Generation/expansion/undo/9tile/camera invariance and12numeric edits | 0 |
| `node scripts/world-map-v2-electron-runtime.mjs` | 9actual Electron workflow groups; Save/close/process restart/history/Cancel/cutaway | 0 |
| `node scripts/world-map-v2-phase5-runtime.mjs` | 9actual groups; real formats/textures/selected region/history/template/new project/cancel | 0 |
| `node scripts/world-map-v2-phase6-runtime.mjs` | Offline scene, saved selective restore, floor/room/layer/template controls, restart and package recovery | 0 |
| `node scripts/world-map-v2-final-performance.mjs` | Actual Electron3×3/19objects performance and remount/dispose | 0 |

**1138 distinct tests passed** across the final full-package/focused batches; this count does not add
earlier repeated runs. Compatible V1 core import/routes, V1 renderer/resource/host behavior and V1
terrain-version migration assertions remained enabled. No entire monorepo test suite was repeatedly run.
Source modules touched here are at most300lines; the large precision test fixture was split without
changing its assertions. `git diff --check` passes.

An initial all-in-parallel test invocation oversubscribed the CPU and an existing synchronous terrain
fixture exceeded its5s test timer (5707ms). The desktop regression was rerun with two workers and
passed unchanged. The deliberate769² undo stress test has an explicit60s allowance and takes about21s;
it is not a speed acceptance test. Other earlier failures and their corrections are recorded in the
phase reports. No failure was suppressed, no assertion removed and no test changed to skipped.

Logs: `.tmp/full/{core-final-green,desktop-final-green,database-final,portability-scope-final,lint-final-gate,
types-final-gate,noemit-final-gate,production-renderer-final-green,startup-final,browser-regression-final3,
phase3-regression-final,electron-regression-final,selected-export-final,complete-workflow-final,
performance-final-green}.log`. Additional final scope lint/types logs end in `scope-final.log`; `last-source-{lint,types,noemit}.log` verify the final private snapshot patch, with31related tests in `final-owned-snapshot.log`.

## Performance and runtime evidence

Actual larger fixture:768×768cells,769×769valid authoritative samples,16unique owner pages including
positive exterior coverage,9full display tiles,19semantic objects, two560²canvas buffers. Viewport
1366×937CSSpixels, DPR1.5. Machine: AMD Ryzen9 8945HX/32logical CPUs,33,521,246,208bytes RAM,
Windows10.0.26200, ANGLE Direct3D11 NVIDIA RTX5070Ti Laptop GPU. This stays inside the unchanged
sample/allocation guards; no4×4dense allocation bypass.

| Measurement | Latest actual result |
|---|---:|
| Terrain creation and both views current | 1139.71ms |
| 12alternating actual2D/3Dbrush edits, convergence p95 | 762.84ms |
| CPU rendering submission p95 | 29.20ms |
| Browser JS heap used / total at sample | 148,000,000 / 167,000,000bytes |
| GPU geometry / texture resources | 28 / 0 |
| Explicit Save | 307.09ms |
| Verified load | 76.20ms |
| GLB export and final publication | 1004.27ms; actual28,470,160byte GLB plus mapping |
| Repeated remount | Three fresh mounts return to4terrain geometries/0textures; dispose closes session |

Raw values/hardware/profile/paths/hashes: `.tmp/evidence/final-performance/results.json`.
Earlier same-machine run p95was735.82ms, Save315.96ms, load56.50ms and export981.27ms; variability is
not hidden. The small65²browser fixture measured p9551.78ms over25brushes, which does not prove a
larger-world100ms target. **No100ms PASS.** Timings include automation/polling; CPU submission is not
GPU completion or display presentation. Heap samples are not total-process accounting or a leak
proof. Background OS/other disposable validation activity was not fully isolated. Single machine,
bounded fixtures and limited iterations do not establish production performance acceptance.

True screenshot inventory (all local, no generated/fabricated reference images):

- `.tmp/phase2b/runtime/`: deterministic flat/ridge/valley/slope/NoData boundary contour+hillshade+3D,
  edited-converged and results.json; exact reproduce script above.
- `.tmp/evidence/phase3/`: generated-contours, expanded-terrain, three-by-three-tiles, results.json.
- `.tmp/evidence/electron/`: scene-saved, building-cutaway, historical-restoration, results.json.
- `.tmp/evidence/phase5/`: portable-map-and-export, selected-region-whole-building-export, results.json.
- `.tmp/evidence/phase6/`: offline-preview-not-applied, fictional-village-contours, fictional-village-cutaway,
  floor-count-edited, room-geometry-edited, layer-visibility-with-data-retained, results.json.
- `.tmp/evidence/final-performance/`: three-by-three-with-semantic-objects and results.json.

Native package output is an actual ZIP2.4 archive with all retained saved revisions by default. Actual
GLB/glTF/OBJ output was parsed by compatible independent loaders. Self-contained glTF embeds texture
resources; OBJ publishes its MTL/PNG companions. Selected terrain/road/river geometry clips while
intersecting whole building subtrees remain. Current-only omission, retained bounds, merged material
loss, OBJ hierarchy/PBR limitations and far-origin global Float32 precision are disclosed. This is a
static exporter: arbitrary skins/animation/vendor extensions and complete texture-feature parity are
not claimed. Source bytes and exact asset versions remain intact in native editable packages.

## Risks, compatibility and remaining work

- Sparse page residency is bounded, with immutable in-memory backing and exact persisted snapshots.
  It is not asynchronous disk page streaming or unlimited terrain paging; larger-world edit cost and
  repeated snapshot validation/scans remain optimization work. Saved/history data never evicts with
  display caches. The current performance result is materially above100ms.
- Final direct path/footprint gestures, snapping/handles, architectural layout/CAD, multi-selection
  and polished inspectors remain separate UI work. Numeric/JSON geometry controls and basic pointer
  placement/select/move are functional. Floor-count and saved selective-picker limitations noted in
  the earlier Phase4 report were closed during consolidation.
- Scene plans are a deterministic offline preset generator with limited keyword behavior. A live
  provider is NOT_CONFIGURED; no live E2E, network-generation quality or credentials are invented.
  Existing credential-safe Main `/models` probing and Director Core public provider interfaces were
  inspected read-only; neither constitutes an authorized async WorldMap ScenePlan route.
- Windows cannot directory-fsync through Node. File bytes are fsynced and transaction/resource
  recovery is tested; hardware power-loss guarantees and adversarial OS-level directory replacement
  require an appropriately protected production storage root.
- Limits remain explicit: dense1,048,576samples; sparse128backing/8resident pages,40MiB backing;
 32MiB unique undo snapshot/metadata; native64MiB archive/128MiB expanded+materialized history;
  static model/geometry/export budgets as documented. Budget exhaustion rejects instead of deleting
  history. Provenance retains at most64accepted generation records. A future archival/relocation/
  deletion policy requires explicit design; real saved history is not silently pruned.
- V1 AssetVersion and TerrainVersion provenance and placement conventions were reused read-only.
  No V1 database migrated, no B08 operation silently replayed. Production schema/Main/preload/route/
  dirty-exit integration belongs to Claude after separate authorization, with actual project access
  grants, paths, migration/backup policy and regression runs.
- Limited independent reviews found and resolved issues, including the LOCAL clipping bug. The
  reviewers subsequently became unavailable due to usage limits; final consolidation was self-reviewed
  with tests and actual runtime checks. **No comprehensive independent-review PASS is asserted.**
- Open Design final handoff remains unavailable. Candidate visuals, colors and OrbitControls bindings
  are provisional; no TopoExport fidelity or production UI acceptance claim.

## Protected repository verification and stop

Read-only verification after implementation:

| Protected target | Final verified state |
|---|---|
| sealed main | `7c661e5955fe4b13396ba2565bc9ba6f601c453b`; clean protected worktree |
| CR08-FINAL-SEALED | Annotated tag object unchanged; peeled commit `7c661e5955fe4b13396ba2565bc9ba6f601c453b` |
| integration/m14 | `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`; clean |
| Phase1 | `7c661e5955fe4b13396ba2565bc9ba6f601c453b`; original untracked report preserved |
| Phase1 report SHA256 | `AE442D1FF6D724D4CB5AE5890F82E72FB30BD3C9295EC1B58DF9105A7379A375` |
| Phase2A | `75d524e9247be2940df27f2af00aad148fa278d8`; clean |
| Phase2B | `bb5ff04252dadd536bd56d2d9adb36074785ea1e`; clean |

No FACS, Director Core, M14 product code or sealed V1 behavior changed. Production renderer was built
only into `.tmp`. All native DB profiles, model files, archives, logs, captures and temporary outputs
are under this dedicated worktree `.tmp/`; Windows Desktop root was not used for temporary output.
No merge, push, release, deployment, production route replacement or Claude integration was performed.
Stop after the final report commit. Await ChatGPT acceptance and a separate next instruction.

```text
WMV2_PHASE2C_PERSISTENCE=PASS
WMV2_PHASE2C_EXIT_GUARD=PASS
WMV2_PHASE3_IMPORT_AND_EXPANSION=PARTIAL
WMV2_PHASE4_SEMANTIC_EDITOR=PARTIAL
WMV2_PHASE4_SLOPE_AND_CONTROL_POINTS=PASS
WMV2_PHASE4_SELECTIVE_HISTORY=PASS
WMV2_PHASE5_EDITABLE_PACKAGE=PASS
WMV2_PHASE5_GLB_GLTF_OBJ=PASS
WMV2_PHASE5_GLOBAL_LIBRARY=PASS
WMV2_PHASE6_SCENE_PLAN=PASS
WMV2_PHASE6_LIVE_PROVIDER=NOT_CONFIGURED
WMV2_2D_3D_SHARED_REVISION=PASS
WMV2_LARGE_WORLD_PERFORMANCE=PARTIAL
WMV2_REAL_ELECTRON_STANDALONE=PASS
WMV2_TOPOEXPORT_VISUAL_APPROVAL=PENDING_EXTERNAL_APPROVAL
WMV2_M14_INTEGRATION=PENDING_CLAUDE_INTEGRATION
WMV2_MAIN_MERGE=NOT_IMPLEMENTED
WMV2_FINAL_ENGINEERING_STATUS=PARTIAL
```
