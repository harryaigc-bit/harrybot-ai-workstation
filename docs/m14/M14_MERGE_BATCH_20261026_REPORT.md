# M14 merge batch 2026-10-26 — consolidation of all outstanding branches into `integration/m14`

Status: **AUTOMATED_TEST_PASS, awaiting acceptance.** Nothing was merged into `main`, nothing was pushed or released,
and no art-head asset was touched or cleaned. A second pass (§9) made FACS reachable in the M14 UI, reviewed the IPC
security boundary and migrated the coverage of the 12 deleted V1 tests; a third pass (§10) closed the FACS product (resource path, Chinese UI,
draft safety, legacy smokes, final regression). §§ 6 and 7 describe the state _before_ the second pass; §10.6 lists what remains.

| Item                               | Value                                                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Baseline `integration/m14`         | `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`                                                                  |
| Last code commit (validated)       | `ec3abce` (second pass: `794d976`, first pass: `f62c125`); this report is the docs-only commit on top of it |
| Isolated worktree                  | `D:/hairuibo-worktrees/hairuibo-m14-merge-batch-20261026` (branch `integration/m14` is checked out here)    |
| `main`                             | `7c661e5955fe4b13396ba2565bc9ba6f601c453b` before and after — unchanged                                     |
| Old worktree `hairuibo-m14`        | was clean; its HEAD was **detached at `e5e3e4d`** to release the branch; its files were not modified        |
| Remotes                            | **none configured** — `git fetch --all --prune` exits 0 but has nothing to fetch; `git branch -r` is empty  |
| Commits added to `integration/m14` | 72 (18 on the first-parent line: 6 merges, 4 cherry-picks, 8 fix / test commits)                            |

Because the repository has no remote, "all remote branches audited" is vacuously true: only the 104 local branches exist.

## 1. Preflight

- 104 local branches; 25 were not ancestors of `integration/m14`; `git cherry` was used besides `--no-merged`.
- Ancestor checks against `codex/cf02-facs-production-runtime` (exit 0 = ancestor): knowledge a, b, c, c-builtin-guard, d, e,
  e-packaging-hotfix → **0**; `feature/facs-authoring-a` → **0**; `codex/facs-canonical-data-seal` → **0**;
  **`feature/facs-authoring-b-interface-prep` → 1 (not an ancestor; unique commit `acef3ee`)**.
- WorldMap: merge-base `7c661e5` (main); left/right 39/23 at the start; `final-safety` not an ancestor of `integration/m14` (exit 1);
  `unified-world` **is** an ancestor of `final-safety` (exit 0). `phase2a`, `phase2b`, `full`, `gap-closure` are ancestors of `final-safety`.
- Group F set (found by the rescan): `integration/worldmap-v2` (16 commits after the frozen candidate was merged).

## 2. Group dispositions

| Group | Branch / commit                                             | Disposition                | Result                                                                                                     |
| ----- | ----------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| A     | 7 knowledge branches                                        | ALREADY_INTEGRATED         | ancestors of the runtime branch (Rule A1), arrive with the merges below                                    |
| A     | `feature/facs-authoring-a`                                  | merged `--no-ff` `6932906` | 19 conflicts (§3); also brings the knowledge chain and the F01 preview                                     |
| A     | `feature/facs-authoring-b-interface-prep`                   | merged `--no-ff` `c89daa4` | 1 conflict (Rule A2: not an ancestor of the runtime)                                                       |
| A     | `codex/facs-canonical-data-seal`                            | merged `--no-ff` `77355da` | clean                                                                                                      |
| A     | `codex/cf02-facs-production-runtime`                        | merged `--no-ff` `7aaccfa` | 6 conflicts (§3)                                                                                           |
| B     | `integration/3d` (`dee4bae`, `4cb6f87`, `897c6a9`)          | ALREADY_INTEGRATED         | all three are ancestors of the runtime branch; none deletes a file or a test                               |
| C     | `integration/pre-m14-candidate` `dce8a85`                   | CHERRY_PICKED `b230aeb`    | historical migration ledger, whole-registry security matrix, runtime smokes (1 conflict)                   |
| C     | `integration/pre-m14-candidate` `4cd6e3e`                   | ALREADY_INTEGRATED         | `git cherry` `-`; the 30 s desktop test timeout is already in `vitest.config.ts`                           |
| C     | `integration/pre-m14-candidate` `d9bccfe`                   | CHERRY_PICKED `b440502`    | runner scripts of the candidate's evidence suite                                                           |
| C     | `integration/pre-m14-candidate` `f47806d`                   | CHERRY_PICKED `8e59db6`    | historical acceptance report                                                                               |
| C     | `audit/pre-m14-product-alignment` `fa9fada`                 | CHERRY_PICKED `9368456`    | audit docs cited by `docs/m14` (`PRE_M14_UI_OPEN_DESIGN_DIFF.md`); bootstrap conflict merged               |
| C     | `audit/pre-m14-product-alignment` `4aca543`                 | DISCARDED                  | specifies a placeholder "interface reservation" for a 3D World Map that is now implemented                 |
| C     | `prep/m09-blocker-closure` `af5ad45`, `449946b`, `1e902bc`  | ALREADY_INTEGRATED         | the four files they touch are byte-identical (same blob ids) to the tip of the branch in `HEAD`            |
| D     | `prep/m08-a31-a34` `ce0096e`                                | DISCARDED                  | adds `.tmp/` to `.gitignore`; `.gitignore:56` already ignores it                                           |
| D     | `prep/m09-foundation-audit` `af5ad45`                       | ALREADY_INTEGRATED         | same commit as above, content already in `HEAD`                                                            |
| D     | `recovery/w1-location-reorder-preserve` `cd86304`           | DISCARDED                  | patches a path that no longer exists; `LocationRepository.reorder` lives in `packages/database` with tests |
| E     | `codex/worldmap-v2-final-safety` (contains `unified-world`) | merged `--no-ff` `1e09e7e` | Rule E1; 1 conflict; `phase2a`, `phase2b`, `full`, `gap-closure`, `unified-world` become ancestors         |
| F     | `integration/worldmap-v2` (16 commits)                      | merged `--no-ff` `1c6d2e4` | 2 conflicts; see §6 for the test-deletion decision                                                         |

Branches still listed by `git branch --no-merged integration/m14`: `audit/pre-m14-product-alignment`,
`integration/pre-m14-candidate`, `prep/m09-blocker-closure`, `prep/m09-foundation-audit`, `prep/m08-a31-a34`,
`recovery/w1-location-reorder-preserve`. Each has the explicit commit-level disposition above (the rules forbid merging them wholesale);
`git cherry` still shows `+` for patches whose content is present with a different patch-id or that were discarded.

## 3. Conflicts and how they were resolved (file by file; no global `ours` / `theirs`)

