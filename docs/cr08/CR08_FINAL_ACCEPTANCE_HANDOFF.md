# CR-08 — final acceptance handoff

Branch `feature/cr08-world-map-integration-acceptance`, worktree `D:/hairuibo-worktrees/hairuibo-cr08-integration`, created from the CR-04 final HEAD `4f90cbf59e7b60a88ac40626dc3e571489aec6b5`. **Nothing merged, nothing pushed, no remote or mainline touched. Ready for independent review.** M14, FACS, Director Core and unrelated behaviour were not touched.

## 1. Completion flags

```
CR08_CR06C_REGRESSION=PASS            (qualified: one low-rate intermittent E2E failure of unknown cause is open, item 1 below)
CR08_CR07_REGRESSION=PASS
CR08_CR04_REGRESSION=PASS
CR08_COMBINED_SPATIAL_ROUNDTRIP=PASS
CR08_FULL_MONOREPO_REGRESSION=PASS
CR08_TECHNICAL_ACCEPTANCE=READY_FOR_REVIEW
CR08_MAINLINE_INTEGRATED=NO
```

## 2. Exact identifiers

| What                                                  | Value                                                                                                                  |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| CR-06c public preview (integration)                   | `21d2b54`                                                                                                              |
| CR-07 final HEAD                                      | `e4da673538f568fee47ad50bd76262c32e1b0eba`                                                                             |
| CR-04 B14 code candidate                              | `e21af01`                                                                                                              |
| CR-04 final report HEAD                               | `4f90cbf59e7b60a88ac40626dc3e571489aec6b5`                                                                             |
| CR-08 combined E2E driver (first commit)              | `8f71016`                                                                                                              |
| **CR-08 code candidate — everything was tested here** | **`ef8da03fbadc2d673d7e4f5b67b465887e9f7f08`**                                                                         |
| CR-08 documents                                       | the one commit after `ef8da03` (`git log -1`); adds only `docs/cr08/*.md` (check: `git diff --name-only ef8da03 HEAD`) |
| Product source                                        | identical to CR-04 (`git diff --name-only e21af01 ef8da03 -- . ':!docs' ':!apps/desktop/tests/world-map-3d'` is empty) |

## 3. Results (all on `ef8da03`)

| Item                                      | Result                                                                                                          | Exit code |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------- |
| `pnpm turbo typecheck lint build --force` | 78 / 78 tasks, 0 cached                                                                                         | 0         |
| `pnpm exec prettier --check .`            | clean                                                                                                           | 0         |
| `pnpm turbo test --force --concurrency=1` | 52 / 52 tasks; **6345 vitest + 212 node:test = 6557 passed, 0 failed, 0 skipped**; one uninterrupted run, 819 s | 0         |
| CR-06c bundle audit                       | PASS                                                                                                            | 0         |
| CR-06c E2E (`--expect READY`)             | PASS ×10 (28 steps each)                                                                                        | 0         |
| CR-07 E2E                                 | PASS (20 steps, 150 UI actions)                                                                                 | 0         |
| CR-04 E2E                                 | PASS (13 steps, 62 UI actions)                                                                                  | 0         |
| **Combined CR-08 E2E**                    | **PASS ×3** (16 steps, 88 UI actions each; 22 screenshots)                                                      | 0         |
| Worktree status                           | clean (0 entries) before and after the gates and after the E2E sequence                                         | —         |

Reports (`docs/cr08/`): `CR08_WORLD_MAP_INTEGRATION_REPORT.md` (verdict, baseline, limitation review), `CR08_COMBINED_E2E_REPORT.md`, `CR08_DATA_PRESERVATION_MATRIX.md`, `CR08_REGRESSION_REPORT.md`, this handoff. Screenshots, result JSON, gate and run logs: `.tmp/cr08/` (git-ignored; `final-e2e/combined-artifacts-run1..3/*.png`, `gates/*.log`).

## 4. What changed in CR-08

Three test files, no product code: `cr08-combined-e2e.mjs` and `cr08-electron.cjs` (new combined driver and its bootstrap) and `cr06c-app-e2e.mjs` (+13/−2: `setWindow` now waits until the page reports the size Main set, because `BrowserWindow.setSize` returns before the OS applies it and a fixed sleep let layout baselines be taken at the previous size). **No assertion and no timeout threshold was changed or removed.**

## 5. Open items for the reviewer

1. **Unexplained intermittent failure of the CR-06c E2E** (“the preview resumes with the identical picture”, 1 failure in 49 runs of the original driver, 0 in 24 after the fix): after an unverified-session phase the recovered picture was zoomed in because one wheel reached the camera. Not reproduced by four deterministic probes; effect limited to the camera of an already displayed preview; no data involved. Recommend the CR-06c owners add state-transition logging to the guard test or a dedicated unit test of the `isFresh()` window during failure injection. Details and the diagnostic scripts: regression report §3, `.tmp/cr08/diag-scripts/`.
2. **Limitations**, none blocking current WorldMap acceptance (classification and reasoning in the integration report §6): L1 no cross-project asset workflow; L2 multi-file glTF companions not tracked as dependencies (must be solved together with model loading); L3 `replacedBackup` not saved to a file by the UI (highest-value follow-up, because overwrite is destructive); L4 GLB/glTF loading not implemented (primitive fallback).
3. The CR-06c driver change (§4) is the only modification of an existing file; review it in `git show ef8da03 -- apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs`.

## 6. State of the environment

- Native SQLite ABI is **electron** now. For unit tests run `pnpm native:node` first; for the real-app suites `pnpm native:electron` and `pnpm turbo build --filter=@hairuibo/desktop`.
- Sibling worktrees were not modified: `hairuibo-cr04-b14-package` at `4f90cbf` (clean), `hairuibo-cr07-spatial-editing` at `e4da673`, `hairuibo-cr06c-integration` at `21d2b54`, `hairuibo-pre-m14-cr01` at `ea8e24e` (clean).
- Nothing was written to the Windows Desktop root; temporary files are under the worktree's ignored `.tmp/`.

## 7. Reproduce

```
pnpm native:node && pnpm turbo typecheck lint build --force --continue
pnpm exec prettier --check .
pnpm turbo test --force --continue --concurrency=1
pnpm native:electron
node apps/desktop/tests/world-map-3d/cr06c-bundle-audit.mjs
node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY
node apps/desktop/tests/world-map-3d/cr07-app-e2e.mjs
node apps/desktop/tests/world-map-3d/cr04-app-e2e.mjs
node apps/desktop/tests/world-map-3d/cr08-combined-e2e.mjs
```

## 8. Not done, on purpose

No merge, no push, no promotion of any candidate, no change to the authoritative mainline or any sealed branch, no start of M14. Whether and how to integrate this line into the mainline is the reviewer's decision.
