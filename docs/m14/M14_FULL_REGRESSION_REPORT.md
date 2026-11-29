# M14 Full Regression Report

> **Update after the project-free startup correction (D-10).** The numbers below the line "Original run" are the first full regression (before the correction, preserved unchanged). The final production code (`integration/m14` @ `82db966`) was verified again from scratch:
>
> | Final run        | Result                                                                                                                                                                                                                                                                                                        |
> | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
> | Command          | `npx turbo run build typecheck lint test --force --concurrency=1` (one single pass, no overlap)                                                                                                                                                                                                               |
> | Result           | **Exit code 0 · 104 / 104 tasks successful · 0 cached · 0 failed tests**                                                                                                                                                                                                                                      |
> | Desktop package  | 164 files / 1844 tests (1829 before the correction)                                                                                                                                                                                                                                                           |
> | Electron runtime | 9 / 9 scripts PASS on the same code, run just before the regression (the new `startup-runtime-smoke.mjs` included)                                                                                                                                                                                            |
> | Flake noted      | In an earlier suite run `prompts-runtime-smoke.mjs` failed once (a restored 电影台 brief came back empty after a platform round trip); it passed in two immediate reruns and in the final suite. A race between typing and the platform switch is possible and not excluded; it is recorded here, not hidden. |
> | Log              | `.tmp/m14/logs/full-regression.log`                                                                                                                                                                                                                                                                           |

---

## Original run (before the correction)

**Status: AUTOMATED_TEST_PASS (not `USER_ACCEPTANCE_PASS`).**

| Item            | Value                                                                                 |
| --------------- | ------------------------------------------------------------------------------------- |
| Command         | `npx turbo run build typecheck lint test --force --concurrency=1`                     |
| Branch / commit | `integration/m14` @ `3bdd4eb`, clean working tree                                     |
| Result          | **Exit code 0 · 104 / 104 tasks successful · 0 cached · 0 failed tests** (≈ 16 min)   |
| Prettier        | `prettier --check .` passes (enforced by the pre-commit hook on every commit)         |
| Log             | `.tmp/m14/logs/full-regression.log` (ANSI-stripped copy: `full-regression.clean.log`) |
| Native ABI      | Node ABI for the regression; Electron ABI only inside the runtime smokes              |

## Honest notes about the runs

1. **First attempt failed (1 task of 95)**: `@hairuibo/prompt-workspace#test` — `A13 fixed native Script/Character…` could not write its proof file because the untracked folder `.tmp/m09/artifacts` did not exist in this worktree (`ENOENT … .tmp\m09\artifacts\a13-e2e-proof.json`). It is an environment precondition of that sealed test, not a product defect. The folder was created (artifacts live only under the project `.tmp/`) and the full command was run again from the start. The failed log is kept as `full-regression-run1-failed.log`.
2. **The log of the final attempt contains two interleaved passes.** A background launcher of the second attempt, which looked as if it had not started, did start later; two forced runs of the same command overlapped for about 15 minutes. Both finished with `Tasks: 104 successful, 104 total · Cached: 0 cached, 104 total` and `EXIT=0` (15 m 52 s and 15 m 43 s). The overlap did not produce a failure in either; a single clean run was not repeated.
3. The task count rose from 95 to 104 because Turbo stops scheduling after the first failure in the first attempt.

## Test counts of this run (Vitest / node:test, from the log)

| Package                         | Tests          | Package                          | Tests          |
| ------------------------------- | -------------- | -------------------------------- | -------------- |
| `@hairuibo/desktop`             | 1829           | `@hairuibo/story-engine`         | 261            |
| `@hairuibo/database`            | 1590           | `@hairuibo/project-core`         | 244            |
| `@hairuibo/database-entry-core` | 1095           | `@hairuibo/character-core`       | 158            |
| `@hairuibo/screenplay-engine`   | 563            | `@hairuibo/location-core`        | 103            |
| `@hairuibo/world-map-core`      | 426            | `@hairuibo/prompt-engine`        | 69 (+ 35 node) |
| `@hairuibo/ipc-contracts`       | 62             | `@hairuibo/shared-types`         | 58             |
| `@hairuibo/workflow-production` | 56 (node:test) | `@hairuibo/blocking-preview`     | 43             |
| `@hairuibo/workflow-domain`     | 39             | `@hairuibo/execution-production` | 25 (node:test) |
| `@hairuibo/execution-domain`    | 23             | `@hairuibo/portfolio-domain`     | 23             |
| `@hairuibo/prompt-domain`       | 14             | `@hairuibo/prompt-workspace`     | 9 (node:test)  |
| `@hairuibo/error-codes`         | 9              | `@hairuibo/server`               | 5              |
| `@hairuibo/ui`                  | 1              | all others                       | no tests       |

The desktop package grew with M14 (renderer, overlay bridge and execution store tests included); no historical count was used as proof — these are the counts of this run.

## M14 changes that touch shared surfaces (for the regression reader)

- Additive DB migrations `m14_c01…c03` (character profile / collection scope / action link) — migration native tests in `@hairuibo/database`.
- `@hairuibo/ipc-contracts`: additive members only (character profile / platform / action link channels' payloads; overlay `TASKS` + `TASKS_CHANGED`; `theme` on the ComfyUI layout / overlay context; app-preference video position channels). Existing channels unchanged.
- Main: window controls (frameless), overlay task bridge, execution handlers accept an optional overlay bridge. M13 channels remain refused to the overlay.
- Sealed domains (World Map, Director Core, M11 workflow, M13 execution engine, FACS data) are not modified.
