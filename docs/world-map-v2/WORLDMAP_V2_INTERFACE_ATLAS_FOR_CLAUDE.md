# WorldMap V2 interface atlas for Claude

Final safety candidate: `6cdd435ae82be5e6523723d005c34af6758c657b`, branch
`codex/worldmap-v2-final-safety`, isolated worktree
`D:/hairuibo-worktrees/hairuibo-worldmap-v2-final-safety`.
Use [FINAL_SAFETY_INTEGRATION_HANDOFF.md](FINAL_SAFETY_INTEGRATION_HANDOFF.md) for
durable source checkpoints, crash-safe promotion/adoption, larger chunked recovery
assets, actual paging IPC additions, cleanup and production permission/backup gates.
This supersedes the earlier inline-asset and pre-seed recovery limitations within
the new explicit resource bounds. Prior reports and source references below remain
historical evidence; no production integration is authorized.

Latest unified continuation: `c2d0fa078915f451569652ee32f7b13f3a65bcf4`, branch
`codex/worldmap-v2-unified-world`, in the same isolated gap-closure worktree.
Use [UNIFIED_WORLD_INTERFACE_ATLAS.md](UNIFIED_WORLD_INTERFACE_ATLAS.md) for actual
scene-bearing paging, promotion, viewport loading, complete Save/history and cleanup
interfaces. [UNIFIED_WORLD_ARCHITECTURE_AND_PERSISTENCE.md](UNIFIED_WORLD_ARCHITECTURE_AND_PERSISTENCE.md)
defines authority/resource limits; [UNIFIED_WORLD_TESTING_HANDOFF.md](UNIFIED_WORLD_TESTING_HANDOFF.md)
records current verification. Unified samples and commands are asynchronous. The
older normal/terrain-only entries below are historical engineering references,
not additional production UI targets. Final design and production grants remain pending.

Gap-closure continuation source: 07ac4addc28e3d537b6add4a9ebff39b6302cbdb, isolated worktree
`D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`. New direct-editing controls,
PENDING sampling, async paging, actual standalone IPC and remaining integration
limits are documented in [GAP_CLOSURE_UI_CONTROL_ATLAS.md](GAP_CLOSURE_UI_CONTROL_ATLAS.md).
The original baseline worktree paths below remain historical references; new
continuation modules exist on the gap-closure branch. No production connection
or Open Design approval is implied.

Engineering handoff only. Do not merge or register production capabilities merely by following
this document. Acceptance, Open Design approval and Claude integration require separate instructions.
Paths below are relative to `D:/hairuibo-worktrees/hairuibo-worldmap-v2-full`.

## Startup

Prerequisites: this worktree's installed frozen workspace dependencies, Node24, pnpm12 and installed
Electron33.4.11. From this worktree root:

```powershell
node scripts/world-map-v2-workbench.mjs
```

`--build-only` verifies the three isolated Vite builds without opening a window. The launcher
prepares a separate Electron SQLite ABI130 binary under `.tmp/full/electron-native/`; Node ABI137
remains usable for tests. Build logs are `.tmp/full/launcher/`. Main is
`.tmp/full/standalone/main.cjs`, worker `portability-worker.cjs`, preload `preload.cjs` and renderer
`.tmp/phase2b/harness-build/index.html`. Set `WMV2_PROFILE` to an alphanumeric/hyphen disposable name
(max64 characters) for an independent test context; default `workbench`. All data, templates,
artifacts, build outputs and evidence remain under this worktree `.tmp/`.

Browser-only build/preview: from desktop run `node node_modules/vite/bin/vite.js build --config
vite.config.world-map-v2.ts`, then the same CLI `preview --config vite.config.world-map-v2.ts
--host 127.0.0.1 --port 5183`. Browser Save/export publication explicitly reports NOT_CONNECTED.

## Contracts and authority

| Boundary        | Source / API                                                                                                     | Required ownership                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Terrain2.0      | `packages/shared-types/src/world-map-v2.ts`; `TerrainReader`, session token, reversible patch, errors/dirty sets | One editable draft; never give projections editable arrays                  |
| Snapshot2.1/2.2 | `world-map-v2-storage.ts`; `captureTerrain`, `validateTerrainSnapshot`, `restoreTerrain`, `sameTerrainContent`   | Detached exact Float32/validity bytes; 2.2 unique-owner sparse pages        |
| Scene2.3        | `world-map-v2-scene.ts`; `validateScene`, `planSceneCommand`, `resolveObject`                                    | Layers and parent graph separate; exact AssetVersion IDs/bytes              |
| Package2.4      | Database `native-package.ts`, `package-validation.ts`                                                            | Main-only paths, saved history, bounded ZIP/hash validation                 |
| ScenePlan2.5    | `world-map-v2-generation.ts`; validators/generator/capabilities in core index                                    | Unknown provider data; captured scope/epoch/revision; no executable content |

