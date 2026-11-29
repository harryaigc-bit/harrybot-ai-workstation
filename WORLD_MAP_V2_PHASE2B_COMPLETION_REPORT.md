# WorldMap V2 Phase 2B engineering completion report

Date: 2026-10-21 (Asia/Taipei). Acceptance owner: ChatGPT. Engineering candidate only; no production release or visual approval.

## 1. Source identity and protection

- Branch: `codex/worldmap-v2-phase2b`
- Worktree: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-phase2b`
- Verified implementation HEAD: `4f03f4a9a63cc974b3b1f36a02e54b646cfdd56b`.
- Direct parent: Phase 2A report HEAD `75d524e9247be2940df27f2af00aad148fa278d8`, containing implementation `b3ddc378e764195937158ce354be2473a9e94916`. No restart from main.
- This report is a subsequent documentation-only commit. Its exact hash is available with `git log -1 --format=%H` and is supplied in the delivery response; the tested implementation hash above is immutable.
- Main remains `7c661e5955fe4b13396ba2565bc9ba6f601c453b`; sealed tag `CR08-FINAL-SEALED^{commit}` remains that same commit.
- M14 remains `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`.
- Phase 1 branch remains `7c661e5955fe4b13396ba2565bc9ba6f601c453b`. Its existing untracked architecture report remains untracked, SHA256 `AE442D1FF6D724D4CB5AE5890F82E72FB30BD3C9295EC1B58DF9105A7379A375`.
- Main, M14 and Phase 2A worktrees remain clean. Phase 1 retains exactly its pre-existing report. No edits to FACS, Director Core, protected branches, tags, V1 behavior, real databases, or Open Design files. No merge, push, rebase or release.
- Logs, screenshots, build preview and temporary outputs are inside this worktree `.tmp/phase2b/`. No Desktop-root output.

Phase 1 architecture, Phase 2A completion report, and V1 `scene-adapter.ts`, `renderer.ts`, `orbit-controls.ts` resource/lifecycle principles were read before implementation. The existing owned OrbitControls adapter is imported unchanged.

## 2. Status flags

| Flag                                  | Status                    | Evidence / boundary                                                                                               |
| ------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| WMV2_PHASE2B_2D_TERRAIN               | PASS                      | Canvas2D contour/hillshade modes, common valid triangles, barycentric pixel raster; actual screenshots            |
| WMV2_PHASE2B_3D_TERRAIN               | PASS                      | Tiled Three.js surface, height palette, normals and lighting; dirty-tile geometry replacement/disposal            |
| WMV2_PHASE2B_SHARED_REVISION          | PASS                      | One session; both applied revisions converge; stale/cross-epoch replies rejected; updating/current exposed        |
| WMV2_PHASE2B_BRUSH_EDITING            | PASS                      | Raise/lower/flatten/smooth, swept spatial path, one atomic patch per release, cancellation and history tests      |
| WMV2_PHASE2B_NUMERIC_EDITING          | PASS                      | Actual pointer-driven numeric edits from both views; nearest valid lattice vertex, shared session                 |
| WMV2_PHASE2B_SEAMS_AND_NODATA         | PASS                      | Negative corners, exact 256 edge, equal boundary normals/contour endpoints, valid-only faces and NoData ray holes |
| WMV2_PHASE2B_WORKER_AND_LIFECYCLE     | PASS                      | Real Worker transport; stale replies, failure/recovery/dispose tests; actual remount/context loss/recovery        |
| WMV2_PHASE2B_RUNTIME_EVIDENCE         | PASS                      | Headless Edge renderer integration, 11 PNG captures, 9 grouped runtime checks; full Electron host NOT_TESTED      |
| WMV2_PHASE2B_PERFORMANCE              | PASS                      | Measurements collected on explicitly small fixture, not a scalability or 100 ms target acceptance                 |
| WMV2_PHASE2B_VISUAL_DESIGN            | BLOCKED_BY_DESIGN_HANDOFF | No approved Open Design reference/gesture specification; no TopoExport match claimed                              |
| WMV2_PHASE2B_TESTS                    | PASS                      | 873 focused/core regression tests, 0 failures; typecheck/lint/build exit 0                                        |
| WMV2_PHASE2B_SLOPE_CONTROL_POINTS     | NOT_IMPLEMENTED           | Requires agreed constraint/handle interaction contract and multi-point solver; separate future acceptance         |
| WMV2_PHASE2B_ENGINEERING_FINAL_STATUS | PASS                      | Scoped engineering slice verified with the limitations below; pending ChatGPT acceptance                          |

## 3. Complete changed-file inventory and APIs

Implementation commit: 17 files, 1903 insertions, 1 deletion. All renderer paths below are under `apps/desktop/src/renderer/world-map-v2/` unless fully specified.

| File                                          | Responsibility / public interface                                                                                    |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `document-session.ts`                         | Adds `applyPatch(token, TerrainPatch)` using existing atomic document validation, history budget and revision checks |
| `terrain-brush.ts`                            | `MapPoint`, `BrushSettings`, `planBrush(reader,path,settings)` → validated reversible patch/result                   |
| `edit-controller.ts`                          | `TerrainEditController`: `begin/move/end/cancel`, authoritative `read`, `numeric`, `history`                         |
| `tile-projection.ts`                          | `ProjectionTag`, `TileSnapshot`, `TileProjection`; `projectionTag/sameTag/renderTileIds/snapshotTile/buildTile`      |
| `projection-coordinator.ts`                   | `ProjectionCoordinator`: `invalidate/markApplied/state/contextLost/recover/dispose`; `workerExecutor` transport      |
| `terrain.worker.ts`                           | Builds derived tile; transfers buffers; success and error replies carry identity, epoch, revision and tile ID        |
| `triangle-raster.ts`                          | `rasterTriangle`: pixel-centre barycentric color/shade interpolation, avoiding Canvas antialias cracks               |
| `terrain-views.ts`                            | `Terrain2DView`, `Terrain3DView`, `authoritativeRayHit`                                                              |
| `fixtures.ts`                                 | `fixtureInput/createFixture/fixtureNames`: deterministic flat/ridge/valley/slope/boundary scenes                     |
| `dev/index.html`                              | Clearly labelled standalone engineering controls and side-by-side canvases                                           |
| `dev/main.ts`                                 | Owns session, worker, views, pointer events, lifecycle and development inspection API                                |
| `phase2b.test.ts`                             | 21 geometry/brush/fixture tests                                                                                      |
| `projection-coordinator.test.ts`              | 4 async revision/resource/lifecycle tests                                                                            |
| `triangle-raster.test.ts`                     | 2 pixel coverage/interpolation tests                                                                                 |
| `apps/desktop/vite.config.world-map-v2.ts`    | Separate dev root, localhost port 5182, build under `.tmp/phase2b/harness-build`                                     |
| `scripts/world-map-v2-runtime.mjs`            | Reproducible Playwright/Edge integration, captures and measurement                                                   |
| `WORLD_MAP_V2_PHASE2B_IMPLEMENTATION_PLAN.md` | Engineering decisions and execution scope                                                                            |

This completion report is the additional documentation deliverable. Existing shared types/core contracts and allocation caps are unchanged. V2 is not imported into the production WorldMap page.

## 4. Terrain projection and integrity rules

The Phase 2A reader is the only editable truth. Display snapshots are disposable Float32/validity copies, never editable height stores. Each render tile covers up to 256×256 cells, reads shared border vertices from owner blocks, and captures one sample beyond its vertices for derivatives. Finite positive exterior samples come from Phase 2A ownership. Negative tile IDs use floor indexing.

World math uses JS Float64 East/North/Up meters. Three.js displays `(East-originEast, Up, -(North-originNorth))`. The two triangles are SW–SE–NE and SW–NE–NW, matching `sampleHeight`. Contours intersect these exact triangle planes; raster colors/shading interpolate over the same triangles. Vertex normals use identical global finite-difference neighbours at tile borders, with one-sided derivatives when a neighbour is invalid. These are smooth display normals, not changes to the triangle geometry or height sampler.

No face or contour is emitted unless all three vertices are valid. NoData heights in snapshots are never made into zero-height faces. NoData readouts remain explicit and ray hits traverse current authoritative triangles, not stale mesh arrays. Numeric mode edits the nearest valid lattice vertex; it does not fill NoData.

Contours use a globally identical 8 m interval in the explicitly labelled engineering band −256…256 m, maximum 65 levels per triangle. Relief outside that band still renders; additional contour levels are deliberately omitted and this is not a general contour styling product. A tile contour-array guard prevents pathological output growth.

Phase 2A dirty cell bounds include a conservative derivative halo; only affected derived tiles are rebuilt. Unaffected 3D buffers retain identity. Changed geometry is disposed and replaced, including topology changes. The small Canvas2D surface is redrawn as a whole. There is no LOD, paging or terrain expansion.

The queue runs at most one worker tile job at a time, with a 30 s transport timeout. Display cache is capped at 64 tiles and 192 MiB of typed buffers. Budget failure is explicit, leaves views non-current and does not delete terrain/history. The worker snapshots include only a tile plus halo. The original 1,048,576 sample allocation guard is unchanged.

## 5. Editing, revisions and lifecycle

Pointerdown captures settings and session token. Pointermove collects a maximum 256-point polyline. Pointerup computes a single swept-disc patch and commits atomically. No live terrain mutation occurs during the drag. Each sample receives falloff based on its nearest distance to the whole path, once; overlaps and repeated segments do not accumulate per frame. Raise/lower strength is meters; flatten/smooth use a blend clamped to [0,1]. Smooth reads the original valid 3×3 neighbourhood, including the centre.

The candidate sample rectangle must fit the existing 16,384-sample command budget. Excess path/area, invalid settings, overflow, stale tokens or history exhaustion leave terrain unchanged. The existing 65,536-sample history budget remains in force. Each successful nonempty gesture is one exact Float32 before/after patch; undo/redo restore exact values while revisions increase. New edits invalidate redo.

Pointer cancel, lost capture, Escape, blur, hidden document, interaction/mode switch, history operation, remount and context loss cancel pending strokes. A second pointer cannot take over an active stroke. Concurrent commands make the original token stale and reject the whole pending gesture. Both projections call the same edit controller/session. Camera gestures are provisional OrbitControls and enabled only in Navigate mode.

Jobs/replies carry document/project/world-map IDs, session epoch and draft revision. Old results cannot publish as current. Pending dirty IDs survive supersession; unchanged cached tiles are retagged only after dirty work completes. Both views mark their applied revision after draw/upload. Context loss clears GPU geometry and 3D applied state; restoration rebuilds derived tiles from the same document. Disposal removes listeners, timer, controls, scene resources and worker; late results cannot publish. There is no automatic save or database path.

## 6. Verification evidence and reproducible commands

Node `24.19.0`, pnpm `12.3.4`, Vitest `3.2.7`, Three `0.180.0`, Vite `6.4.3`. Pure renderer/core tests did not require SQLite or ABI switching. Commands use local installed CLIs to avoid unrelated package-manager startup delays.

| Working directory         | Command                                                                                                                                                                                                            | Result                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| worktree root             | `pnpm install --frozen-lockfile --ignore-scripts`                                                                                                                                                                  | exit 0; lockfile unchanged                                                 |
| worktree root             | `node node_modules/prettier/bin/prettier.cjs --write apps/desktop/src/renderer/world-map-v2 apps/desktop/vite.config.world-map-v2.ts scripts/world-map-v2-runtime.mjs WORLD_MAP_V2_PHASE2B_IMPLEMENTATION_PLAN.md` | exit 0                                                                     |
| `apps/desktop`            | `node ../../node_modules/vitest/vitest.mjs run src/renderer/world-map-v2 src/renderer/world-map-3d`                                                                                                                | exit 0; 22 files, 390 tests; includes matching V1 3D host regression paths |
| `packages/world-map-core` | `node ../../node_modules/vitest/vitest.mjs run`                                                                                                                                                                    | exit 0; 15 files, 483 tests                                                |
| worktree root             | `node node_modules/typescript/bin/tsc -b apps/desktop`                                                                                                                                                             | exit 0; desktop and package-reference build                                |
| worktree root             | `node node_modules/typescript/bin/tsc --noEmit -p apps/desktop`                                                                                                                                                    | exit 0                                                                     |
| worktree root             | `node node_modules/eslint/bin/eslint.js apps/desktop/src/`                                                                                                                                                         | exit 0; 0 errors, 16 explicit-return-type warnings in new modules          |
| `apps/desktop`            | `node node_modules/vite/bin/vite.js build --config vite.config.world-map-v2.ts`                                                                                                                                    | exit 0; independent harness and Worker bundle                              |
| `apps/desktop`            | `node node_modules/vite/bin/vite.js build --config vite.config.renderer.ts`                                                                                                                                        | exit 0; production renderer regression build                               |
| worktree root             | `git diff --cached --check`                                                                                                                                                                                        | exit 0 before implementation commit                                        |

Both Vite builds retain the >500 kB chunk advisory; no threshold was suppressed. No assertions were weakened and no failing tests were skipped. Initial type/lint failures were unused import and async state-narrowing checks; corrected before final gates. Initial 36 focused tests passed; final new Phase 2B tests total 27, with inherited tests retained.

Independent review was requested through the requesting-code-review skill. The review agent failed immediately with a usage-limit error and produced no review. It is NOT counted as completed independent review. Executor reviewed the complete staged inventory and implementation, added raster coverage checks, and verified the final runtime and regression gates; external acceptance remains ChatGPT's responsibility.

### Actual renderer run

Start the built preview from `apps/desktop`:

```powershell
node node_modules/vite/bin/vite.js preview --config vite.config.world-map-v2.ts --host 127.0.0.1 --port 5183 --strictPort
```

Then from the worktree root:

```powershell
node scripts/world-map-v2-runtime.mjs
```

Final exit 0. Browser: headless Microsoft Edge `155.0.4283.62`, real WebGL via ANGLE NVIDIA Direct3D11; no fabricated images. `WMV2_BROWSER` can override the executable and `WMV2_URL` the preview URL. Development server alternative: `node node_modules/vite/bin/vite.js --config vite.config.world-map-v2.ts` from `apps/desktop` (port 5182).

The script verifies 2D numeric→both views, 3D numeric→both views, exact numeric undo/redo, 3D brush adds one history entry, Escape cancellation, projection-mode switch cancellation, WebGL context loss/recovery preserving height, 25 alternating 2D/3D brush edits, disposal, and repeated fixture remounts. It asserts no browser page errors. Unit tests separately cover all four brush modes, stale/cross-session worker replies, rejected/failed jobs, late disposal replies, dirty buffer reuse and NoData. Single-flight execution prevents simultaneous out-of-order tile completions; tests inject obsolete completions after newer revisions and foreign epochs.

Initial runtime measurements on the live dev server failed (one convergence timeout and subsequent navigation/context loss). They are not counted as passes. Final captures use an immutable built preview; benchmark strength is explicitly 0.25 m so the repeatedly raised point stays within the fixed camera view. The first screenshots exposed Canvas antialias seams, fixed with pixel-centre triangle rasterization; final screenshots were regenerated. No claims are made from failed runs.

### Capture inventory

All captures are local, ignored temporary evidence, reproducible by the committed script:

`D:/hairuibo-worktrees/hairuibo-worldmap-v2-phase2b/.tmp/phase2b/runtime/`

- `flat-contour-and-3d.png`, `flat-hillshade-and-3d.png`
- `ridge-contour-and-3d.png`, `ridge-hillshade-and-3d.png`
- `valley-contour-and-3d.png`, `valley-hillshade-and-3d.png`
- `slope-contour-and-3d.png`, `slope-hillshade-and-3d.png`
- `boundaries-contour-and-3d.png`, `boundaries-hillshade-and-3d.png`
- `edited-converged.png`
- `results.json` contains raw timings, hardware, final revisions, heap/GPU counts and test provenance.

Logs are `.tmp/phase2b/{desktop-tests-final,core-tests,typebuild-final,typecheck-final,lint-final,harness-build-final,renderer-build,runtime-final}.log`. Captures are candidate engineering renderings; no TopoExport reference was obtained or compared. Full Electron product integration is NOT_TESTED because the requested surface is an isolated browser renderer harness with no IPC/production route.

## 7. Measured performance and limits

Final run hardware: AMD Ryzen 9 8945HX (32 logical CPUs), 33,521,246,208 bytes system RAM, Windows `10.0.26200`, NVIDIA GeForce RTX 5070 Ti Laptop GPU through ANGLE/D3D11. Browser viewport 1200×900; each canvas 560×560.

Fixture: 65×65 authoritative samples, 64×64 cells across four **partial** negative/positive display tiles; it is not four full 256-cell tiles. 25 alternating 2D/3D clicks, radius 6 m, raise strength 0.25 m, after prior numeric/history/context tests.

| Metric                                | Measured result          | Meaning                                                                            |
| ------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------- |
| p95 automated brush→both views        | 28.792 ms                | Includes Playwright hit/click dispatch and polling overhead                        |
| p95 internal command→both draw/upload | 23.900 ms                | Worker/CPU derivation plus Canvas draw and WebGL submission; no presentation fence |
| p95 `renderer.render()` CPU duration  | 6.000 ms                 | Submission duration, NOT GPU completion/vsync frame time                           |
| Page used JS heap                     | 47,551,205 bytes         | Browser heap snapshot, includes harness; not a leak-proof retained-memory measure  |
| Page total JS heap                    | 61,595,489 bytes         | Browser heap capacity snapshot                                                     |
| Three resource counters               | 4 geometries, 0 textures | Four display tiles after edits/context recovery                                    |

Full GPU frame/presentation time, long-running memory leak profiling, maximum allowed terrain, and 3×3 full-tile benchmark are NOT_MEASURED. No future 100 ms acceptance target is declared achieved. Allocation guards are unchanged; a 4×4 full-tile terrain still exceeds the Phase 2A sample guard.

## 8. Remaining risks and deliberate deferrals

- Final visual layout, colors, contour styling, camera values and pointer bindings await approved Open Design handoff. No visual self-approval or TopoExport fidelity claim.
- Slope/control-point editing is not implemented. It needs an agreed constraint model and handle/solver contract.
- Brushes commit on release; live height preview and streaming gesture transactions are deferred. Long/wide gestures fail explicitly at bounded path/sample budgets.
- 2D redraw is whole-canvas; changed 3D tiles replace geometry. Worker is single-flight. Large terrain latency and GPU frame budget have not been validated; cache overflow reports failure instead of paging.
- Contours are restricted to the labelled engineering elevation band. Full arbitrary-range contour configuration is deferred.
- Display positions are Float32 relative to map origin; extremely distant index origins combined with very fine spacing can lose display precision. The authoritative Float64-coordinate reader/sampler is unchanged. A local floating-origin display strategy is future renderer work.
- Runtime used headless Edge, not full Electron; native SQLite paths were unnecessary and untested. Independent subagent review was unavailable.
- Lint has 16 return-type warnings, no errors; Vite emits bundle-size advisories.
- No production page, persistent save/history, SQLite/IPC schema, terrain expansion, imports, export, business layers, roads/rivers/buildings, AI generation or map library was implemented.

Stop here: Phase 2B engineering implementation, verification, commit and report only. Await ChatGPT acceptance and a separate next-phase instruction.
