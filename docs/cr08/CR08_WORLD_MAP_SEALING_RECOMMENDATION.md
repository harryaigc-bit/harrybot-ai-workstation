# CR-08 — WorldMap sealing recommendation

Executor: Claude Code (Sonnet 5.5). Date: 2026-10-18. Companion of `CR08_FINAL_INTEGRATION_AUDIT.md` (all evidence and the requirement tables are there). This document states a recommendation only: **nothing was sealed, tagged, merged or pushed.**

## 1. Recommendation

```
READY_TO_SEAL
```

for the **WorldMap milestone as scoped by CR-06c, CR-07 and CR-04 B14**, subject to the reviewer's acceptance of the limitations in §4 and the conditions in §5. The matching flag is `CR08_WORLD_MAP_SEALING=READY_FOR_REVIEW`: the executor's conclusion is positive, and it still needs an independent reviewer, because no second person and no second machine has confirmed it.

## 2. What is recommended for sealing

| Item                                         | Value                                                                                                                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Branch                                       | `feature/cr08-world-map-integration-acceptance` (worktree `D:/hairuibo-worktrees/hairuibo-cr08-integration`)                                                                                                                                                             |
| Code that was tested                         | **`c0a3b132cf51853605a2ed6534c289e6ba4f0a7a`**                                                                                                                                                                                                                           |
| Branch tip at the time of the recommendation | the report-only commit that adds this file and the audit (`git log -1`), after the archive commit `9d4d4f9e9c321579e9b0a0c9a74daa4597779d3a`. Everything after `c0a3b13` changes only `docs/cr08/`; `git diff --name-only c0a3b13 HEAD -- . ':!docs'` lists **0** files. |
| Product source                               | byte-identical to the CR-04 code candidate `e21af01`; the branch contains CR-06c (`21d2b54`), CR-07 (`e4da673`) and CR-04 B14 (`e21af01`) in one linear history, with `main` as an ancestor                                                                              |

## 3. Why

1. **Integration is real, not inferred.** All three implementations are ancestors of the candidate (25 commits `21d2b54..c0a3b13`, no merge commits, `main` an ancestor, nothing missing), and the source shows them wired together: packages carry CR-07 objects and reuse its scene rules, the CR-07 editor is hosted by the CR-06c preview host behind its session guard, the shipped capability is `view3d = READY`, packages are written as `1.1.0`.
2. **Every acceptance requirement has evidence on the identified candidate** — 5 of 5 for CR-06c, 5 of 5 for CR-07, 7 of 7 for CR-04, 8 of 8 combined scenarios — combining native/unit suites (6565 tests, 0 failed, 0 skipped, one uninterrupted run, exit 0), 10 CR-06c E2E runs, the CR-07 and CR-04 E2E suites and three combined round trips, all exit 0, all on `c0a3b13`.
3. **The one open anomaly of the earlier CR-08 report is explained**: the camera-input failure was caused by input outside the test driver (hash-exact reproduction; direct capture of the foreign wheel events); no input-guard defect was found by exact-camera unit tests, 150 seeded sequences against an independent oracle, and a real-app step that detects a deliberately broken guard. The production code was not changed by that investigation.
4. **No acceptance blocker remains.** Each known limitation is either fail-closed and tested, or out of the scope of the milestone, and is classified below as a future authorized task.
5. **The evidence is honest about its edges**: failures, discarded runs, invalid mutant attempts, mislabelled result copies, wording errors in earlier reports and unproven causes are all recorded (audit §3, §4, §7, §8).

## 4. Known limitations and their classification

| #   | Limitation                                                                                                                                | Classification                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| L1  | No general cross-project asset workflow; only exact destination assets or verified package bytes satisfy a dependency                     | future authorized task — **not a blocker**                             |
| L2  | Multi-file glTF companions are not tracked as dependencies (`selfContained` describes tracked dependencies only)                          | future authorized task — **not a blocker**, reviewer attention         |
| L3  | `replacedBackup` is returned through IPC but not saved as a file by the UI                                                                | future authorized task — **not a blocker**, highest follow-up priority |
| L4  | GLB/glTF model loading is not implemented; primitive fallback is drawn                                                                    | future authorized task — **not a blocker**                             |
| L5  | Test windows take physical input; 4 runs lost their window and 1 hung during recorded physical input; cause of a lost window not captured | future authorized task — **not a blocker**                             |
| L6  | Historical toolbar-layout anomaly "A" never instrumented; cause unproven                                                                  | future authorized task — **not a blocker**                             |