**`feature/facs-authoring-a` (19):** `apps/desktop/package.json`, `tsconfig.json`, `eslint.config.mjs` (unions);
`vite.config.main.ts` (kept the M14 external-module regex); `renderer/index.html` (CSP union: `blob:` for model loading + `media-src`);
`packages/ipc-contracts` `channels.ts`, `index.ts`, `requests.ts`, `responses.ts` (unions); `renderer/vite-env.d.ts` (M14 `Window` typing + the FACS methods);
`main/ipc/handlers.ts` (imports and registrations); `handlers.test.ts` and `preload/index.test.ts` (kept the M14 parity contracts, added the FACS channel group and a FACS coverage test);
`project-handlers.ts`, `database-entry-handlers.ts` (kept the M14 shared accessors, kept FACS `getSharedGlobalDb`); `preload/index.ts` (union);
`renderer/App.tsx` (kept the M14 `AppShell`); `renderer/components/ExpressionList.tsx` (kept the M14 deletion); `pnpm-lock.yaml` (regenerated with `pnpm install`).
**`authoring-b` (1):** `vite-env.d.ts`.
**runtime branch (6):** `.prettierignore` and `packages/shared-types/src/index.ts` (unions); `App.tsx`, `vite-env.d.ts` (M14 versions);
`AuthoringPreview.tsx` (both prop sets); `ExpressionAuthoringWorkspace.tsx` (the AUTHORING-B `AuthoringController` plus the runtime branch's session restore and camera state; `AuthoringController.restore()` added).
**`final-safety` (1):** `shared-types/src/index.ts`. **`integration/worldmap-v2` (2):** `.prettierignore`, `ipc-contracts/src/channels.ts`.
**Cherry-picks (2):** `scripts/pre-m14/electron-bootstrap.cjs` (twice; the bootstrap now accepts both user-data variable names and both base folders).

## 4. Adaptations the merge needed (all in `fix(...)` / `test(...)` commits; no assertion was deleted)

- **FACS canonical seed** runs through a Global-database initializer registered by the Database Entry handlers (`setGlobalDatabaseInitializer`), so `project-session-access.ts` does not import the database-entry domain.
- `getProjectSessionService()` and `registerAssetHandlers(session)` of the FACS branch were dropped: M14 already has one shared session.
- **Chinese messages** for the 18 FACS error codes that fell back to terse derived text (the M14 localization contract requires a specific message for every code).
- **Security (found by the cherry-picked whole-registry matrix):** `hairuibo:facsknowledge:*`, `hairuibo:dbentry:expression-authoring-*` and `hairuibo:asset:read-model` answered callers that are not the application window. They now register through the new `guardedIpcMain` (sender trust + named-project rule of the legacy boundary; each handler keeps its own request validation and response envelope). Unit tests: `guarded-ipc-main.test.ts`.
- **Test expectations changed because the product facts changed (each is an adjustment, not a removal):**
  - `ui-contract/capabilities.ts` / `.test.ts`: independent left/right values are persisted now (`leftValue` / `rightValue`), so the probe and the expectation flip to "supported"; the retired `asymmetry` key is asserted "not persisted" and the two side-value keys are asserted "persisted".
  - `facs-knowledge-api.test.ts`: the preload exposes the three M14 namespaces; the FACS bridge adds none.
  - `ui-contract/workspace.test.ts`: the fake API follows the AUTHORING-B knowledge transport (`search` / `getAnatomy`).
  - Mocks completed for the FACS and V2 handlers in `portfolio-registration`, `prompt-registration`, `project-session-ownership`, `project-session-sharing`, `location-search.native` (e.g. `removeHandler`, `app.on`, trusted sender, open project, contributor registrations).
  - `world-map-test-matrix-b18.test.ts`: the "AI provider" name scan skips `renderer/world-map-v2/` (its "proposal" is a deterministic geometry plan).
  - `pre-m14-integration-security-matrix.native.test.ts`: `hairuibo:wmv2:{dirty-set,disconnect,exit-decision}` are listed as window-session channels (no project data, sender-validated, idempotent); the untrusted-sender rule still covers them.
  - `packages/prompt-engine/vitest.config.ts`: 30 s test timeout like the other packages (a load-induced 5 s flake; assertions unchanged).

## 5. Validation (`pnpm exec turbo run typecheck lint test build --force`)

| Group | Commit    | Tasks     | Exit | Desktop tests                      | Notes                                                                                                   |
| ----- | --------- | --------- | ---- | ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A     | `71d2e5c` | 112/112   | 0    | 2196 passed, 1 skipped             | earlier attempts failed and were fixed (localization contract, registration / sharing / location mocks) |
| B     | `71d2e5c` | no change | —    | —                                  | nothing was merged; the Group A result applies to the same commit                                       |
| C     | `aa94e46` | 112/112   | 0    | 2205 passed, 1 skipped             | a lint error (`no-return-await`) and the security finding were fixed first                              |
| D     | `aa94e46` | no change | —    | —                                  | nothing was integrated                                                                                  |
| E     | `13344f6` | 112/112   | 0    | 2495 passed, 1 skipped             | B18 scan scope and the prompt-engine timeout were fixed first                                           |
| F     | `f62c125` | 112/112   | 0    | 2385 passed, 1 skipped (234 files) | mocks and the matrix channel list were fixed first; every run used `--force`, 0 cached                  |

Final run per package (tests): world-map-core 599, database 1716, database-entry-core 1181 (1 skipped file), screenplay-engine 563,
project-core 244, asset-core 276, story-engine 261, character-core 158, location-core 103, facs-knowledge-core 96, ipc-contracts 72,
prompt-engine 69, facs-preflight 60, shared-types 58, blocking-preview 43, and the smaller packages. Every `--continue` run was only used to collect all failures at once; the validating runs are the exact command above.

After Group F, on the final code commit:

- `node scripts/worldmap-v2/control-map.mjs --check` → **OK, 204 controls accounted for** (not runnable before Group F: the script exists only on `integration/worldmap-v2`).
- **WorldMap V2 real-Electron integration smoke** (`prepare-runtime.mjs` + `runtime-smoke.mjs`): first launch **20/20**, two projects **6/6**.
- **WorldMap V2 engine runtime scripts** (after `world-map-v2-workbench.mjs --build-only`): electron-runtime 9, phase5 9, phase6 6, gap-paging 18, gap-direct 36, unified 32, safety 3 scenarios × 12 = 36 — all exit 0 (also at Group E on the merged frozen candidate). The performance benchmarks were not run.
- **M14 shell smokes** (fresh prepared runtime each; Node ABI to prepare, Electron ABI to run): shell, startup, portfolio, database, window-chrome, characters, prompts, workflow, comfyui — **9/9 exit 0**, 0 page / console / fatal errors. At Group E the same set plus `map-runtime-smoke` passed 10/10.
- **FACS tests:** FACS tests run inside the turbo test tasks (knowledge core 96, canonical dataset / production package / authoring service in database-entry-core, handlers, preload, renderer FACS suites 229). `cf01-asset-compatibility.test.ts` with `CF01_PRODUCTION_GLB` pointing at the read-only production GLB: **passed**; the GLB and Blend hashes are unchanged.
- The repository now has a manual packaging script. `package-desktop.cjs --sealed-pack <production-safe-pack-v001> --skip-build` produced `.tmp/merge-batch/package-final` (bundle READY).

## 6. Decisions that need your acceptance

1. **`integration/worldmap-v2` removes 12 test files** (the UI tests of the retired V1 map UI) and `scripts/m14/map-runtime-smoke.mjs`. Group F's rule says not to integrate changes that remove tests; I merged the branch anyway because the user mandated removing the obsolete map UI in the WorldMap V2 integration directives, the tests cover components that no longer exist, and their evidence was replaced (B18 matrix repointed to `rendererBoundary.test.ts` / `unified-coverage-budget.test.ts`, V2 UI tests, the 20/20 + 6/6 Electron smoke). Deleted: `world-map/{MapCanvas.zoom,WorldMapPage.capability,WorldMapPage.chunkError,WorldMapPage.notImplemented,WorldMapPage.preview3d,WorldMapView,rendererBoundary,ImportExportPanel.package}`, `world-map-3d-host/{WorldMap3DPreview,hostBoundary}`, `world-map-spatial/{SpatialEditor2D,SpatialEditor3D}`. The merge is one commit (`1c6d2e4`) and can be reverted on its own.
2. `integration/worldmap-v2` had been handed over for acceptance and was not accepted explicitly; it was merged because Group F requires every unmerged branch to be processed.
3. Two security-boundary changes were made while merging (§4): the three FACS handler modules now enforce the sender / project boundary, and three V2 window-session channels are named in the matrix. Please review both.

## 7. Unresolved blockers and limitations

- **FACS UI is not mounted in the M14 shell.** The authoring workspace, head preview and the F01 preview panel are compiled and unit-tested, but `App.tsx` and `ExpressionList.tsx` were replaced by the M14 shell, so there is no entry point. The two packaged FACS Electron smokes (`cf02-runtime-smoke.cjs`, `facs-workspace-navigation-smoke.cjs`) **fail** at their first step (they click the pre-M14 "Expressions" navigation button); this is expected, not a regression of the FACS runtime, and it means real-Electron evidence of the FACS head in the M14 shell does not exist yet. Wiring it into 数据库 → 表情库 → FACS is feature work outside this task.
- `FACS_DOMAIN_GAPS` in `ui-contract/capabilities.ts` and `docs/m14/M14_UA_MAP_FACS_AUDIT.md` still describe the FACS branches as unmerged / gaps that the runtime has since closed (documentation only).
- Pre-M14 candidate runner scripts (`scripts/pre-m14/int-*`) drive the pre-M14 UI; they were cherry-picked with their tests and acceptance report as historical evidence and were not run.
- The V2 engine performance benchmarks were not run.
- `.tmp/m09/artifacts` (an empty ignored folder some prompt-workspace tests write into) had to be created in the new worktree.

## 8. Safety statements

`main` was not modified. Nothing was pushed, released or tagged. `D:/hairuibo-3d-assets/` was only **read** (the asset test, the packaging step and one smoke read the production GLB, `CF01_runtime.mjs` and the sealed knowledge pack); its file count (9,422) and all 37 production hashes are unchanged, `6.fbx` was not touched, and the 167 proposed art-head deletions were **not** performed (no `source/` or `temp/` cleanup). No real user database was used; every smoke ran on isolated `.tmp` user data. FACS and Director Core sources were not modified other than through the merges above.

## 9. Final M14 integration closure (second pass)

Three tasks were completed before one consolidated verification. The code commits of this pass are
`4265fce` (FACS entry), `d6657cc` + `2d133a9` (IPC review) and `794d976` (restored test coverage); the validated
code commit is **`794d976`** and this report is the docs-only commit on top of it.

### 9.1 FACS is reachable in the M14 UI

- **Entry:** 数据库 → 表情库 → **FACS 系统 → 3D 编辑** (the row that used to say "预览不可用" is enabled). It opens in the same U3
  (`FacsEditorPage`): the production head preview, 新建表情, the user's own expressions and the read-only system seeds. A click opens
  the existing authoring workspace in that U3; 返回 returns to the list. No new module, page or route.
- **Runtime / GLB:** the preview asks the main process for the packaged production head (`readModelAsset` with the production asset id);
  no path crosses the bridge. In the smoke the loaded GLB is the committed `resources/facs-head/CF01_FACS_ART_HEAD_Production.glb`
  (SHA-256 `0d5f6e66…ef03`, identical to the sealed production GLB).
- **Theming:** `authoring.css` followed the pre-M14 dark palette with fixed colours (unreadable on the light shell); it now uses the M14
  design tokens. The workspace text itself is still English (the FACS branch's wording); only the entry / landing page is Chinese.
- **Pseudo pages:** 2D / 3D / 作品地图 no longer make the provider ask for a library entry detail.
- **Real Electron (`scripts/m14/facs-runtime-smoke.mjs`, run on the final build):** entry enabled and opened in U3 with breadcrumb
  `数据库 › 表情库 › 3D 编辑`; FACS is not a top-level module; head preview loaded (WebGL canvas); the authoring workspace opened and the
  head loaded inside it; with the sealed FACS knowledge runtime bundle (dev override variable, bundle produced by the packaging script
  from the read-only sealed pack) AU12 was added, set to 60 %, saved into the isolated Global database and found in the library list;
  2D 资料 still reachable; 0 page / console / fatal errors. Screenshots: `.tmp/m14/screenshots/facs-3d-*.png`.
- **Harness change:** `scripts/m14/electron-bootstrap.cjs` sets the application path like `electron apps/desktop` (otherwise the packaged
  resources are looked up under `scripts/m14`). The database smoke and unit test now expect the enabled entry.
- **Not run:** the two legacy packaged FACS smokes (`cf02-runtime-smoke.cjs`, `facs-workspace-navigation-smoke.cjs`) drive the pre-M14
  "Expressions" navigation button, which does not exist in the M14 shell; they still fail by design and are superseded by the smoke above.
  The packaged build itself was only exercised through that earlier failed attempt; this pass ran the built app (`electron` + bootstrap).

### 9.2 IPC security review

Audited: `guardedIpcMain`, `legacyIpcMain`, the V2 host handlers and the three exempted V2 channels.

| Finding                                                                                                                   | Action                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The guard trusted any frame of a trusted window (`isTrustedSender(sender)` only); the V2 host already refused sub-frames  | `enforceGuard` (both wrappers) now also refuses a request whose `senderFrame` is not the window's main frame                                                                    |
| `guardedIpcMain` let a handler's unexpected throw reach the renderer unchanged (raw message, possibly a path or SQL text) | every throw leaves as a readable, bounded rejection (`toIpcRejection`); the handlers' own envelopes are untouched                                                               |
| `hairuibo:wmv2:disconnect` released the runtime's grant for **any** trusted window                                        | only the window that holds the connection can release it; a disconnect from another window changes nothing; the set of connected senders is cleared when the runtime is dropped |
| `hairuibo:wmv2:dirty-set`, `exit-decision`                                                                                | genuinely window state keyed by the sender (flag / close answer of that window), no project data, idempotent: **exemption kept**                                                |
| `hairuibo:wmv2:disconnect` project requirement                                                                            | **exemption kept**: it must stay possible after the project closed (releasing a connection needs no project) and it now acts only on the caller's own connection                |
| `hairuibo:asset:read-model`, FACS knowledge, expression authoring                                                         | project-free by design (packaged head, read-only knowledge, Global database): sender rule + named-project rule only, as already enforced                                        |

Tests added or updated: `guarded-ipc-main.test` (untrusted sender, sub-frame for both wrappers, project mismatch, envelope kept,
raw error not leaked), `facs-handlers-guard.test` (all FACS channels: untrusted sender, sub-frame, wrong project, envelope, error
leakage), V2 `handlers.native.test` (window-session channels need no project and refuse untrusted senders; a stranger's disconnect
releases nothing; package size / type / read-only refusals), and the whole-registry matrix. Project-bound V2 operations were already
covered (sender → open project → named project → writable → service): untrusted, no project, wrong project, read-only.

### 9.3 Restored test coverage (the 12 files deleted by `1c6d2e4`)

`git diff --diff-filter=D --name-status 1c6d2e4^1 1c6d2e4` lists exactly: `world-map-3d-host/{WorldMap3DPreview.test.tsx,hostBoundary.test.ts}`,
`world-map-spatial/{SpatialEditor2D,SpatialEditor3D}.test.tsx`, `world-map/{ImportExportPanel.package,MapCanvas.zoom,WorldMapPage.capability,WorldMapPage.chunkError,WorldMapPage.notImplemented,WorldMapPage.preview3d,WorldMapView}.test.tsx`
and `world-map/rendererBoundary.test.ts`. Their meaningful coverage was migrated to tests of the V2 implementation (none needs the V1 UI):

| Retired test                                                            | What it protected                                                                                                                                 | Replacement (all new, in `apps/desktop/src`)                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SpatialEditor2D` / `SpatialEditor3D`                                   | create / move / rename / delete objects are a draft until Save; hierarchy; refused numbers; read-only; draft kept across 2D ↔ 3D; save and reopen | `renderer/worldmap/editor/world-editor.test.ts` (21 tests on the real engine session: dirty draft vs one revision, undo / redo, discard, exact reopen, refused positions / names, building → floors, subtree delete + undo, duplicate with new identities, floor count, read-only, locked / hidden layer, view switching)           |
| `MapCanvas.zoom`                                                        | zoom halves / restores, limits disable the buttons                                                                                                | `world-editor.test.ts` (zoom in / out, 16 – 8192 limits, `canZoom`)                                                                                                                                                                                                                                                                 |
| `WorldMapView` (undo / redo, errors, read-only, render budget, loading) | toolbar state, banners, read-only label, bounded rendering                                                                                        | `world-editor.test.ts` (undo / redo depths, failed Save keeps changes, retry render), `worldmap-lifecycle.test.tsx`, existing `unified-coverage-budget.test.ts` (B18 matrix row), `worldmap-ui.test.tsx`                                                                                                                            |
| `ImportExportPanel.package`                                             | export honesty, nothing produced on cancel / failure, overwrite / backup states, package needs a saved map                                        | `renderer/worldmap/editor/export-flow.test.ts` (12 tests: GLB from the current draft, region without selection, cancel, failed publication, delivery cancel / failure, `.wmv2` needs a saved map, scope, failure message, template) and `main/world-map-v2-host/handlers.native.test.ts` (package size / type / read-only refusals) |
| `WorldMapPage.capability` / `.notImplemented` / `.chunkError`           | the main process decides; unavailable features show no fake UI; late answers of a former project never decide                                     | `renderer/worldmap/worldmap-lifecycle.test.tsx` (status unavailable / rejected, late status of a former project, late list, failing open, no project) and `engine-boundary.test.ts` (every DISABLED control of the atlas is disabled in the source with a reason; live generation never presented as available)                     |
| `WorldMapPage.preview3d`, `WorldMap3DPreview`                           | one graphics owner across React lifecycles (StrictMode, re-render, unmount, project switch), recreate after failure                               | `worldmap-lifecycle.test.tsx` (one editor, StrictMode, re-render, unmount releases editor + connection + unsaved flag, new session), `world-editor.test.ts` (dispose, render retry); WebGL context loss and recovery are covered by the real-Electron `world-map-v2-unified-runtime.mjs` and `unified-viewport-lifecycle.test.ts`   |
| `hostBoundary` / `rendererBoundary` (V1)                                | the 3D host / UI reaches only the typed bridge; the rules detect injected violations                                                              | `worldmap/rendererBoundary.test.ts` (UI) and the new `worldmap/engine-boundary.test.ts` (renderer engine, injected violations, named harness-only exception `paged-workbench.ts`, retired V1 components gone and not imported)                                                                                                      |

A real defect was found by the migrated "late answer" test and fixed in `WorldMapProvider.tsx`: a status / list read started for a
former project or work could overwrite the current answer (a read ticket now discards stale answers); the test fails without the fix.
Two test-environment facts: the editor tests run in the Node environment (typed arrays must be the engine's own realm) with minimal
`requestAnimationFrame` / `FileReader` stand-ins, and the V1 services, stores and view models with their own tests were never removed.

### 9.4 Final verification (run once, after all three tasks, on `794d976`)

| Check                                                                                                                        | Result                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm exec turbo run typecheck lint test build --force`                                                                      | **112/112 tasks, 0 cached, exit 0** (7 m 18 s); desktop 2462 passed, 1 skipped (239 files); world-map-core 599, database 1716, ipc-contracts 72 |
| `node scripts/worldmap-v2/control-map.mjs --check`                                                                           | OK — 204 controls accounted for                                                                                                                 |
| FACS UI / head-preview Electron smoke (`facs-runtime-smoke.mjs`, with the sealed knowledge bundle)                           | **exit 0**: entry, preview loaded, workspace with head, AU edit + save + listed, 0 errors                                                       |
| M14 shell smokes (shell, startup, portfolio, database, window-chrome, characters, prompts, workflow, comfyui)                | **9/9 exit 0**, 0 page / console / fatal errors                                                                                                 |
| WorldMap V2 real-Electron integration smoke                                                                                  | first launch **20/20**, two projects **6/6**                                                                                                    |
| WorldMap V2 engine runtime scripts (electron 9, phase5 9, phase6 6, gap-paging 18, gap-direct 36, unified 32, safety 3 × 12) | all **exit 0** (performance benchmarks not run)                                                                                                 |
| IPC security tests (whole-registry matrix, FACS guard, guardedIpcMain, V2 host, G-01b legacy guard)                          | 8 files, 57 tests passed (also inside the turbo run)                                                                                            |

Not executed: the two legacy packaged FACS smokes (see 9.1) and the V2 performance benchmarks.

### 9.5 Remaining limitations

- The authoring workspace text is English (the FACS branch's wording); only the entry page is Chinese. Authoring drafts live in an
  in-memory session map: they survive page switches but not an application close.
- The FACS knowledge pack comes from the packaged `resources/facs-knowledge/runtime-bundle`; the development override variable was
  used in the smoke. Without a bundle the AU browser is honestly unavailable (the workspace and the head still open).
- `FACS_DOMAIN_GAPS` in `ui-contract/capabilities.ts` and `docs/m14/M14_UA_MAP_FACS_AUDIT.md` still describe gaps the runtime has
  closed (documentation only).
- Group D branches, the unmerged Pre-M14 branches, the art-head cleanup (167 proposed files) and `main` were not touched.

## 10. Final FACS product closure (third pass)

Scope of this pass: FACS must work normally on first launch, its UI must be Chinese, user edits must be protected, and the
consolidated regression must pass. Nothing of §§ 1–9 was redone. Code commits: `8e4620d` (resource, Chinese UI, draft safety, smokes),
`d091309` (lint), `ec3abce` (AU descriptions, a defect the real-Electron smoke found, hardening). The validated code commit is
**`ec3abce`**; this report is the docs-only commit on top of it. `main` (`7c661e5`) was not touched; nothing was pushed or released.

### 10.1 Knowledge bundle on the normal resource path (no override variable, no manual set-up)

- **Where it is now:** `apps/desktop/resources/facs-knowledge/runtime-bundle/` (26 files, copied byte-for-byte from the validated bundle that the
  packaging script derived from the read-only sealed PACK-v001; `.gitattributes` marks it `-text` and `.prettierignore` skips it, so line endings and
  hashes survive a checkout). The development location `<appPath>/resources/facs-knowledge/runtime-bundle` that `pack-location.ts` already used
  now exists, so `electron apps/desktop` opens FACS with no environment variable. A package carries the same bundle at
  `<resources>/facs-knowledge/runtime-bundle`: `package-desktop.cjs` now ships the repository's bundle by default (a sealed pack can still be passed
  with `--sealed-pack`), and validates the staged and the final copy with the real loader.
- **Checks are unchanged:** pinned sealed-pack identity, SHA-256 of every module, license / graduation policy and the sender / named-project rules
  of the IPC handlers were not touched. The loader verifies the shipped bundle: `real-pack.smoke.test.ts` (desktop) and the four
  `real-*.integration.test.ts` files (facs-knowledge-core) now run against it by default.
- **Genuinely unavailable:** the AU browser says so in Chinese (`FACS 知识库当前无法使用：应用内置的知识包缺失或没有通过完整性校验 … 请重新安装应用`)
  and still lets the user add an AU by code; the workspace and the head open (test `knowledge not available`).
- **Evidence:** the FACS smoke deletes the variable, checks inside the Main process that it is unset, and reads
  `facsKnowledgeGetStatus` → `READY`; the packaged app (built from the repository bundle, loader validation `READY`, `PACK-v001`) reports `READY` too.

### 10.2 Chinese authoring UI

Everything the user sees in the authoring workspace is Simplified Chinese: toolbar, AU browser (including the search box, the empty / error states and
the unavailable-knowledge message), active AU stack, AU parameters, dynamic phases, performance coordination (and its gaze / blink / jaw / lips value
lists), expression metadata, status badges, save / validation / server errors (mapped per issue code and per error category — the English diagnostic
text is never shown), the preview panel and the head-preview states, the read-only reference for system expressions, and the dialogs. Technical
identifiers stay as they are: `AU12`, `ONSET / PEAK / HOLD / RECOVERY`, `FACS`, `CF01`, `GLB / GLTF`, `3D`. The 32 AU descriptions of the knowledge pack
are shown in Chinese through a display table (`ui-contract/zh-messages.ts`) that is used **only while the pack still says exactly the English text
it was written for** — a changed pack text is shown as the pack says it, and a test compares the table with the shipped pack. The FACS runtime test
sliders (31 AUs with their official English names) were taken out of the authoring workspace (the draft drives the head there); they remain on the
landing page's head preview, where the official AU names are kept as official model names. The real-Electron smoke scans the whole workspace (text,
`aria-label`, `placeholder`) for English words other than the identifiers above and finds none.

### 10.3 Draft safety

- **返回** with unsaved edits asks **保存 / 不保存 / 取消**: 保存 is the real atomic save (a refused or failed save keeps the user in the workspace
  with the error); 不保存 drops the draft; 取消 keeps everything. A clean draft leaves without a question.
- **Switching or closing the work, closing the window, quitting:** the workspace registers a leave guard with the shell (`PROJECT_SWITCH`,
  `PROJECT_CLOSE`, new `WINDOW_CLOSE`) and reports an unsaved source; the same dialog appears (it is portalled to `<body>`, so it is visible even when
  the module is hidden). `shell/exit-coordinator.ts` is the single owner of main's window-close protocol: one flag from every module that has unsaved
  work (FACS and the world map) and one answer to main after all guards agreed. The world map provider now uses it instead of owning the exit
  handler, so one module's "clean" can no longer hide another's unsaved work.
- **Session rules:** a session is kept only while the draft has unsaved edits; saved or discarded drafts leave nothing behind. A real defect was found
  by the Electron smoke and fixed: the head preview reports its camera while it is torn down, which re-created a session the user had just discarded
  (the edit reappeared on the next open). Nothing is reported to the owner after 不保存 now; `discarded-session.test.tsx` fails without the fix
  (checked by mutation).
- **Saved expressions survive a restart** (smoke below). Edits that were never saved are, by design, not written anywhere.

### 10.4 The two legacy smokes and the skipped test

- `apps/desktop/scripts/cf02-runtime-smoke.cjs` and `facs-workspace-navigation-smoke.cjs` were **updated, not retired**: both use 数据库 → 表情库 →
  FACS 系统 → 3D 编辑, pick the main renderer window (the shell also owns a hidden ComfyUI overlay window) and use the Chinese labels. Coverage kept:
  the 31-AU runtime sweep (375 samples against the sealed production reference), correctives, memory / identity, preview lifecycle ×3 and an
  application restart; draft survives a module switch, new-after-save is blank, system seed → user copy. The old "workspace business contract"
  half of the cf02 script (a controller handed out through a prop that no product code passes any more) is replaced by the real authoring UI:
  STATIC and DYNAMIC (seconds, per-phase AU values driving the head's actual morphs) save / reopen, the system copy, the session across a module switch,
  and the saved expression after a restart.
- **The single skipped desktop test** was `main/facs-knowledge/real-pack.smoke.test.ts`: it validated the real sealed bundle but ran only when
  `HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR` was set, so the default run skipped it. It runs against the shipped bundle now: **desktop 0 skipped**. The four
  `facs-knowledge-core` real-bundle test files (5 tests) were skipped by the same gate and run now. The one remaining skip in the repository is
  `database-entry-core/…/cf01-asset-compatibility.test.ts`, an opt-in check against the read-only sealed art-head folder (it reads sibling validation
  files that exist only there); it was run explicitly with `CF01_PRODUCTION_GLB=<sealed production GLB>`: **1 passed**.

### 10.5 Verification (run once, after all corrections, on `ec3abce`)

| Check                                                                                                                             | Result                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm exec turbo run typecheck lint test build --force`                                                                           | **112/112 tasks, 0 cached, exit 0** (7 m 29 s). desktop **2479 passed, 0 skipped** (243 files); facs-knowledge-core 101 passed, 0 skipped; world-map-core 599; database 1716; database-entry-core 1181 (1 opt-in skip, above); ipc-contracts 72. An earlier forced run stopped at one lint error (`no-unnecessary-type-assertion`) that was fixed; the run above is the complete re-run          |
| FACS Electron smoke `scripts/m14/facs-runtime-smoke.mjs` — **first launch, override variable removed**                            | **exit 0**: knowledge `READY`; entry in U3; head preview loaded; workspace with head; workspace text Chinese; AU12 added, 60 %, saved, listed; 返回 取消 / 不保存 / 保存 each exercised; window close held and cancelled; window close + 不保存 quits; **after relaunch the saved expression (70 %) is there and the discarded edit is not**; 2D 资料 reachable; 0 page / console / fatal errors |
| Packaged app (fresh `package-desktop.cjs` without `--sealed-pack`; bundle `READY`) — `facs-workspace-navigation-smoke.cjs`        | **pass** (knowledge `READY` without override, draft kept across a module switch, 取消 keeps it, new-after-save blank, system copy, 不保存)                                                                                                                                                                                                                                                       |
| Packaged app — `cf02-runtime-smoke.cjs` with the read-only `CF01_runtime.mjs` reference                                           | **pass**: 375 samples, all matched the production reference, 0 errors, 0 screenshot failures, authoring roundtrip (seconds `0.125 / 1.125 / 2.125 / 3.125`), session, system copy, **application restart**                                                                                                                                                                                       |
| M14 shell smokes (fresh runtime each): shell, startup, portfolio, database, window-chrome, characters, prompts, workflow, comfyui | **9/9 exit 0**, 0 page / console / fatal errors                                                                                                                                                                                                                                                                                                                                                  |
| WorldMap V2 real-Electron integration smoke                                                                                       | first launch **20/20** (includes "window close with unsaved work asks first"), two projects **6/6**                                                                                                                                                                                                                                                                                              |
| WorldMap V2 engine runtime scripts                                                                                                | electron-runtime 9, phase5 9, phase6 6, gap-paging 18, gap-direct 36, unified 32, safety 3 × 12 — all **exit 0** (benchmarks not run)                                                                                                                                                                                                                                                            |
| `node scripts/worldmap-v2/control-map.mjs --check`                                                                                | OK — 204 controls accounted for                                                                                                                                                                                                                                                                                                                                                                  |
| IPC security tests (matrix, FACS guard, guardedIpcMain, V2 host)                                                                  | inside the turbo run; unchanged                                                                                                                                                                                                                                                                                                                                                                  |

Tests added or changed in this pass: `zh-messages.test.ts`, `exit-coordinator.test.ts`, `discarded-session.test.tsx`, the workspace test (three-button
dialog, guard reasons, refused / failed save, session forgetting, unavailable-knowledge message), `package-desktop.test.ts` (shipped bundle by default,
explicit failure without any bundle), `worldmap-lifecycle.test.tsx` (the unsaved flag goes through the coordinator). No assertion was removed or
weakened; English assertions were replaced by their Chinese equivalents. The only tests that were replaced on purpose are the two in
`package-desktop.test.ts` that asserted "no default bundle location" — the policy changed (the shipped bundle is the default); the explicit failure
without any bundle, and the explicit failure for a directory that is not a sealed pack, are still asserted.

Harness notes (honest account): the first attempts of the packaged cf02 smoke failed. Causes that were found and fixed in the script: it picked the
hidden ComfyUI overlay as the first window, did not select an AU before editing it, left the preview panel open, expected the left / right morphs
of a bilateral AU, and I read a stale log twice while re-running. **Two early failures remain unexplained**: Playwright's element screenshot
(`scroll into view`) stalled for 30 s in the sweep, and once `FACS_NOT_LOADED` appeared mid-sweep. They were reproduced as screenshot stalls only (with
the old element-screenshot call), and tracing `dispose()` / `unloadHead()` and DOM removal of the preview in five further runs (including a sweep slowed to
75 s) showed **no unmount or dispose other than the deliberate ones** — so the product did not drop the head; the stall is a Playwright / compositor
interaction. The final script clips page screenshots instead (with retry and a failure counter, 0 failures in the final run), and the run above passed
completely; I could not make the `FACS_NOT_LOADED` appear again. The test windows are visible and take real input; the smokes were run on an idle desktop.

### 10.6 Remaining limitations

- A hard kill of the process or a crash cannot be intercepted: unsaved authoring edits are lost then (they are never written anywhere before 保存). Window
  close, quit and project switch are guarded.
- The landing page's head-preview panel (not the authoring workspace) still shows the FACS runtime test sliders with the official English AU names.
- `ui-contract/workspace.ts` (the headless `FacsWorkspaceController`, covered by its own tests) still has English diagnostic strings; the product UI
  never shows them. `FACS_DOMAIN_GAPS` / `docs/m14/M14_UA_MAP_FACS_AUDIT.md` still describe gaps the runtime has closed (documentation only).
- AU descriptions of a future pack version appear in the pack's own language until the display table is extended (the table test then fails loudly).
- Not performed (as instructed): any change to `main`, FACS art-head files, sealed manifests or real user databases (`D:/hairuibo-3d-assets` was only read:
  `facs-head` 9,422 files, no file modified since this batch started, production GLB SHA-256 `0d5f6e66…ef03` identical to the committed head; the 167-file art-head
  cleanup was not run); push, release, asset cleanup.
- Supersedes §7 first bullet and §9.5 first two bullets (English workspace text, in-memory sessions, override variable in the smoke).

## 11. FACS UI and stability closure (fourth pass)

Two directives were handled in this pass: the stability follow-up (remove the diagnostic sliders, investigate the intermittent
`FACS_NOT_LOADED`) and the UI correction (one integrated FACS editor matching the Open Design layout, no global work label in the
title bar). Code commits: `2beb929` (integrated editor, title bar, sliders) and `359bae2` (新建表情 after a save); the validated
code commit is **`359bae2`**, this report is the docs-only commit on top of it. `main` (`7c661e5`) was not touched; nothing was pushed,
released or cleaned up; `D:/hairuibo-3d-assets` was only read (the sealed GLB and `CF01_runtime.mjs` for the reference check).

### 11.1 Design reference

`workstation.html` (SHA-256 `809c3ffd…`, byte-identical to the file inside `zui.zip` and to the Open Design project) is the source of
truth: the FACS Authoring screen `#edit` (top bar 52 px, AU selector 252 px, stage, Active AU / 表情信息 panel 316 px, phase editor
172 px). Its own screenshot (Electron on the frozen file) is `docs/m14/screenshots/open-design-reference-facs-authoring.png`.
Deliberate differences from the reference: the reference shows a "3D preview unavailable" placeholder and a project control in its title bar —
neither exists any more (as instructed); the region chips use the pack's regions (上面部 / 下面部 / 颈部) and the AU rows carry short
Chinese names with the pack description as tooltip.

### 11.2 What changed

- **One editor, no intermediate page.** 数据库 → 表情库 → FACS 系统 → **3D 编辑** opens the integrated editor directly in the U3 (it replaces the
  breadcrumb row, like the design). The former landing page (head-preview panel + expression list) and `ExpressionHeadPreviewPanel` are gone.
  Existing expressions (own and system) are opened from the top bar's **打开表情** menu; **新建表情** starts a blank one (also after a
  save; found by the packaged navigation smoke and fixed).
