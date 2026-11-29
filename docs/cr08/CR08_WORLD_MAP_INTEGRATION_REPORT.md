# CR-08 — WorldMap final integration acceptance report

Executor: Claude Code (Sonnet 5.5). Date: 2026-10-18. Scope: verify that **CR-06c** (public read-only 3D preview), **CR-07** (creative spatial editor) and **CR-04 B14** (portable package 1.1.0) work together without losing WorldMap data. **Nothing was merged or pushed; the authoritative mainline, sealed branches, M14, FACS, Director Core and unrelated business behaviour were not touched.** No feature was reimplemented: CR-08 changed three test files and added documents.

## 1. Verdict

```
CR08_CR06C_REGRESSION=PASS            (qualified — see §5.1: one low-rate intermittent E2E failure of unknown cause is open)
CR08_CR07_REGRESSION=PASS
CR08_CR04_REGRESSION=PASS
CR08_COMBINED_SPATIAL_ROUNDTRIP=PASS
CR08_FULL_MONOREPO_REGRESSION=PASS
CR08_TECHNICAL_ACCEPTANCE=READY_FOR_REVIEW
CR08_MAINLINE_INTEGRATED=NO
```

No product defect was found in the combined behaviour. One defect was found **in test code** (a synchronization race in the existing CR-06c E2E driver) and fixed there without touching any assertion or timeout threshold. One intermittent failure of that driver remains unexplained (§5.1).

## 2. Baseline verification (the commits are not interchangeable)

| Reported baseline                             | Commit                                     | Verified relation                                                                            |
| --------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| CR-06c public preview (integration branch)    | `21d2b54`                                  | ancestor of CR-07 final                                                                      |
| CR-07 spatial editor, final HEAD              | `e4da673538f568fee47ad50bd76262c32e1b0eba` | descendant of `21d2b54`; contains CR-06c and the 12 CR-07 commits                            |
| CR-04 B14 implementation candidate (**code**) | `e21af01`                                  | 6 `feat/test` commits on `e4da673` + the E2E driver commit                                   |
| CR-04 final report HEAD                       | `4f90cbf59e7b60a88ac40626dc3e571489aec6b5` | `e21af01` + **7 documents** under `docs/cr04/` only (`git diff --name-only e21af01 4f90cbf`) |
| **CR-08 code candidate (tested)**             | `ef8da03fbadc2d673d7e4f5b67b465887e9f7f08` | `4f90cbf` + `8f71016` + `ef8da03`; **three test files** differ from `4f90cbf`                |

The history is linear: `21d2b54 → e4da673 → e21af01 → 4f90cbf → 8f71016 → ef8da03`. The three candidates carry **different trees** (`e21af01` `a1be75f`, `4f90cbf` `1f60c22`, `ef8da03` `133dccd`) but the **same product source**: `git diff --name-only e21af01 ef8da03 -- . ':!docs' ':!apps/desktop/tests/world-map-3d'` is empty. The CR-04 worktree (`D:/hairuibo-worktrees/hairuibo-cr04-b14-package`, branch `feature/cr04-b14-worldmap-package-v1.1`) is at `4f90cbf` with a clean status; the CR-07 worktree is at `e4da673`; the CR-06c integration worktree at `21d2b54`; none was modified. CR-08 work happened only in its own worktree `D:/hairuibo-worktrees/hairuibo-cr08-integration` (branch `feature/cr08-world-map-integration-acceptance`, created from `4f90cbf`).

## 3. What was verified

The 14-step scenario of the directive ran in a single real-Electron session, three times in a row on the final candidate (16 recorded steps, 88 real UI actions per run) — see `CR08_COMBINED_E2E_REPORT.md`, which separates real UI operations from setup, fault injection and API read-backs. The exact comparison of what was exported and what arrived (identities, hierarchy, transforms, model reference, terrain history, live and historical Placement, recipes, asset dependencies, work association) is in `CR08_DATA_PRESERVATION_MATRIX.md`. Regression evidence (gates, counts, exit codes, E2E suites) is in `CR08_REGRESSION_REPORT.md`.