Coordinate contract: East/North/Up, physical meters; Float64 JS origins/lattice calculations,
Float32 authoritative heights. Unique sample owner uses floor-based tile indices, including negatives;
positive exterior samples are explicit. Tile256 cells uses257 derived vertices. Diagonal SW–NE:
triangles SW/SE/NE and SW/NE/NW. `sampleHeight` performs the same triangle interpolation and returns
VALID/NO_DATA/OUTSIDE/INVALID explicitly. Never substitute bilinear sampling or NoData=0.
Display/export use East/Up/-North. Rebase before Float32 allocation. Authoritative origins never move
because the camera moves. Rotations in scene transforms are **degrees**.

## Renderer session and commands

`apps/desktop/src/renderer/world-map-v2/document-session.ts` exports `WorldMapDocumentSession`:
`create(input,sessionId)`, `reopen(snapshot,sessionId,savedRevision)`, `state()`, `snapshot()`,
`apply(token,command)`, `applyPatch(token,patch)`, `restore(token,snapshot)`, `undo(token)`, `redo(token)`,
`acknowledgeSave(snapshot,revision)`, `savedRevision()`, `dispose()`. Check every result. Tokens
include all IDs, session UUID, fresh epoch and expected draft revision. Undo/redo increases revision;
it restores exact content, not an old mutable revision counter. New edit invalidates redo.
Snapshot history shares only private unchanged immutable sample/asset bytes, with32MiB unique-byte
and metadata budget; externally returned snapshots remain detached. History is never display cache.

`TerrainEditController` commits one deterministic spatial brush gesture (raise/lower/flatten/smooth)
or precise numeric edit. Cancel/blur/lost pointer/mode switching discard pending gestures.
`TerrainSourcingController` stages seeded terrain, bounded explicit expansion and authorized
brush-footprint expansion, never camera-triggered expansion. `parseModelImport` uses the sealed
safe static model loader; independent model resource bytes are retained separately from conversion.

`SceneEditor` wraps validated core commands in the same session. Terrain grading/carving and object
construction form one restore entry, including building interiors. `previewBuildingFloorCount`
retains existing identities; upper-floor subtree removal needs explicit confirmation. Locked or
incompatible room spacing fails atomically. `ROAD_TEMPLATES` and `previewRoadTemplate` configure
physical footpath/street/avenue geometry independently of V1 navigation routes. `previewSlopeConstraint`,
`previewControlPointConstraint`, `previewWorldScale`, `previewDisplayUnits`, `previewSelectiveRestore`
return detached validated proposals. Capture the token when previewing; accept with that token.
Selective restore reports parent/layer/asset/terrain dependencies. Saved picker is now wired.

`SceneGenerationController` accepts an injectable async `ScenePlanExecutor`; offline worker executor
is the only supplied route. `generate`, `preview`, `accept`, `reject`, `cancel`, `dispose` expose
explicit state. Validate on completion and acceptance. Accepted provenance persists in scene metadata.
No configured live route, credentials or network generation are supplied. A future provider belongs
behind authorized Main settings/services, with bounded response, timeout, cancellation and the same
strict validator; do not cast the Director Core synchronous provider contract into this async route.

## Rendering and resource lifecycle

`ProjectionCoordinator`/`workerExecutor` tag jobs by document/project/map/epoch/revision; bound caches,
merge dirty sets and normal/derivative halos, reject stale replies, expose applied revisions and
updating/current. Mark applied only after 2D draw/3D upload and semantic model loading completes.
`tile-projection.ts` creates disposable positions/normals/faces/contours from the authoritative reader.
`Terrain2DView` uses triangle raster hillshade/contour modes. `Terrain3DView` owns tiled Three meshes,
owned V1 OrbitControls adapter, context loss/recovery and authoritative CPU ray hits. Inclusive
triangle edge tolerance avoids selecting a distant face through an exact edited spike vertex.
`SceneProjection`/`scene-geometry.ts` derive local meshes and footprints, honor visibility/cutaway and
skip unresolved anchors; imported-model async replies have additional generation/session guards.