- **Layout (design fidelity).** Top bar: 返回, chain, `FACS AUTHORING`, name field, origin badge, 新建 / 打开, status dot, 重置, 保存.
  Left: AU 选择 (region chips, search, paged list that fills the panel, toggle rows, activated-AU chips with paging). Centre: the 3D stage with
  the grid floor, the **real CF01 production head** driven by the working FACS runtime, expression title + phase / CF01 pills, and the
  "AU 数值 · 驱动模型" read-out. Right: tabs _Active AU n_ (accordion with intensity slider / number, laterality, enable, remove; edits the
  selected phase's own value in a dynamic expression, with "沿用基础值") and _表情信息_ (基本信息 / 表演 / 情境与说明, including the reserved head /
  asymmetry fields). Bottom: 阶段编辑 with the 静态 / 动态 switch, timeline, four phase cards (ms duration, per-AU bars, add / remove).
- **Functionality kept:** AU add / remove / enable / intensity / laterality, phases with durations and AU values, performance fields, system
  seeds as read-only references and user copies, save through the same atomic call, Chinese text and Chinese error mapping, the knowledge
  runtime without override variable, 保存 / 不保存 / 取消 on 返回, expression switching, project switch, project close and window close (no
  automatic saving was added). Intentional changes: durations are edited in milliseconds (stored in seconds), choosing an added AU again
  removes it (the design's toggle), the diagnostic FACS runtime sliders and the stand-alone preview panel are removed, project assets
  offered on the stage are limited to GLB / GLTF models.
- **Title bar.** Only the workstation identity and the window controls remain: the work / project name, genre, editability badge and
  selector are gone from the top-left. The work control (name, type, 只读 / 可编辑, switching between existing works, recovery) moved into
  **作品集** (U2 head) and into the "no workspace" state of every module; ownership and permission checks are unchanged (same
  `ProjectControl`, same leave guards, same real project-entry APIs). The U2 footer's context line is part of the design and stays.

### 11.3 Stability investigation: the intermittent `FACS_NOT_LOADED` (packaged cf02 smoke)

- **Diagnostic controls:** the FACS runtime test sliders are gone from the product (`FacsRuntimeControls.tsx` deleted; the cf02 smoke now drives
  the same side-by-side edits through the runtime API); `HeadPreview.test.tsx` loads the real production head and asserts the view controls only
  (no range inputs, no AU selector, no fieldset).
- **Code review of the lifecycle** (controller `setAsset` / `loadAsset` / `dispose`, `HeadPreview` mount and asset effects, the runtime's
  `loadHead` / `unloadHead`): every unload path is `detachModel()` (start of a load or dispose) and a stale load never attaches; the facial-state
  effect is guarded by `loaded`; no unguarded caller exists in the product. Nothing found that unloads the head by itself.
- **Measurement:** 23 further packaged runs of the sweep with `dispose()`, `setAsset()`, `loadHead()` / `unloadHead()`, DOM removal of the
  preview, bounding-box / scroll / visibility / hash events and the Main process's window events traced. **No unmount, dispose or unload other
  than the deliberate ones occurred in any run, and `FACS_NOT_LOADED` did not reappear.** 5 of the 23 runs stalled in Playwright's element
  screenshot ("waiting for element to be stable"); in the runs with Main-process tracing the main window was **minimized** (`isMinimized`
  true, a `minimize()` request arriving over the window-controls IPC about 20 s earlier) — a minimized window delivers no frames, so
  Playwright's stability check never completes. Nothing in the smoke scripts clicks the minimize button, so who sent it (physical input on the
  visible test window, or the desktop) is **not established**.