| Directive step                                                                               | Result | Evidence                                                                     |
| -------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------- |
| 1 create/open project and WorldMap                                                           | PASS   | setup (API) — the app has no UI for project creation                         |
| 2 create spatial objects in 2D                                                               | PASS   | S01 (UI)                                                                     |
| 3 switch to 3D, move / rotate / resize                                                       | PASS   | S02–S04 (real mouse drags)                                                   |
| 4 save; 2D and 3D show the same state                                                        | PASS   | S04: 2D inspector == 3D result == saved scene                                |
| 5 building / floor / room / furniture hierarchy                                              | PASS   | S05                                                                          |
| 6 terrain history                                                                            | PASS   | setup (API) — no UI creates terrain versions; S06 draws it                   |
| 7 export a 1.1.0 package                                                                     | PASS   | S07 (UI, with and without asset files)                                       |
| 8 import into a separate project                                                             | PASS   | S08 (UI plan dialog)                                                         |
| 9 identities, hierarchy, transforms, terrain history, Placement, recipes, assets, work links | PASS   | S08–S09, matrix                                                              |
| 10 reopen the destination project; imported scene persists                                   | PASS   | S10                                                                          |
| 11 imported scene through 2D and 3D                                                          | PASS   | S10–S11 (pixel analysis in 3D)                                               |
| 12 CR-06c preview lifecycle and WebGL recovery                                               | PASS   | S12 (3 real context losses, tabs, historical selector, project close → gate) |
| 13 genuine 1.0.0 legacy package                                                              | PASS   | S13                                                                          |
| 14 missing dependencies, integrity failures, read-only project, explicit work-link conflict  | PASS   | S14a–S14d                                                                    |

## 4. Requirement matrix

| Requirement                                                                          | Verdict | Evidence                                                                                                |
| ------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------- |
| Verify actual ancestry, branch, HEAD, worktree status and source tree before testing | PASS    | §2                                                                                                      |
| Do not reimplement completed features                                                | PASS    | product diff vs `e21af01` is empty                                                                      |
| No data lost across 2D edit → 3D edit → save → export → import → reopen              | PASS    | matrix (exact equality by structure; recomputed values are exactly the intended ones)                   |
| Real UI operations distinguished from setup and fault injection                      | PASS    | E2E report §1, per-step kind                                                                            |
| CR-06c, CR-07, CR-04 E2E suites on the exact combined candidate                      | PASS    | regression report §2 (10× / 1× / 1×)                                                                    |
| Full monorepo tests and static gates on the exact final candidate HEAD               | PASS    | 78/78 build tasks, prettier clean, 52/52 test tasks, 6557 / 0 failed / 0 skipped, one uninterrupted run |
| No weakened assertion, hidden failure or changed timeout                             | PASS    | §5; the only assertion edit made a check stricter; the driver fix adds a wait and changes no threshold  |
| Genuine defect → reproduce, document, in-scope fix with test, rerun gates            | PASS    | §5.1 (test-code defect); gates rerun after the fix on the final candidate                               |
| No sealed branch modified, no automatic promotion                                    | PASS    | sibling worktrees unchanged (§2); nothing merged or pushed                                              |
| Temporary files only inside the worktree's ignored `.tmp/`, never the Desktop root   | PASS    | `.tmp/cr08/…`; Desktop root checked, no CR-08 file                                                      |

## 5. Findings

### 5.1 Intermittent failure of the existing CR-06c E2E driver

Full account in `CR08_REGRESSION_REPORT.md` §3. Summary: 3 failures in 49 runs of the original driver logic. **Two (layout family)** are caused by a driver race — `BrowserWindow.setSize` returns before the page has the new size and the driver relied on a fixed sleep; proven by the recorded toolbar widths (821/821/821/1087 instead of 521/681/821/1087). Fixed in the CR-08 candidate (the driver now waits for the size the page reports); 0 layout failures in 24 runs afterwards. **One (camera zoom after a fail-closed gate)** is not root-caused: a wheel reached the camera although the session was unverified; four deterministic probes could not reproduce it. It affects only the camera of an already displayed preview, not data. It is listed as an open item for the CR-06c owners and is the reason the CR-06c flag carries a qualification.

