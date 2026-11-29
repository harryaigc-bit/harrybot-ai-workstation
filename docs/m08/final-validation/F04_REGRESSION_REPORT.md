# F04 — M02 → M07 Full Regression

- Stage: M08 Final Integration Validation, F04
- Branch: `feature/m08-f01-f08-final-validation`
- Base: `integration/m08` @ `b00b1e4`
- Prior checkpoints: F01 @ `15a28c0`, F02 @ `1affb7c`, F03 @ `02b065d`
- Command: `turbo test --force --concurrency=1` with an isolated cache
  (`TURBO_CACHE_DIR=.tmp/turbo-cache`), serial execution to avoid the previously
  observed Vitest RPC timeout / CPU oversubscription under high concurrency.
- Result: **34/34 turbo tasks successful, 0 cached (forced), overall exit 0**, wall time
  8m37s.

## Executive result

| Flag                      | Result                              |
| ------------------------- | ----------------------------------- |
| NEW_FUNCTIONAL_REGRESSION | 0                                   |
| Full-suite exit           | 0                                   |
| Packages/apps run         | 17 (15 packages + desktop + server) |
| Total tests passed        | **4641**                            |
| Total tests failed        | **0**                               |
| Total tests skipped       | 15 (all explained below)            |

## F04.1 Package-by-package results

| Unit (M-module)              |   Passed | Failed | Skipped |                  Files |  Exit |
| ---------------------------- | -------: | -----: | ------: | ---------------------: | ----: |
| error-codes (shared)         |        6 |      0 |       0 |                    1/1 |     0 |
| logger (shared)              |        9 |      0 |       0 |                    1/1 |     0 |
| shared-types (shared)        |       35 |      0 |       0 |                    1/1 |     0 |
| ipc-contracts (shared)       |       18 |      0 |       0 |                    2/2 |     0 |
| project-core (M02)           |      204 |      0 |       0 |                  12/12 |     0 |
| asset-core (M03)             |      231 |      0 |       0 |                  16/16 |     0 |
| character-core (M04)         |      133 |      0 |       0 |                    4/4 |     0 |
| story-engine (M05)           |      261 |      0 |       0 |                  13/13 |     0 |
| screenplay-engine (M06)      |      563 |      0 |       0 |                  18/18 |     0 |
| database (M02 infra)         |     1285 |      0 |      15 | 41/42 (1 file skipped) |     0 |
| database-entry-core (M07)    |     1095 |      0 |       0 |                  12/12 |     0 |
| location-core (M08 location) |      103 |      0 |       0 |                    4/4 |     0 |
| world-map-core (M08 map)     |      349 |      0 |       0 |                    8/8 |     0 |
| blocking-preview (M08)       |       43 |      0 |       0 |                    3/3 |     0 |
| ui (shared)                  |        1 |      0 |       0 |                    1/1 |     0 |
| apps/desktop (Electron)      |      300 |      0 |       0 |                  12/12 |     0 |
| apps/server                  |        5 |      0 |       0 |                    1/1 |     0 |
| **Total**                    | **4641** |  **0** |  **15** |                      — | **0** |

M02–M07 coverage therefore includes every required unit: project-core, asset-core,
character-core, story-engine, screenplay-engine, database, database-entry-core,
location-core, shared-types, error-codes, ipc-contracts and desktop, plus the additional
formal packages logger / ui / world-map-core / blocking-preview / server.

## F04.2 database-entry-core stability (3 consecutive runs)

`vitest run` executed three times back-to-back in `packages/database-entry-core`:

| Run | Exit | Test files     | Tests                  | Timeout |
| --- | ---- | -------------- | ---------------------- | ------- |
| 1   | 0    | 12 passed (12) | **1095 passed (1095)** | no      |
| 2   | 0    | 12 passed (12) | **1095 passed (1095)** | no      |
| 3   | 0    | 12 passed (12) | **1095 passed (1095)** | no      |

Count is stable at 1095 across all three runs with exit 0 and no timeout.

- `src/test-helpers/event-loop-yield.ts` is **retained** and is wired as the Vitest
  `setupFiles` entry (`vitest.config.ts` → `setupFiles: ['src/test-helpers/event-loop-yield.ts']`).
- No `forceExit`, `hookTimeout`, `testTimeout`, `300000` timeout patch, `global.gc`,
  `--expose-gc` or `--max-old-space-size` workaround exists anywhere in the package
  source/config (verified by repository search).

## Skipped tests (all accounted for)

- `packages/database/src/clients/native-sqlite.integration.test.ts` — **12 tests skipped
  in Node** because they load the native `better-sqlite3` binary whose
  `NODE_MODULE_VERSION` (137) does not match system Node v22 (127). This is the expected
  Node/Electron ABI split; these tests are the native-driver integration checks and are
  validated against the Electron-runtime ABI in F06. They are not skipped to hide a
  failure.
- `packages/database/src/services/backup-service.test.ts` — **3 conditionally-skipped
  tests** (environment-gated behaviour); unrelated to M08 changes.

No test was deleted, disabled, or converted to `.skip` during F01–F04.

## F04.3 Baseline / count-change explanation

Test counts changed only through added or **restored** coverage in F02/F03; nothing was
removed:

| Unit                |                      Baseline |                          Now |              Delta | Provenance                                                                                                                                       |
| ------------------- | ----------------------------: | ---------------------------: | -----------------: | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| database            | 1251 pass / 27 fail / 15 skip | 1285 pass / 0 fail / 15 skip | +34 pass, −27 fail | F03: 27 blocking-preset tests restored (were crashing on native ABI, now sql.js); +4 SpatialAnchor real-schema; +3 SceneEnv/Blocking real-schema |
| project-core        |                           200 |                          204 |                 +4 | F03 clone/restore contributor fail-fast atomicity tests                                                                                          |
| desktop             |            296 (at `b00b1e4`) |                          300 |                 +4 | F02 single-session ownership tests + parity/allowlist contract tests (fixed-count debt replaced, not weakened)                                   |
| database-entry-core |                          1095 |                         1095 |                  0 | unchanged; stable over 3 runs                                                                                                                    |
| all other units     |                             — |                            — |                  0 | unchanged                                                                                                                                        |

The database "increase" is therefore not new feature tests masking a regression: 27 of
the 34 are tests that **should always have been running** (they were erroring out before
F03), and the remaining 7 are explicit real-schema regression tests for the two genuine
F03 defects. There are zero count decreases anywhere, confirming no test was deleted or
silently skipped.

## F04.4 Completion

- Every package: passed, failed = 0, exit = 0 (skipped inventory above).
- NEW_FUNCTIONAL_REGRESSION = 0.
- No timeout, no `forceExit`, no concurrency-induced RPC failure under the mandated serial
  run.

F04 is a verification-only stage (no product code changed); this report is the F04
documentation checkpoint. Proceeding to F05 (Engineering Quality Gate).