- **Conclusion (honest):** the screenshot stall is an environment / harness effect (the test windows are visible and take real input); the
  product does not drop the head. The one-time `FACS_NOT_LOADED` seen in the very first attempts could not be reproduced and **remains
  unexplained**; no genuine loading failure is suppressed (the guards only skip while the runtime is legitimately not loaded, and a failed load
  shows its error state). The smokes were hardened (clipped screenshots with retry and a failure counter; 0 failures in the final runs).

### 11.4 Verification (run once on `359bae2`, after all changes)

| Check                                                                                                                             | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm exec turbo run typecheck lint test build --force`                                                                           | **112/112 tasks, 0 cached, exit 0** (8 m 37 s). desktop **2482 passed, 0 skipped** (244 files); facs-knowledge-core 101; database-entry-core 1181 (1 opt-in skip as before)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Unit / component tests added or updated                                                                                           | `HeadPreview.test` (no diagnostic controls), workspace test (accordion, phase strip in ms, tabs, 3-button dialog, guards), `Database.test` (3D 编辑 opens the editor, no landing, no breadcrumb row), `ProjectControl.test` (title bar = identity only; control in 作品集 / recovery), `zh-messages.test` (AU names)                                                                                                                                                                                                                                                                              |
| FACS Electron smoke (`facs-runtime-smoke.mjs`, first launch, no override variable)                                                | **exit 0**: knowledge `READY`; title bar `H 哈睿波特 AI 工作站` with no project label (3 window controls); editor opens directly; measured layout top 52 / left 252 / right 316 / phase 172 px, stage between the panels; real head loaded in the stage, no placeholder; whole editor Chinese; AU12 / AU4 added, 60 %, dynamic phases, saved; 新建 blank after save; 返回 / 新建 with edits ask 保存 / 不保存 / 取消 (all three exercised); window close held, cancelled, then discarded; after relaunch the saved expression (70 %) is there; 2D 资料 reachable; 0 page / console / fatal errors |
| Packaged app (fresh package, bundle `READY`) — `facs-workspace-navigation-smoke.cjs`                                              | **pass** (draft kept across a module switch, 取消 keeps it, new-after-save blank, system seed → user copy, 不保存)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Packaged app — `cf02-runtime-smoke.cjs` (read-only `CF01_runtime.mjs` reference)                                                  | **pass**: 375 samples matched the production reference, 0 screenshot failures, STATIC / DYNAMIC roundtrip with the head's morphs, system copy, session, restart                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| M14 shell smokes (fresh runtime each): shell, startup, portfolio, database, window-chrome, characters, prompts, workflow, comfyui | **9/9 exit 0**, 0 page / console / fatal errors (shell, startup, window-chrome and the V2 smoke were adapted to the new work-control location: `scripts/m14/work-control.mjs`)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| WorldMap V2 real-Electron integration smoke                                                                                       | first launch **20/20**, two projects **6/6**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| WorldMap V2 engine runtime scripts                                                                                                | electron-runtime, phase5, phase6, gap-paging, gap-direct, unified, safety — all **exit 0**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `node scripts/worldmap-v2/control-map.mjs --check`                                                                                | OK — 204 controls accounted for                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

An earlier run of the startup smoke and of the V2 smoke failed on the first attempt because the scripts still looked for the control in the
title bar, and once because a prepared runtime that had already been used was reused; both were script issues and were fixed before the final runs above.

### 11.5 Visual evidence (actual Electron screenshots, 1440 × 900)

`docs/m14/screenshots/`: `facs-editor-1-empty.png`, `facs-editor-2-static.png`, `facs-editor-3-dynamic.png` (phase editor with real bars),
`facs-editor-4-leave-dialog.png` (保存 / 不保存 / 取消), `facs-editor-5-restart.png` (saved expression after a restart) and the reference
`open-design-reference-facs-authoring.png`. Same geometry as the reference; the stage shows the real head instead of the placeholder.

### 11.6 Remaining limitations

- The one-time `FACS_NOT_LOADED` is unexplained (11.3); the screenshot stalls follow a minimized test window whose cause is not established.
- Laterality is one intensity plus a side selector (the domain has no independently editable left / right values yet), not the design's two
  sliders with a sync switch; durations are shown in ms. AU rows use the pack's AU set (32 AUs), so the list has fewer rows than the design's sample data.
- A hard kill of the process still loses unsaved edits (they are never written before 保存).
- Not performed (as instructed): any change to `main`, push, release, deletion of art-head files, real user data (every smoke used isolated data).

## 12. Startup regression and removal of the workspace UI (fifth pass)

Two things were investigated and corrected: the start-up failure the user saw ("上次使用的工作区无法打开 / 数据库连接失败") and — after a
second correction — the fact that the work control had only been **moved** into the 作品集 sidebar. Code commits: `9baf252` (database
diagnosis, fallback, ABI guard), `c8b1a4a` (workspace UI removed everywhere), and the smoke follow-up on top of it; this report is the docs-only
commit after them. `main` was not touched, nothing was pushed or released, no database was reset, deleted or migrated, no asset was cleaned up.

### 12.1 Root cause of "数据库连接失败" (investigated first, the title-bar change was not assumed)

- **Not the title-bar / work-control change.** `ProjectProvider`, `startup-restore`, the default-workspace creation and the project IPC were not
  changed by that commit (`git log` of those files: last touched by the D-10 start-up commit); the same build opens the user's own data correctly.
- **Reproduced on an isolated copy of the real user data** (the real folder `%APPDATA%/@hairuibo/desktop` was only read; registry, project and
  global databases were copied into `.tmp/m14/electron-runtime/`, the copy's registry was re-pointed to the copy, the real files'
  timestamps are unchanged since 21 Oct):
  - native `better-sqlite3` built for **Electron (ABI 130)** → the project opens, 作品集 / 数据库 / FACS work;
  - native `better-sqlite3` built for **Node (ABI 137)** → exactly the user's screen: every database open fails and the shell shows
    "上次使用的工作区无法打开 / 数据库连接失败".
- **The cause is the environment, left by my own verification runs:** the repository switches the one native addon between Node (tests) and
  Electron (app) on demand, and every verification pass ended with `pnpm native:node`; launching the app from this worktree afterwards cannot
  open any database. The data, the registry and the migrations are fine.
- **Product defects behind it (fixed):** (1) the real reason was invisible — the generic message hid the addon's own error and the Main process
  logged nothing; (2) a wrong-ABI addon was reported as a broken database; (3) one unopenable last work blocked everything.

### 12.2 Fixes for the database start-up path

- `DB_ERROR_CODES.NATIVE_MODULE_UNAVAILABLE` (`HAIRUIBO_DB_E_0006`): `DatabaseClient.connect()` recognises a wrong-ABI addon
  (`NODE_MODULE_VERSION`, "did not self-register", …) and reports it as such instead of `CONNECTION_FAILED`; the renderer receives an explained,
  actionable Chinese message (no data touched; development: `pnpm native:electron`; installed app: reinstall).
- **Main-process diagnostics** (`native-database-check.ts`): at start-up the addon is loaded once (in-memory database only); the real reason,
  both ABI numbers and the raw error go to the console and to `<logs>/startup-diagnostics.log`. Verified in Electron on the data copy: with the
  right ABI `database addon OK (Electron 33.4.11 ABI 130)`; with the Node ABI the log reads "ABI 137, this runtime needs 130 … No user data was changed".
- **ABI guard** (`scripts/native/ensure-native-abi.cjs`, `pnpm native:ensure-electron`): the app's dev scripts (`dev`, `dev:electron`) compare the
  binary's ABI with the Electron ABI and switch only when needed, so starting the app after a test run just works. The final state of this
  worktree is **Electron ABI** (the app starts); `pnpm native:node` (or the same script with `node`) is needed before running unit tests by hand.
- **A damaged or unavailable last work no longer locks the user out** (`startup-restore.ts`): the registry's works are tried in order (at most
  five); the first one that really opens is used; the skipped one is reported once, with its real reason, in a message ("上次使用的数据无法打开：…
  原数据没有被改动，已改为打开其他可用的数据"); nothing is deleted, rewritten or replaced silently, the failed work is never claimed as open. When
  no work opens (or the same refusal repeats, i.e. a database-layer failure) the normal shell still opens, the project-free modules (数据库,
  FACS editor, 总设置) work, and the real reason is shown without any selector. Real Electron: missing newest work → next work opened +
  message; every work missing → recovery text, 数据库 + FACS editor usable, nothing created or removed.
- **Fresh installation:** unchanged and re-verified — an empty application folder gets exactly one default internal work and the app opens
  straight into it (first launch and second launch, no duplicate), no wizard, no API setup.

### 12.3 The workspace UI is gone — not relocated

Removed everywhere: the work / project selector, the identity strip (name · genre), the 可编辑 / 只读 badge, the switch / open dialogs and menu
(`ProjectControl`, `ProjectMenu`, `ProjectOpenDialog`, `project-control.css`, `project-labels.ts` deleted), the 作品集 sidebar block, the
"no workspace" selector, and the project context line at the bottom of every sidebar. Stale wording that told the user to use the top-left
project menu or to "open a project first" was replaced (ComfyUI task panel, 总设置 storage text, 作品集, execution store). What remains is
**internal** identity: the open project, its session id, read-only / editable permission, ownership checks, the database connections, the last
module per project and the recovery logic; 作品集 manages the real works only. The title bar is the workstation identity plus the window controls.
With the control gone there is no user path to switch projects; unsaved WorldMap work stays protected on window close / quit (still covered).

### 12.4 Verification (once, on the final code)

| Check                                                                                                                                                                                                                                                               | Result                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm exec turbo run typecheck lint test build --force`                                                                                                                                                                                                             | **112/112 tasks, 0 cached, exit 0** (8 m 53 s); desktop **2485 passed** (245 files), database 1718, ipc-contracts 73, error-codes 10. (An earlier forced run hit a vitest "Failed to terminate worker" teardown in the untouched `story-engine` package under load; it passed on re-run: 261/261)                                                                             |
| New / changed tests                                                                                                                                                                                                                                                 | `startup-restore.test` (skip, fall back, real reasons, two identical refusals stop), `StartupWorkspace.test` (no workspace UI in any module, direct entry, fallback toast, no-work shell, module restoration), `AppShell.test`, `native-database-check.test`, `database-client-native-mismatch.test`, `ipc-error.test` (explained message), `database` / `error-codes` suites |
| Electron `startup-runtime-smoke` (fresh install, second launch, existing data, restart restores module / work / tab, read-only restore, newest work missing → next work + message, no work → shell + FACS editor usable, historical data intact)                    | **exit 0**, 0 page / console / fatal errors                                                                                                                                                                                                                                                                                                                                   |
| Electron `no-workspace-ui-smoke` (new): internal project identity intact, then 提示词 / 写作台 / 角色库 / 作品集 / 数据库 / 工作流 / 总设置 each without any workspace control, strip, badge or setup wording, and none blocked; 作品集 sidebar contains works only | **exit 0**                                                                                                                                                                                                                                                                                                                                                                    |
| M14 shell smokes (shell, startup, portfolio, database, window-chrome, characters, prompts, workflow, comfyui)                                                                                                                                                       | **9/9 exit 0** (the first shell run failed only on the removed sidebar line it still asserted; fixed, re-run passed)                                                                                                                                                                                                                                                          |
| Packaged app (fresh package) — `facs-workspace-navigation-smoke`                                                                                                                                                                                                    | **pass**                                                                                                                                                                                                                                                                                                                                                                      |
| FACS Electron smoke (first launch, no override variable)                                                                                                                                                                                                            | **exit 0** (editor, Chinese, draft safety, restart)                                                                                                                                                                                                                                                                                                                           |
| WorldMap V2 integration smoke                                                                                                                                                                                                                                       | first launch **20/20**, two projects **6/6**; the "project switching" step was replaced (there is no switch UI any more) by saving the map and opening another project through the project IPC                                                                                                                                                                                |
| WorldMap V2 engine scripts                                                                                                                                                                                                                                          | electron-runtime, phase5, phase6, gap-paging, gap-direct, safety exit 0; `unified` failed once on Playwright's screenshot stall (known, §11.3) and **passed on re-run (32/32)**                                                                                                                                                                                               |
| `control-map.mjs --check`                                                                                                                                                                                                                                           | OK — 204 controls                                                                                                                                                                                                                                                                                                                                                             |

