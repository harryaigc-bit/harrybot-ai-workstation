# CR-04 B14 — regression report

Candidate commit (code): `e21af010184e955d00591d723a1d15d1a88b075f` (`feature/cr04-b14-worldmap-package-v1.1`). The final HEAD differs from it only by the seven documents under `docs/cr04/` (verified with `git diff --stat e21af01 HEAD`, see the final report). No source file changed after the run.

## 1. Gates, run sequentially on the candidate

| Gate                                 | Command                                              | Result                                                                              |
| ------------------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Typecheck + lint + production build  | `pnpm turbo typecheck lint build --force --continue` | **78 / 78 tasks successful, 0 cached**, exit 0 (1 m 29 s); no lint error or warning |
| Prettier                             | `pnpm exec prettier --check .`                       | all files formatted, exit 0 (the byte-exact legacy fixture is in `.prettierignore`) |
| Tests — one uninterrupted serial run | `pnpm turbo test --force --continue --concurrency=1` | **52 / 52 tasks successful, 0 cached, exit 0** (12 m 57 s)                          |
| Vitest totals (23 packages)          | —                                                    | **6345 passed, 0 failed, 0 skipped**                                                |
| node:test totals                     | —                                                    | **212 tests, 212 pass, 0 fail, 0 skipped**                                          |
| **Total**                            | —                                                    | **6557 passed, 0 failed, 0 skipped**                                                |
| Working tree after the run           | `git status --short`                                 | clean                                                                               |

There was **no failed intermediate gate** in this task (the single failure of the real-app regression runs is disclosed in the E2E report, §3). The sequence was: contract stage → services → asset seam → desktop → fixtures → E2E → final gates; each stage was verified with focused suites before moving on.

Baseline for comparison (CR-07 final, `e4da673`): 6255 vitest + 212 node:test = 6467. Delta: **+90 vitest tests** (world-map-core +21, database +46 [42 native 1.1.0 service tests + 4 legacy-fixture tests], asset-core +6, ipc-contracts +1, desktop +16 [10 panel, 4 lifecycle, 2 handler]); the node:test count is unchanged.

Per package (vitest): desktop 1322, database 1565, database-entry-core 1095, screenplay-engine 563, world-map-core 416, story-engine 261, asset-core 276, project-core 244, character-core 137, location-core 103, ipc-contracts 61, shared-types 58, prompt-engine 69, blocking-preview 43, workflow-domain 39, execution-domain 23, portfolio-domain 23, prompt-domain 14, error-codes 9, logger 9, prompt-workspace 9, server 5, ui 1. Raw logs: `.tmp/cr04/regression-clean.txt`, `gates-clean.txt` (git-ignored).

## 2. The B14 and package suites in that run

| Suite                                                           | Tests | Purpose                                                                                                      |
| --------------------------------------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------ |
| `world-map-core/b14-map-package.test.ts` (legacy, pinned)       |    27 | 1.0.0 layout, canonical JSON, validator                                                                      |
| `world-map-core/b14-map-package-v11.test.ts`                    |    21 | 1.1.0 layout, version-specific interpretation, cross-section rules                                           |
| `database/map-import-export-b14.test.ts` (legacy, pinned)       |    69 | legacy export/import behaviour on 1.0.0-shaped packages                                                      |
| `database/world-map-package-v11.native.test.ts` (real SQLite)   |    42 | scenarios 1–20 of the directive (below)                                                                      |
| `database/legacy-map-package-fixture.test.ts`                   |     4 | genuine 1.0.0 file written by the original exporter                                                          |
| `asset-core/cr04-b14-package-assets.native.test.ts`             |     6 | two real file-backed projects: bytes, exact reuse, blocked, corrupted, failed import cleanup, damaged export |
| `desktop/main/ipc/cr04-b14-package-lifecycle.native.test.ts`    |     4 | clone, project import, backup/restore of package content                                                     |
| `desktop/renderer/world-map/ImportExportPanel.package.test.tsx` |    10 | dependency review, blockers, legacy note, work-link choice, overwrite details                                |
| `desktop/main/ipc/world-map-handlers.test.ts` (extended)        |    76 | `commitImportAsync`, read-only refusal of the commit, `includeAssetBytes`, `workLink` validation             |
| `ipc-contracts` (extended), B18 matrix, CR-06c/CR-07 suites     |     — | unchanged and green                                                                                          |

## 3. Directive Phase H scenarios → evidence

| #   | Scenario                                                | Where                                                                                       |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | export 1.1.0, import into the same project              | `B. same-project round trip`                                                                |
| 2   | export and import into a different project              | `C. cross-project import with bytes`, asset-core two-project test                           |
| 3   | legacy 1.0.0 import                                     | pinned legacy suite (69), genuine fixture (4), `I. version handling`                        |
| 4–6 | every spatial object, parent/child, transforms/geometry | `D. spatial objects` (exact transform equality, model reference, hierarchy), lifecycle test |
| 7–8 | TerrainVersion history; historical geometry + Placement | `E. TerrainVersion history…`; asset-core historical-view comparison per version             |
| 9   | exact source AssetVersion references and hashes         | `E`, `F`                                                                                    |
| 10  | recipe identifiers recomputed after remap               | `E`, lifecycle clone/import                                                                 |
| 11  | dependency resolved by exact SHA-256                    | `F. the exact bytes already in the target…`                                                 |
| 12  | missing exact dependency rejected                       | `F` (blockers, only CANCEL, commit refused, no write)                                       |
| 13  | corrupted / hash-mismatched bytes rejected              | `F`, asset-core corrupted test                                                              |
| 14  | `replacedBackup` lossless (absent / empty / payload)    | `H. overwrite and replacedBackup` (null, empty-map payload, content equality, restore)      |
| 15  | work-link conflicts resolved explicitly                 | `G. work association` (5 cases) + panel tests + E2E P02/P08                                 |
| 16  | malformed packages, invalid parent references           | core v11 tests + `I.` service tests                                                         |
| 17  | project isolation, read-only                            | `J.`, handler tests, E2E P09                                                                |
| 18  | failed imports leave no partial state                   | `J.`, `C.` (rollback of registered assets, prepared-file cleanup), overwrite failure        |
| 19  | clone / project import / backup-restore intact          | lifecycle test (4) + CR-07 lifecycle test (5)                                               |
| 20  | repeated export/import: no drift, no duplicates         | `B. repeated export/import…` (4 cycles, bit-identical numbers, 7 objects per copy)          |

## 4. Real-application regression

See `CR04_B14_ELECTRON_E2E_REPORT.md`: package E2E PASS (13 steps / 62 UI actions); CR-07 E2E PASS (20 / 150); CR-06c bundle audit PASS; CR-06c E2E PASS on the second run (one disclosed intermittent layout-scroll failure on the first).
