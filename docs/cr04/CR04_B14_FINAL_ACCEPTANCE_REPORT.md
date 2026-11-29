# CR-04 B14 — final acceptance report (portable World Map package 1.1.0)

Branch `feature/cr04-b14-worldmap-package-v1.1`, worktree `D:/hairuibo-worktrees/hairuibo-cr04-b14-package`, based on the verified CR-07 final candidate `e4da673538f568fee47ad50bd76262c32e1b0eba`. **Nothing merged, nothing pushed.** Ready for independent review.

## 1. Completion flags

```
CR04_B14_V1_1_EXPORT=PASS
CR04_B14_V1_0_IMPORT_COMPATIBILITY=PASS
CR04_B14_SPATIAL_OBJECT_ROUNDTRIP=PASS
CR04_B14_TERRAIN_HISTORY_AND_PLACEMENT=PASS
CR04_B14_ASSET_INTEGRITY=PASS
CR04_B14_WORK_CONFLICT_RESOLUTION=PASS
CR04_B14_REAL_APP_E2E=PASS
CR04_B14_FULL_MONOREPO_REGRESSION=PASS
CR04_B14_TECHNICAL_ACCEPTANCE=READY_FOR_REVIEW
CR04_B14_MAINLINE_INTEGRATED=NO
```

Supporting facts: regression 6557 tests / 0 failed / 0 skipped, exit 0, 78/78 build gates, prettier clean (`CR04_B14_REGRESSION_REPORT.md`); package E2E 13 steps / 62 UI actions plus CR-07 (20 / 150) and CR-06c (28, one intermittent first-run failure disclosed) regressions (`CR04_B14_ELECTRON_E2E_REPORT.md`).

## 2. What changed (the defect and its closure)

The acknowledged risk — a portable map package silently omitting spatial objects — is closed, and so are the sibling losses found by the audit (terrain version history with exact pinned AssetVersions, SamplingRecipes and Placement snapshots, the live terrain Placement, the work association, exact asset identity, and a non-lossless `replacedBackup`). Every newly exported package is `1.1.0`; `1.0.0` stays importable and is interpreted by its actual contents; `1.1.0` is never downgraded and an older build rejects it instead of dropping data.

## 3. Requirement matrix

| Requirement                                                                                                          | Verdict | Evidence                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Always-1.1.0 export, complete and deterministic                                                                      | PASS    | service tests A; spec; E2E P01                                                                                                                                                                                                     |
| Legacy 1.0.0 import compatibility, no invented data                                                                  | PASS    | pinned 69 + 27 tests, genuine original-exporter fixture (SHA pinned), E2E P07                                                                                                                                                      |
| Spatial objects: identity-by-structure, hierarchy, transforms, geometry, model reference                             | PASS    | exact equality in native tests; 4 repeated cycles bit-identical, no duplicates; lifecycle; E2E P02–P04                                                                                                                             |
| Terrain history, exact sources, recipes (id recomputed, parameters stable), Placement snapshots, historical recovery | PASS    | native tests E; asset-core per-version historical-view comparison; E2E P03                                                                                                                                                         |
| Asset dependencies by exact SHA-256; bytes verified; missing/corrupted rejected; never self-contained without bytes  | PASS    | native tests F; asset-core real-file tests; E2E P05/P06; `CR04_B14_ASSET_DEPENDENCY_REPORT.md`. One directive case is **not possible**: assets "in another project through the supported asset workflow" (no such workflow exists) |
| Explicit work conflict resolution                                                                                    | PASS    | native tests G (5 cases), panel tests, E2E P02/P08; IPC validation                                                                                                                                                                 |
| `replacedBackup` lossless (absent / empty / payload), restorable                                                     | PASS    | native tests H                                                                                                                                                                                                                     |
| Cross-project import, id remapping, project isolation, read-only protection                                          | PASS    | native tests C/J, handler tests (commit is a write channel), E2E P09                                                                                                                                                               |
| Atomic failure (no partial rows or files)                                                                            | PASS    | native tests C/J; asset-core cleanup test                                                                                                                                                                                          |
| Clone / project import / backup-restore intact                                                                       | PASS    | `cr04-b14-package-lifecycle.native.test.ts` (4) + CR-07 lifecycle (5)                                                                                                                                                              |
| Real Electron: export, import, 2D/3D, save, reopen, missing dependency, conflicts                                    | PASS    | E2E report                                                                                                                                                                                                                         |
| CR-06c preview and CR-07 editing not broken                                                                          | PASS    | bundle audit, CR-06c E2E (28, rerun), CR-07 E2E (20/150), all suites                                                                                                                                                               |