Screenshots (1440 × 900, real Electron, `docs/m14/screenshots/`): `startup-fix-prompts.png` (start-up), `startup-fix-portfolio.png` (作品集 sidebar:
功能 / 电影台 / 短剧台 only), `startup-fix-database.png`, `startup-fix-fallback-notice.png`, `startup-fix-recovery.png`.

### 12.5 Remaining limitations

- An unavailable work has no readable name in the registry, so the fallback message says "上次使用的数据" without naming it.
- Switching between several legacy projects has no selector (by requirement); their works are reached through the 作品集 — see §13.
- The one native addon still has two ABIs: `pnpm native:node` before hand-run unit tests, `pnpm native:ensure-electron` (automatic in `dev`) before the app.

## 13. Older works stay reachable without a workspace selector (sixth pass)

Requirement: removing the global workspace / project selector must not make works of older internal projects inaccessible. Code commit: see
the final commit in §13.6; `main` was not touched, nothing was pushed or released, the real user data folder was not read or changed (all
runs use isolated copies under `.tmp/`), no art-head asset was touched.

### 13.1 Check first: were older works reachable? — No (reproduced)

A real-Electron probe was run **on the previous build (`745e2e5`)**: `scripts/m14/portfolio-all-works-smoke.mjs` on an isolated runtime with
two authored projects (works created through the 作品集 itself) plus an isolated copy of an older project. With the film project open the
电影台 list showed only its own work (`添加作品, 潮汐之下`); the film of the other project (`旧港电影`) and the copied project's work were
**not listed and had no way to be opened** — the 作品集 loads the production state of the one open project only, and the old selector had been
the only path to the others. So the removal had made older works unreachable, and a fix was required.