On leaving: cancel edits/generation/imports, remove listeners/timers, dispose semantic/model owners,
coordinator/worker, Three resources/orbit adapter and session. Context restore invalidates derived
content. Never discard saved revisions or source assets during LRU/display eviction.

## Persistence and isolated Main integration

Database `schema.ts` installs opt-in `wmv2_001`; it is not added to production startup migrations.
`RevisionStore(db,trustedRoot)` provides `save/load/list/recover` (see database README),
CAS saved heads, immutable revisions/resources, operation UUID idempotence and complete history.
Scope is Main authority, not an arbitrary renderer filename. Native root binds DB identity and
canonical path. Atomic publication stages/fsyncs/exclusively links verified blobs before SQLite
references; crashes can leave safe unreferenced resources. Recovery verifies saved resources before GC.
Windows directory fsync is unavailable; do not promise full hardware power-loss durability.

`WorldMapSaveController` retains failed pending operation payloads for exact retries and acknowledges
only the saved snapshot; later draft edits remain dirty. `WorldMapExitGuard` coalesces leave requests
and consumes a single successful close permit. Wire project/map/route/window/application exits before
destroying session state. Saving an older in-flight snapshot is not permission to exit while still dirty.

Isolated preload `world-map-v2-standalone.ts` exposes `connect`, `request`, `portability`,
`onPortabilityProgress`, `onExit`, `decideClose`. Main `standalone.ts` requires the trusted sender and
main frame; `WorldMapStorageRouter` grants a session-scoped backend. `PortabilityService` runs one
IO worker, cancellation via shared flag, exact scope validation and120s timeout. Worker failures
rollback package import transactions. `ArtifactPublisher` accepts fixed resource names, not paths;
stage/verify/rename publishes under a trusted `.tmp` root.

Native package `exportNativePackage` defaults to all retained saved revisions; current-only omission
is explicit. `inspectNativePackage` checks strict ZIP headers, bounded inflate, CRC/SHA and references.
`importNativePackage` requires the supplied DB to be the store's DB, fresh target map/document and
consistent identity remapping through all history; exact asset UUIDs/bytes remain pinned.
`GlobalTemplateLibrary` stores immutable package hashes and independently instantiates projects.
No shared mutable template or production registry integration is present.

## Model export

`exportSceneGeometry(snapshot,options)` returns a map of actual resource bytes, warnings, IDs and
reversible source-to-export transform. Options: GLB/GLTF/OBJ, GLOBAL/LOCAL, merged, geometryOnly,
simple polygon selection or null, signal/progress. Rectangles are four-point polygons. Terrain and
continuous paths clip; intersecting buildings retain complete descendants. Named glTF groups retain
hierarchy/layers; OBJ uses mapping.json. Static imported supported materials and embedded textures
survive glTF; OBJ bundles diffuse PNG/MTL, with multi-material/PBR/transform limitations disclosed.
Merged geometry uses one basic material. Global Float32 precision loss is disclosed; use LOCAL far
from origin. Budget:1million terrain cells, bounded clipping work,64MiB output. Publish only a fully
completed result; cancel/failure must never create a misleading completed output.

## Production handoff gates

1. Obtain separate integration authorization and approved Open Design handoff.
2. Preflight actual project schema/ownership/backup policy, then explicitly register namespaced V2
   migrations without touching V1 terrain history. Keep real V1 sources read-only during assessment.
3. Replace isolated IDs/roots with trusted Main project repositories; bind/revoke all sender scopes
   at project/map switches. Production credentials/paths never enter renderer inputs.
4. Register narrow IPC/preload allowlists and dirty exit hooks in the production host, then route an
   isolated V2 component. Do not overwrite sealed V1/M14 page behavior as an incidental dependency.
5. Connect approved UI to these operations; retain error, progress, updating/current and unsaved states.
6. Re-run focused/native/security/V1 regressions and actual Electron workflows after host wiring.

Remaining technical work: asynchronous disk page streaming rather than synchronous in-memory
backing, reduced per-edit snapshot validation/scan cost, broader hardware/performance acceptance,
advanced pointer path/polygon/CAD tools and full material parity. LOD/unlimited worlds, production
registry/global library integration, live generation and final visuals are not silently completed.
