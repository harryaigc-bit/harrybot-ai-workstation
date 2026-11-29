# CR-07 — final acceptance handoff (creative spatial editing, 2D + 3D)

Branch `feature/cr07-worldmap-spatial-editing`, worktree `D:/hairuibo-worktrees/hairuibo-cr07-spatial-editing`, based on `integration/cr06c-public-preview` @ `21d2b54`. Nothing merged, nothing pushed.
**Status: ready for independent review. Not mainline-integrated. WorldMap is not complete (CR-04 B14 gap, §3).**

## 1. Completion flags

```
CR07_IMPLEMENTATION=PASS
CR07_REAL_APP_E2E=PASS
CR07_FULL_MONOREPO_REGRESSION=PASS
CR07_TECHNICAL_ACCEPTANCE=READY_FOR_REVIEW
CR07_MAINLINE_INTEGRATED=NO
CR04_B14_COMPLETE=NO
```

Supporting facts: regression 6467 tests / 0 failed / 0 skipped, exit 0, 78/78 build gates, prettier clean (`CR07_FULL_REGRESSION_REPORT.md`); real Electron 20 steps / 150 UI actions, all 18 scenarios (`CR07_E2E_EVIDENCE.md`); `terrainEditing3d` still `NOT_IMPLEMENTED` and `view3d` `READY`.

## 2. Requirement acceptance (actual evidence)

| Requirement                                           | Verdict         | Evidence                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared authoritative 2D/3D editing state              | PASS            | One `SpatialDraftStore` (`renderer/world-map-spatial/spatialDraftStore.ts`) bound by the 2D pane and by the 3D host (`spatial3dBridge.ts`); 3D drag result equals the 2D inspector exactly (E2E S02), page test `SpatialEditor3D.test.tsx`.                                                                            |
| Create, select, move, rotate, scale, delete           | PASS            | 2D and 3D, real drags/clicks: E2E S01, S02, S03, S05, S07, S16; unit `spatial.test.ts` (engine math), `SpatialEditor2D.test.tsx`.                                                                                                                                                                                      |
| Real-time synchronization between views               | PASS            | Same store change feeds both; 6 round trips with unsaved changes keep draft/dirty/selection (S08); 3D renderer rebuilt on return, draft untouched.                                                                                                                                                                     |
| Explicit Save and accurate restoration                | PASS            | Dirty indicator, Save/Discard, nothing saved by editing (S01–S08, counters on the Main handler); save → real application **restart** → project reopen → deep-equal scene, drawn at the same place (S09); Discard (S10). Optimistic revision conflict (1621) tested.                                                    |
| Project isolation and read-only protection            | PASS            | Epoch-guarded store, parked drafts per identity, Main refuses a late save after a project switch, nothing leaks either way (S11); read-only project: controls disabled, 3D drag edits nothing, Main refuses direct save (1607) (S13); cross-project payload refused (S12).                                             |
| Building/floor/room/furniture hierarchy               | PASS            | Parent-kind, cycle, depth rules in shared model + Main; furniture placed inside a room in 3D and verified nested in 2D (S04–S06); moving the building moves the subtree with local transforms unchanged (S07); invalid parent/cycle refused (S12).                                                                     |
| Mountains, rivers, obstacles                          | PASS            | Map-level kinds with primitives (cone, ribbon, box); mountain on terrain (S14), river GPU resources (S16), obstacle (S01–S03).                                                                                                                                                                                         |
| Stable semantic identities                            | PASS            | ids stable across edits, reparenting, save/reload/restart and representation swaps (S09, S18); ids never recreated.                                                                                                                                                                                                    |
| Future geometry/GLB replacement compatibility         | PASS (contract) | `ASSET_MODEL` representation is persisted, validated against same-project assets, remapped by clone/import, drawn as fallback shape; swap primitive→model→primitive keeps id/name/parent/transform (S18). **Model loading itself is not implemented (by scope).**                                                      |
| Existing CR-06c preview and WebGL behaviour preserved | PASS            | CR-06c E2E 28 steps (incl. 10 context losses, session gate, read-only project, historical versions) and bundle audit pass; editor listener runs after the session guard; context loss/restoration with objects (S15, unit/host tests); TerrainVersions unchanged by spatial saves (S14); lazy chunk and CSP unchanged. |

No requirement is PARTIAL or BLOCKED. Items outside the required scope that remain absent are listed in §5.

## 3. Persistence and portability review

**Survives (verified):** project reopen (S09, real restart), clone, import, backup/restore (`cr07-spatial-lifecycle.native.test.ts`, 5 tests incl. unresolved-asset failure), cross-project isolation (native tests, S11/S12). Migration `m13b_cr07_world_map_spatial_objects` is additive and reversible (`CR07_PERSISTENCE_AND_MIGRATION.md`).

**Outstanding compatibility gap — CR-04 B14 portable map packages.** The sealed B14 package (`hairuibo.world-map-package` 1.0.0, fixed section list in `packages/shared-types/src/map-package.ts`) has **no section for spatial objects**; the exporter does not read the new tables. Consequences today:

- Exporting a map as a portable package **silently omits its spatial objects**; importing such a package yields a map with an **empty** scene. For portable map transfer between projects/machines this is a **data-loss risk** (project-level backup/clone/import is not affected).
- This is **not fixed** here: B14 was not modified (the diff against the baseline touches none of `map-package.ts`, `world-map-core`, the export/import services; B14 suites unchanged and green).
- Proposed path, no sealed-contract conflict found: optional `spatialObjects` section with schema 1.1.0 (older importers refuse by the sealed “minor ≤ supported” rule instead of dropping data), asset ids via `assetReferences`, missing asset → warning + fallback shape (`CR07_CR04_INTEROP_ASSESSMENT.md`).
- Therefore **CR04_B14_COMPLETE=NO** and **WorldMap must not be declared fully complete** until that follow-up is authorized, implemented and verified.

**Two save models, stated in the UI and docs.** Places/routes/terrain edits of the existing 2D editor keep their **autosave-on-commit** behaviour (unchanged). Spatial objects use an **explicit-save draft**; the panel says “需要点击‘保存’才会写入项目；它不属于任何历史地形版本；地图要素仍自动保存”. There are no historical scene snapshots: the live scene is not part of any TerrainVersion and none were invented.

## 4. Reports (all under `docs/cr07/`)

| #   | Deliverable                           | File                                                                                    |
| --- | ------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Architecture and dependency audit     | `CR07_ARCHITECTURE_AUDIT.md`                                                            |
| 2   | Spatial object contract and hierarchy | `CR07_SPATIAL_OBJECT_CONTRACT.md` (code: `packages/shared-types/src/spatial-object.ts`) |
| 3   | 2D/3D editor, hierarchy, primitives   | `CR07_EDITOR_IMPLEMENTATION.md`                                                         |
| 4   | Persistence and migration             | `CR07_PERSISTENCE_AND_MIGRATION.md`                                                     |
| 5   | CR-04 B14 interoperability            | `CR07_CR04_INTEROP_ASSESSMENT.md`                                                       |
| 6   | Real Electron E2E evidence            | `CR07_E2E_EVIDENCE.md` (driver `apps/desktop/tests/world-map-3d/cr07-app-e2e.mjs`)      |
| 7   | Full monorepo regression              | `CR07_FULL_REGRESSION_REPORT.md`                                                        |
| 8   | Git/worktree audit and handoff        | this file                                                                               |

## 5. Unresolved limitations

1. **B14 spatial section missing** (§3) — data-loss risk for portable map transfer; requires separate authorization.
2. Scene-object models (GLB/GLTF) are contract-only: drawn as fallback primitives; no loader; no snapping/grid, multi-select or undo/redo of spatial edits (Discard returns to the saved scene).
3. The 3D tab keeps the pinned label “3D 预览（只读）” (CR-06b/c wording; final UI belongs to M14) while scene objects are editable there; the panel states the scope.
4. A save in flight when the project/session changes is refused by Main; the edit survives as a parked draft and can be saved later (verified, S11) — if the same save had already committed, a restored older draft would conflict (1621) rather than overwrite.
5. 2D footprints show the yaw-rotated plan rectangle (pitch/roll are preserved but not drawn in 2D).
6. New IPC channels (`hairuibo:worldmap:spatial-load`/`spatial-save`) are not in the sealed Pre-M14 interface atlas; pinned counts were updated explicitly (49 World Map channels, 25 integration, 13 write; 2 new Preload methods).
7. Terrain sculpting remains `NOT_IMPLEMENTED` by design; no separate capability was added.

## 6. Git / worktree audit

- Branch/HEAD: `feature/cr07-worldmap-spatial-editing`; code candidate `2b7a185681ab3999b2009eeea5e25199fb7eca81`; final HEAD = that commit + one documentation commit (`docs(cr07): final regression report and acceptance handoff`) touching only `docs/cr07/CR07_FULL_REGRESSION_REPORT.md` and `CR07_FINAL_HANDOFF.md`. Run `git log --oneline 21d2b54..HEAD` for the exact id.
- Commits since `21d2b54` (11 + final docs): `1738135` contract/model/audit · `35aea4f` persistence/service/lifecycle · `60d65f9` IPC/preload/pins · `3aa82f3` draft store · `fb3477b` 2D editor · `7c5abce` 3D engine · `49cc2bd` 3D host integration · `a8fd782` lint cleanup · `b3a773d` real Electron E2E + refused-number revert · `34562e6` docs · `2b7a185` B18 matrix title.
- Diff vs `21d2b54`: 55 files, +8680 / −18, all under spatial/WorldMap/IPC/contract paths. Not touched: FACS, Director Core, Writing Desk, M14 UI, CR-04 B14 files, `map-package.ts`. (The only path matching “m14” is the pinned test `pre-m14-world-map-integration-ipc.native.test.ts`, updated for the two new channels.)
- `integration/cr06c-public-preview` still `21d2b54` and its worktree untouched; no other worktree or sealed branch modified; no remote operation; working tree clean.
- Temporary artifacts only in the worktree’s ignored `.tmp/` (e2e screenshots/results, gate logs, regression logs); nothing on the Windows Desktop root. The native SQLite ABI is currently set to **node** (`pnpm native:node`); run `pnpm native:electron` before launching the real app.
- Reviewers can reproduce: `pnpm native:node && pnpm turbo typecheck lint build --force && pnpm turbo test --force --continue --concurrency=1`; real app: `pnpm native:electron && pnpm turbo build --filter=@hairuibo/desktop && node apps/desktop/tests/world-map-3d/cr07-app-e2e.mjs`.