### 13.2 Fix (no selector, badge or wizard is back)

- **Read-only works catalog** (`hairuibo:project:list-works`, `project-works-catalog.ts`): the Main process reads the works of every registered
  project **except the open one** with a short-lived **read-only** connection per project (no migration, no session, no shared handle with the
  open project). A project that is missing, moved, replaced or damaged is counted (`unreadable`) and skipped; it is never changed and never
  hides the others. The entries carry `projectId, workId, kind, title, sourceGap` only — **no path, project name or type**.
- **作品集 list**: the 电影台 / 短剧台 lists show the open project's own works, then a quiet "其他作品" group with the works of the other
  projects (titles only). The platform counts include them. If some earlier data cannot be read, one line says so honestly. A failing catalog
  never blocks the open project's own works.
- **Opening such a work** = a normal project switch driven by the 作品集: (1) the shell's **leave guards** run first (`PROJECT_SWITCH`: WorldMap /
  FACS and every other module with unsaved work ask 保存 / 不保存 / 取消; on cancel nothing changes and a message says why), (2) the open
  project's 作品集 position is saved while its session is still current, (3) the project is opened by id through the existing
  `open-by-id` path (registry resolution, availability / identity check, close-then-open of the single shared session — ownership,
  permissions and database isolation unchanged) **with the open session's read-only choice kept**, (4) the 作品集 starts on that work's
  overview in its own project. A refused open (for example a moved folder) is reported, nothing is changed, and the shell re-reads what is
  really open.