No requirement is PARTIAL or BLOCKED.

## 4. Commits (`git log --oneline e4da673..HEAD`)

```
2b74ae4 feat(cr04-b14): package 1.1.0 contract - sections, specs and version-specific validator
55b6f94 feat(cr04-b14): package 1.1.0 export and import services
b168b95 feat(cr04-b14): asset seam, app service and IPC contract for 1.1.0 packages
0c508a6 feat(cr04-b14): desktop wiring and UI for 1.1.0 packages
700bd72 test(cr04-b14): genuine 1.0.0 fixture from the original exporter and lifecycle coverage
3723c22 test(cr04-b14): historical terrain views of the imported map match the source
e21af01 test(cr04-b14): real Electron E2E for the portable package flow          <- code candidate (gates run here)
<docs>  docs(cr04-b14): audit, spec, asset, compatibility, E2E, regression and acceptance reports
```

`git diff --stat e4da673 HEAD` before the docs commit: 39 files, +7619 / −270. Scope: shared-types, world-map-core, database (services, test helpers, fixture), asset-core, ipc-contracts, desktop main IPC + renderer world-map panel/store/fake + E2E driver. **Not touched:** FACS, Director Core, Writing Desk behaviour, M14, the CR-07 editor and 3D engine, the CR-06c preview, any database migration, any sealed branch.

## 5. Unresolved limitations and risks (explicit)

1. **No cross-project asset workflow** exists, so "exact asset in another project" is not a resolution route; only existing exact assets in the target or bytes in the package satisfy a dependency (asset report §2).
2. **Size ceilings** for packages with bytes: 64 MiB per asset, 256 MiB JSON per package; larger content can only be transferred without bytes (then it needs the exact assets at the destination).
3. **Older asset versions arrive as their own assets** (exact bytes, not the same asset's version lineage).
4. **Multi-file glTF** companions are separate assets and are not tracked as package dependencies.
5. **A 1.1.0 package cannot be opened by a 1.0.x-only build** (fail-closed by design).
6. **Legacy overwrite** leaves the target's scene and work link and removes the replaced terrain's history (kept in the returned backup).
7. **The UI does not save `replacedBackup` to a file** (pre-existing UI scope); the IPC result carries it losslessly.
8. **One intermittent failure** of an existing CR-06c E2E layout assertion (page scroll offset) on one run; the identical rerun passed. Not attributed to this task, **not root-caused** (E2E report §3).
9. The 1.0.0 rendering helper `toLegacyPackage` is test-only; the genuine fixture is one seeded map (not an exhaustive corpus of old files).
10. Work links are matched by story id; a story with the same id in an unrelated project would be treated as "the same work" (ids are UUIDs; the plan always shows the title and the user can pick another work).

## 6. Git / worktree audit

- Working tree clean at the code candidate and at the docs commit; `git diff --name-only e21af01 HEAD` lists only `docs/cr04/*.md`.
- Temporary artifacts (E2E screenshots/results, gate logs, native test directories) live under the worktree's ignored `.tmp/`; nothing on the Windows Desktop root. The native SQLite ABI is currently **node** (`pnpm native:node`); run `pnpm native:electron` before launching the real app.
- The CR-07 worktree and all historical branches are unmodified; the genuine legacy fixture was generated without modifying them (the old exporter source was read from git history into a throw-away test file that was deleted).
- Reproduce: `pnpm native:node && pnpm turbo typecheck lint build --force && pnpm turbo test --force --continue --concurrency=1`; real app: `pnpm native:electron && pnpm turbo build --filter=@hairuibo/desktop && node apps/desktop/tests/world-map-3d/cr04-app-e2e.mjs`.

## 7. Reports (all under `docs/cr04/`)

1 `CR04_B14_ARCHITECTURE_AUDIT.md` · 2 `CR04_B14_PACKAGE_V1_1_SPEC.md` · 3 `CR04_B14_ASSET_DEPENDENCY_REPORT.md` · 4 `CR04_B14_COMPATIBILITY_AND_REMAP_REPORT.md` · 5 `CR04_B14_ELECTRON_E2E_REPORT.md` · 6 `CR04_B14_REGRESSION_REPORT.md` · 7 this report.