The reasoning for each classification is in audit §7. No scope was expanded and nothing was implemented to address any of them.

## 5. Conditions and decisions that belong to the reviewer (not done by the executor)

1. **Accept or reject the limitations** of §4, especially L2 (a `.gltf` package could report `selfContained = true` while its companion files are separate assets) and L3 (the overwrite safety net is invisible to the user).
2. **Decide how raw evidence is preserved.** Logs, result files and screenshots are in the git-ignored `.tmp/` of the worktree; the audit lists SHA-256 prefixes of the key files. If the evidence must outlive the worktree it has to be archived (not authorized or done here). The result JSON copies named `cr07-e2e-result.json`, `cr04-e2e-result.json` and `combined-N-result.json` in `.tmp/cr08/followup/final-e2e*/` are **mislabelled** (CR-06c results) and must not be used; use the `.log` files and the live result files named in audit §3.
3. **Optional reproduction on an idle desktop** (the real-app suites open visible windows and take physical input): `pnpm native:node` → `pnpm turbo typecheck lint build --force --continue` → `pnpm exec prettier --check .` → `pnpm turbo test --force --continue --concurrency=1`; then `pnpm native:electron` → `node apps/desktop/tests/world-map-3d/cr06c-bundle-audit.mjs` (stages the snapshot the CR-06c E2E runs) → `cr06c-app-e2e.mjs --expect READY`, `cr07-app-e2e.mjs`, `cr04-app-e2e.mjs`, `cr08-combined-e2e.mjs` (all under `apps/desktop/tests/world-map-3d/`).
4. **Integration mechanics and the meaning of "seal".** The directive does not define the sealing action. Facts the reviewer needs: `main` (`9aaea62`) is an ancestor of the candidate (350 commits ahead of it at `c0a3b13`, 0 behind), so a fast-forward would be possible; no tag name or release process was specified, none was created. Merge, push and tag require explicit authorization.
5. **Any further change to non-documentation files after `c0a3b13` invalidates this recommendation** until the gates and the real-app sequence are rerun on the new tip.

## 6. What would change the recommendation to NOT_READY_TO_SEAL

- A failing gate or E2E suite on a **desktop with no physical input** at the tested code (a failure with recorded interference is classified as environment, see audit §7 L5, and is rerun, not ignored).
- A non-documentation change after `c0a3b13` without a rerun.
- A reviewer's decision that L2 or L3 must be solved inside this milestone — that would be a new authorized implementation task, not a sealing step.
- A finding that the evidence files do not match the fingerprints in audit §6.

## 7. Suggested future authorized tasks (none started)

| Priority | Task                                                                                                | Non-goals                                                  |
| -------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1        | L3 — offer to save the `replacedBackup` package to a file before/after an overwrite                 | no change to the package format or the overwrite semantics |
| 2        | L2 + L4 — model loading together with companion-file dependency tracking and honest `selfContained` | no WorldMap feature beyond model display                   |
| 3        | L5 — click-through/inactive test windows for the real-app drivers, validated on an idle machine     | no change to product code                                  |
| 4        | L6 — instrument and reproduce the toolbar-scroll anomaly (the recorder already logs foreign wheels) | none                                                       |
| 5        | L1 — a supported cross-project asset workflow, only if the product needs it                         | no implicit resolution without exact integrity data        |

## 8. Flags

```
CR08_CR06C_INTEGRATED=PASS
CR08_CR07_INTEGRATED=PASS
CR08_CR04_INTEGRATED=PASS
CR08_COMBINED_E2E=PASS
CR08_FINAL_AUDIT=COMPLETE
CR08_WORLD_MAP_SEALING=READY_FOR_REVIEW
CR08_MAINLINE_INTEGRATED=NO
M14_STARTED=NO
```