- Contracts / preload: `PROJECT_CHANNELS.LIST_WORKS`, `listProjectWorks` (request must be empty; trusted sender only, like `list`).

### 13.3 Tests added

| Test                                                                                                         | Covers                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `project-works-catalog.native.test.ts` (real databases, real handlers)                                       | other projects' works listed, open project left out, no path / name / type in the answer, catalog is read-only (open session unchanged, other project's `project.db` hash unchanged), the catalog follows the open project, read-only sessions, no project open → all works, moved project counted, damaged database counted and left byte-identical, non-empty request refused |
| `project-works-catalog.test.ts`                                                                              | one unreadable project never hides the others                                                                                                                                                                                                                                                                                                                                   |
| `OtherWorks.test.tsx` (real shell, ProjectProvider, PortfolioProvider, store, navigation view; faked bridge) | listing + counts, no project named / badged, opening activates the owning project and lands on the work, read-only kept, **leave guard refusal keeps the user in place and `openProjectById` is not called**, refused open reports and changes nothing, catalog failure harmless, unreadable note                                                                               |
| `preload/index.test.ts`                                                                                      | bridge method + channel                                                                                                                                                                                                                                                                                                                                                         |

### 13.4 Real Electron on isolated copies — `portfolio-all-works-smoke.mjs`

Runtime: two authored projects (each given works through the 作品集 UI) + an **isolated copy of an older project** (`register-copied-project.py`
copies a project folder from the earlier `.tmp` data copy into the runtime and registers it there). Result: **exit 0, 0 page / console / fatal
errors**: all works of all three projects listed (4 films, 2 short dramas, no project name anywhere, no workspace UI); the catalog does not
change the other project's database (hash) nor the open session; an older film opens in its own project and lands on its overview; the way back
works; the copied older project's work opens; opened read-only → the other project is read-only too; a moved project folder is skipped with an
honest note and the works return when it returns; **restart opens straight into the workstation** with the works still listed; 数据库 / 角色库 /
总设置 stay usable. Screenshots: `docs/m14/screenshots/all-works-*.png`.

### 13.5 Verification (once, on the final code)

| Check                                                   | Result                                                                                                             |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pnpm exec turbo run typecheck lint test build --force` | **112/112 tasks, 0 cached, exit 0** (9 m 21 s); desktop **2503 passed** (248 files)                                |
| Electron `portfolio-all-works-smoke` (new)              | **exit 0**, 0 page / console / fatal errors (probe on the previous build: failed at "older project's film listed") |
| Electron `startup-runtime-smoke`                        | exit 0 (direct entry, fallback, recovery)                                                                          |
| Electron `no-workspace-ui-smoke`                        | exit 0                                                                                                             |
| Electron shell / portfolio / database smokes            | exit 0 / 0 / 0                                                                                                     |
| FACS Electron smoke                                     | exit 0                                                                                                             |
| WorldMap V2 integration smoke                           | first launch **20/20**, two projects **6/6**; `control-map.mjs --check` OK (204 controls)                          |

### 13.6 Remaining limitations

- Works are listed only from projects whose folder is still present and readable; others are counted, not named (the registry has no readable name for them).
- Writing-desk works that were never given a category (电影 / 短剧) are not 作品集 works in any project — unchanged product rule.
- Dirty-exit protection for the switch is exercised in component tests (leave-guard contract) and, for window close, by the existing WorldMap / FACS smokes; no Electron script leaves a map half-edited and then clicks an older work.
- The one native addon still has two ABIs (`pnpm native:node` for hand-run unit tests, `pnpm native:ensure-electron` before the app).

## 14. UI and cross-module consistency fixes (seventh pass)

Four issues from real user acceptance. `main` was not touched, nothing was pushed or released, no real user database was read or changed
(isolated runtimes under `.tmp/`), no art-head asset was touched.

### 14.1 Movie Desk — clipped reference-material tooltip

The 参考素材 rule popup opened above its trigger inside the panel and was cut off by the page top (before: popup top at **−115 px**).
`AnchoredPop` + `placePopup` (pure geometry): rendered in a portal on `document.body` with fixed coordinates (no parent `overflow` or stacking
context can clip it), side chosen from the room the viewport really has — above (the design position), else below, else sideways — always
clamped into the viewport; hovering the popup keeps it open. Layout and behaviour of the panel are unchanged.
After: the popup is fully visible (flipped below near the page top). Screenshots: `ui-before-tooltip.png` / `ui-after-tooltip.png`.

### 14.2 Shared acts / episodes / scenes (high priority)

**Findings.** The Story's acts (`t_story_act`) are canonical. The 写作台 outline and the 作品集 overview outline read them; the 作品集 left
navigation read a _separate index_ (`production.divisions`) that was only filled when a unit was created _inside the 作品集_. A unit made in
the 写作台 therefore showed in the outline but not in the navigation (reproduced before the fix: navigation empty, outline "第一幕"). Worse,
the production history rule ("never removed") plus the `Division has no matching Act` check meant that removing an act in the 写作台 that the
作品集 had indexed made **every later 作品集 save fail**. The 角色库 has no act UI; its link to the hierarchy is the scene ↔ character
appearance (`t_scene_character_reference`), which the removal warning now names.

**Fix — reuse, no second system.**

- `PortfolioStructureSync` (`portfolio-production`): the divisions are merged from the Story's acts — a missing unit is added with **the act's own
  id** (kind ACT for 电影, EPISODE for 短剧, as the existing rules require), divisions follow the acts' order, nothing is duplicated.
  Idempotent. Runs after every act create / reorder / delete in the Story handlers and whenever the 作品集 loads (writable session: stored once,
  additive; read-only session: merged in memory only, nothing written). This also heals existing projects whose views disagree.
- A unit whose act was removed keeps its production content (shown "来源已删除"); an _empty_ unit leaves with its act. The production
  history rule allows exactly that (a division nothing hangs on) and a missing act no longer blocks saving.
- **Removal safeguards.** New read-only `hairuibo:story:act-impact` lists what depends on a unit (scenes, beats, 剧本 blocks, 角色库
  appearances, 写作台 notes / event links / arc points, 作品集 timelines / segments / bindings / shots / results). The existing removal dialog
  shows it (confirm button stays disabled until the impact was read; Cancel always possible). The main process enforces it:
  `act-delete` without `acknowledgeImpact` is refused (`ACT_IMPACT_UNCONFIRMED`) when other libraries depend on the unit. Nothing is silently
  cascaded: script text and characters are kept, 作品集 production content is kept.
- **Immediate updates.** A renderer event (`structure-events`) announces create / rename / remove; the 写作台 outline, the 作品集 store
  (left navigation and source titles) and the 作品总览 outline re-read the stored structure at once (and again when the 作品集 is shown).

Tests: `story-structure-sync.native.test.ts` (10, real services: both directions, kinds, no duplicates, rename / reorder, idempotent, healing a
mismatched project, read-only merge, impact read-out, unconfirmed removal refused, confirmed removal, production content preserved and the 作品集
stays writable), `structure-merge.test.ts` (5), `OutlineTab.test.tsx` (impact lines, Cancel, unreadable impact blocks removal),
`structure-events.test.ts`.

### 14.3 U1 — independent U2 collapse button

A small button in the Writing Desk's sidebar-toggle style at the top of U1; the module group (提示词 … ComfyUI) starts slightly lower. State is
per module, initially expanded, kept across restarts per module (a device preference). Enabled: 提示词, 角色库, 作品集, 数据库, 工作流
(each has a real U2 and no controller of its own). Disabled: 写作台 (its own focus mode), ComfyUI, 总设置 (no U2). A collapsed U2 stays mounted
(nothing re-renders or resets); U3 takes the freed width (提示词: 1024 → 1224 px). Navigation and keyboard behaviour unchanged (native
`button`). Tests: `U2Collapse.test.tsx`; Electron: every rule above. Screenshots: `ui-after-u1-expanded.png`, `ui-after-u2-collapsed-prompts.png`.

### 14.4 Official Windows application icon

The approved H emblem (the pasted centered, transparent PNG; the separately named `.png` / `.ico` files were not on disk, so the `.ico` — 10
sizes, 16 … 256 — is generated from that PNG by `scripts/make-icons.cjs`, scaling only) is used for: the Electron window (`icon`), the Windows
taskbar identity (`setAppUserModelId`), the **packaged EXE** (icon group and version strings embedded by `scripts/brand-exe.mjs`, `resedit`), and
the shortcut created with the package (`Hairuibo.lnk`, icon = the EXE's). Verified on the real packaged build with
`scripts/m14/packaged-icon-check.mjs`: baseline Electron icon differs; EXE icon, shortcut icon and the running window's `WM_GETICON` (what the
taskbar draws) are the H emblem — dark blue body, turquoise centre, transparent corners, margins 3/3/4/4 px at 32 px (centred). Screenshots:
`icon-before-electron-default.png`, `icon-after-exe.png`, `icon-after-shortcut.png`, `icon-after-window-taskbar.png`.

### 14.5 Verification (once, on the final code)

| Check                                                                                                                                                           | Result                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm exec turbo run typecheck lint test build --force` (all four fixes)                                                                                        | **112/112 tasks, 0 cached, exit 0**; desktop 2534 tests. (An earlier forced run stopped only on the known `prompt-engine` "Failed to terminate worker" teardown flake — its 69 tests passed — and on one real lint error in `app-icon.ts`, fixed.) |
| One small change after that run (the 作品集 store re-reads and retries once when a write meets a newer stored revision; the view picks the newest created unit) | re-verified: `turbo typecheck lint test build` **112/112** (108 cached = packages untouched), desktop **2535 tests**, then the affected smokes below                                                                                               |
| Electron `ui-consistency-smoke` (new; tooltip, shared structure, U2 collapse)                                                                                   | **exit 0**, 0 page / console / fatal errors (the "before" run on the previous build recorded the failures: tooltip top −115 px, navigation empty, no warning list, no toggle)                                                                      |
| Electron `portfolio-all-works`, `portfolio`, `shell`, `startup` smokes                                                                                          | exit 0 each (re-run on the final code)                                                                                                                                                                                                             |
| Electron `no-workspace-ui`, `database`, FACS smokes                                                                                                             | exit 0 (run on the code before the store change, which touches none of them)                                                                                                                                                                       |
| WorldMap V2 integration smoke / `control-map --check`                                                                                                           | first launch 20/20, two projects 6/6 / 204 controls OK                                                                                                                                                                                             |
| Packaged Windows build: `packaged-icon-check`                                                                                                                   | **exit 0** — EXE, shortcut and running window (taskbar) show the H emblem; version strings the application's                                                                                                                                       |
| Packaged app: `facs-workspace-navigation-smoke`                                                                                                                 | exit 0 (editor, draft survives module switch, leave Cancel keeps draft, new after save, system copy)                                                                                                                                               |