### 5.2 Product behaviour confirmed while building the driver

- Project isolation is enforced in Main for scene and terrain reads (1309) and for package commits in read-only projects (1607).
- Importing the older version of a replaced height map creates its own asset (documented CR-04 limitation); the exact bytes and SHA-256 are identical.

## 6. Limitation review

Each limitation supplied with the directive was checked against the behaviour of this candidate. **None blocks acceptance of the current WorldMap scope**; none is claimed as implemented.

| #   | Limitation                                                                                      | Verified fact on this candidate                                                                                                                                                                                                                                                                                                                                          | Blocks current acceptance?                                                                                            | Belongs to                                                                                                                           |
| --- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| L1  | Cross-project asset resolution is limited to exact destination assets or verified package bytes | No project-to-project asset workflow exists. Routes: exact SHA-256 match in the destination / bytes embedded in the package / otherwise `UNAVAILABLE` → blockers, only Cancel (S14a). Corrupted bytes → rejected (1312, S14b).                                                                                                                                           | **No** — fail-closed                                                                                                  | future authorized milestone (a supported cross-project asset workflow)                                                               |
| L2  | Multi-file glTF companion dependencies are not fully tracked                                    | Dependencies are enumerated for terrain sources, version sources, recipes, asset references and model-reference objects, by exact SHA-256. `.gltf` is an accepted asset type but its external `.bin`/texture companions are separate assets and **not** dependencies; `selfContained` describes tracked dependencies only. A single-file GLB is fully carried (S07/S08). | **No** — no model loading exists, so a missing companion cannot yet affect any picture                                | future milestone **together with** model loading; must be resolved before anyone claims a multi-file model package is self-contained |
| L3  | `replacedBackup` is returned through IPC but not saved by the UI                                | On overwrite the UI requires a second confirmation that lists what will be replaced (`spatialObjects`, `terrainVersions`, `workLinks`, S14c), and the IPC result carries a complete 1.1.0 backup (native tests: equals a fresh export, restores the map). The UI discards it; a user who wants a copy exports the map first with the same panel.                         | **No**, with the highest follow-up priority: the overwrite is destructive and the safety net is invisible to the user | future milestone (“save a backup file before overwriting”)                                                                           |
| L4  | GLB / glTF model loading is not implemented (primitive fallback supported)                      | Objects that reference a model render as their fallback primitive (imported furniture drawn as a magenta box in 3D, S11); the reference (asset, SHA-256, fallback shape) survives export/import (matrix §1).                                                                                                                                                             | **No**                                                                                                                | future milestone                                                                                                                     |

Additional limitations inherited from CR-04 and unchanged (see its final report §5): size ceilings for packages with bytes (64 MiB per asset, 256 MiB JSON), older asset versions arrive as their own assets, a 1.1.0 package is rejected by a 1.0.x-only build (by design), a legacy overwrite leaves the target's scene and work link, work links match by story id.

## 7. Git and worktree audit

- Branch `feature/cr08-world-map-integration-acceptance`; code candidate `ef8da03`; documents in the following docs-only commit (see the handoff for its id and the verification that it adds nothing but `docs/cr08/`).
- Working tree clean at the code candidate before and after the gate sequence and after the final E2E sequence (`git status --porcelain` = 0 entries).
- Temporary files: `.tmp/cr08/` (E2E artifacts, gate logs, diagnostic copies, discarded runs), `.tmp/cr04`, `.tmp/cr07`, `.tmp/cr06c-complete`, `.tmp/m09/artifacts` — all inside the worktree's git-ignored `.tmp/`. Nothing in the Windows Desktop root.
- The native SQLite ABI is currently **electron** (the last step was the real-app suites). Run `pnpm native:node` before the unit tests.
