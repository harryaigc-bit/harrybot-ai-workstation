# CR-07 — full monorepo regression report

Candidate commit (code): `2b7a185681ab3999b2009eeea5e25199fb7eca81` (`feature/cr07-worldmap-spatial-editing`).
The final HEAD differs from it only by the two documents added after the run (`CR07_FULL_REGRESSION_REPORT.md`, `CR07_FINAL_HANDOFF.md`) — see the handoff §6. No source file changed after the run.

## 1. Result of the accepted run

| Gate                                    | Command                                              | Result                                                                                                           |
| --------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Typecheck + lint + build (all packages) | `pnpm turbo typecheck lint build --force --continue` | **78 / 78 tasks successful, 0 cached**, exit 0 (no lint error or warning; one pre-existing Vite chunk-size note) |
| Prettier                                | `pnpm exec prettier --check .`                       | all files formatted, exit 0                                                                                      |
| Tests (uninterrupted, serial, no cache) | `pnpm turbo test --force --continue --concurrency=1` | **52 / 52 tasks successful, 0 cached, exit 0**, wall time 11 m 45 s                                              |
| Vitest totals (23 packages)             | —                                                    | **6255 passed, 0 failed, 0 skipped**                                                                             |
| node:test totals (other packages)       | —                                                    | **212 tests, 212 pass, 0 fail, 0 skipped, 0 cancelled**                                                          |
| **Total**                               | —                                                    | **6467 tests passed, 0 failed, 0 skipped**                                                                       |
| Working tree after the run              | `git status --short`                                 | clean (0 entries)                                                                                                |

Per package (vitest): desktop 1306, database 1519, database-entry-core 1095, screenplay-engine 563, world-map-core 395, story-engine 261, asset-core 270, project-core 244, character-core 137, location-core 103, ipc-contracts 60, shared-types 58, prompt-engine 69, blocking-preview 43, workflow-domain 39, execution-domain 23, portfolio-domain 23, prompt-domain 14, error-codes 9, logger 9, prompt-workspace 9, server 5, ui 1. Raw logs: `.tmp/cr07/regression2-raw-clean.txt`, `gates2-raw-clean.txt`, `prettier2-clean.txt` (ignored, inside the CR-07 worktree).

CR-07 suites executed in the run (all green): `spatial-object.test.ts` 17, `world-map-spatial.native.test.ts` 13, `cr07-spatial-lifecycle.native.test.ts` 5, `spatialDraftStore.test.ts` 19, `SpatialEditor2D.test.tsx` 14, `SpatialEditor3D.test.tsx` 7, `world-map-3d/spatial.test.ts` 19, `previewHost.spatial.test.ts` 10 (= 104 new tests), plus the explicitly updated pinned tests (channel/method counts 49/25/13, handlers, preload, integration IPC, host boundary allowance, B18 matrix title). Unchanged and green: B14 package suites (`b14-map-package.test.ts` 27, `map-import-export-b14.test.ts` 69), all CR-06a/b/c host, renderer and engine suites.

## 2. History of the gate (disclosed)

A first complete run on `34562e61…` finished with exit 1: `@hairuibo/database#test` had **1 failing test** (1518 passed), everything else green (6254 vitest + 212 node:test passing).

- Failure: `world-map-test-matrix-b18.test.ts › ui-typed-ipc-contract (B16)`: the B18 evidence matrix locates a test **by its title** (`registers exactly the 47 whitelisted World Map channels …`) in `world-map-handlers.test.ts`; CR-07 had renamed that test when the registered channel count became 49.
- Classification: **not infrastructure, not a product regression** — a pinned evidence reference that CR-07 changed knowingly but did not update. The assertion in `world-map-handlers.test.ts` (exactly 49 channels) was already correct and passing.
- Fix (commit `2b7a185`): the matrix now cites the new title. No assertion removed or loosened, no test disabled, no timeout changed.
- Per the rule, the **complete** gate (typecheck, lint, build, prettier and the full test run above) was then repeated on `2b7a185`; that is the accepted run. Log of the failed run kept at `.tmp/cr07/regression-run1-FAILED.txt`.

## 3. Real-application evidence on this code

- `cr07-app-e2e.mjs`: PASS, 20 steps, 150 real UI actions, covering all 18 directive scenarios (see `CR07_E2E_EVIDENCE.md`).
- `cr06c-app-e2e.mjs --expect READY`: PASS, 28 steps; `cr06c-bundle-audit.mjs`: PASS.
- Both were run on `b3a773d`; no application source changed after it (`git diff b3a773d HEAD` = 4 documents + the B18 test title), so the evidence applies to the candidate.

## 4. Not run / out of scope

No push, no merge, no CI. `.tmp/` artifacts (logs, screenshots) stay inside the worktree and are git-ignored.