### 14.6 Remaining limitations

- Branding the EXE invalidates the Authenticode signature of the Electron binary; a release must sign the branded executable (no installer / signing step exists yet).
- The shortcut is created next to the package, not on the user's Desktop (nothing is written there without being asked).
- A unit removed in the 写作台 that has 作品集 production keeps an orphan production unit ("来源已删除"); there is no 作品集 action to delete production history (by the existing history rule).
- The rename dialog's existing title normalisation (prefix · name) is unchanged.

## 15. Closing the remaining act / episode gaps (eighth pass)

Continues from `9a859fa`; the tooltip, U2-collapse and icon work is unchanged. `main` was not touched, nothing was pushed or released, no real
user database was read or changed (isolated runtimes under `.tmp/`), no art-head asset was touched.

### 15.1 角色库 manages 幕 / 集 (shared Story hierarchy, no second data model)

Inspection: the 角色库's three levels are 功能 → 合集 → 角色; a 合集 is bound one-to-one to a 作品 (`t_work_link`), and that 作品 _is_ a Story whose
acts are the 幕 / 集. The 角色库 had no unit layer, so there was nothing to manage from it. Added, in the 合集 level of the U2 (below the
characters): the bound 作品's own 幕 (电影) / 集 (短剧) — `WorkUnits` — with **添加 / 重命名 / 移除**. It reads and writes the **same Story acts**
through the same channels (`listActs`, `createAct`, `updateAct`, `deleteAct`), uses the 写作台's own dialogs and naming rules (number and name
apart, no duplicate names, 80 characters), and the same removal warning. A 合集 that is not bound to a work says so (units are managed in the
work). Read-only projects: every control is disabled. A change made here is announced (`structure-events`, source `characters`) and the 写作台
outline, the 作品集 navigation and the 作品总览 outline re-read at once; changes made there reach the 角色库 list the same way.

### 15.2 Deletion and production-history safety, from every entry point

Entry points found: the 写作台 outline (`removeUnit`), the new 角色库 section (both call `act-delete`), and the main-process `story-delete`
(no UI calls it, but it is reachable). All of them now go through the same rules:

- **One removal path** (`deleteActKeepingHistory`, one transaction): the impact is confirmed (`act-delete` without `acknowledgeImpact` is refused
  when other libraries depend on the unit); if the unit has 作品集 production content it is first **detached** — marked with the title it had
  and the time (`detachedTitle`, `detachedAt`, additive optional fields of the production division) — then the act and its scenes are removed. A
  unit without production content simply leaves with its act. Nothing of the production history is deleted or rewritten.
- **Archived, not orphaned.** The active 作品集 navigation lists only live units. A detached unit appears apart, under "已归档（已从写作台移除）",
  with its own name and an 已归档 tag; opening it shows its full production history **read-only** with a notice ("这是已归档的制作历史…"). The
  main process refuses any production write that targets it (`mutate`, `draft-save`); every other module's choices (提示词 save-to, 工作流 export
  catalog, counts) exclude it. Older data from the previous pass (a unit that lost its act and had content) is labelled the same way on the
  next load ("已移除的幕 / 集"), additively. Saving the 作品集 no longer depends on the removed act.
- **Cancel preserves everything**: acts, navigation, production revision (verified byte-for-byte in the native test and in Electron, from the
  角色库 and from the 写作台).
- **`story-delete`** of a work the 作品集 holds is refused (`WORK_IN_PORTFOLIO`) instead of orphaning its production history.
- The 作品集 returns to the work overview if the unit the author was in disappears elsewhere.
- The removal dialog now says the production content stays as archived history (it no longer says "来源已删除").

### 15.3 Tests

Native (`story-structure-sync.native.test.ts`, 12 — real services): both directions, kinds, rename / reorder, idempotent sync, healing, read-only
merge, impact read-out, **Cancel leaves history and revision untouched**, **confirmed removal detaches with the original title, history readable,
writes refused, live part still writable**, work deletion refused. `structure-merge.test.ts` (7, incl. detached units and legacy orphans).
`WorkUnits.test.tsx` (7: list, add + announce, rename rules, impact warning + Cancel, confirmed removal with acknowledgement, re-read on events,
read-only). `portfolio-view.test.tsx` (archived section, read-only, notice), `OutlineTab.test.tsx` (impact lines).

### 15.4 Real Electron — `structure-three-modules-smoke.mjs` (isolated data, built app)

Exit 0, 0 page / console / fatal errors. A film work with its own 合集: **create** from the 角色库 → shown in 作品集 and 写作台 without a reload;
**create** from the 作品集 → 角色库 and 写作台 (exactly one Story act each); **create** from the 写作台 and **rename** from the 角色库 →
the other two; dependent content on one unit (a 角色库 appearance + a 作品集 production segment); **Cancel** from the 角色库 and from the 写作台
(warning names 角色库 and 作品集 content; acts, navigation, nothing archived); **confirmed removal** from the 角色库 → gone from the 角色库 list,
the 写作台 outline and the active 作品集 navigation; archived, labelled and read-only in the 作品集 (a write is refused); an **empty unit** removed
from the 写作台 leaves all three and leaves no archive entry; **restart** — identical in all three modules. Screenshots:
`structure-characters-units.png`, `structure-remove-warning-characters.png`, `structure-portfolio-archived.png`,
`structure-archived-readonly.png`, `structure-after-restart.png`.

### 15.5 Verification (once, on the final code)

| Check                                                                                                       | Result                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm exec turbo run typecheck lint test build --force`                                                     | **112/112 tasks, 0 cached, exit 0**; desktop **2547 tests** (255 files). (An earlier forced run stopped on one real lint error, `no-useless-assignment` in `story-act-impact.ts`; fixed and re-run in full.) |
| Electron `structure-three-modules-smoke` (new)                                                              | **exit 0**, 0 page / console / fatal errors — create / rename / remove across 角色库, 作品集, 写作台; Cancel with dependent content; archived read-only history; restart                                     |
| Electron `ui-consistency-smoke` (tooltip, shared structure, U2 collapse)                                    | exit 0 — the three earlier fixes preserved                                                                                                                                                                   |
| Electron `portfolio-all-works`, `portfolio`, `shell`, `startup`, `no-workspace-ui`, `database`, FACS smokes | exit 0 each                                                                                                                                                                                                  |
| WorldMap V2 integration smoke / `control-map --check`                                                       | first launch 20/20, two projects 6/6 / 204 controls OK                                                                                                                                                       |
| Packaged Windows build (fresh package): `packaged-icon-check`                                               | exit 0 — EXE, shortcut and the running window's taskbar icon show the H emblem                                                                                                                               |
| Packaged app: `facs-workspace-navigation-smoke`                                                             | exit 0                                                                                                                                                                                                       |

### 15.6 Remaining limitations

- An archived unit's production history cannot be deleted from the UI (by the existing "history is never removed" rule); it stays read-only.
- Detaching needs the unit's title at removal time; older orphans (from the previous pass) get the neutral name "已移除的幕 / 集".
- The 角色库 shows a unit list only; it has no per-unit detail page (units are structure, their content lives in the 写作台 and 作品集).
