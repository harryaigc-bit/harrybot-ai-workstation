# Pre-M14 Full Regression Report

## 1. Final result

| Item                                                          | Value                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Command                                                       | `npx turbo run build typecheck lint test --force --concurrency=1`                         |
| Code HEAD tested                                              | `5d7dfc63d746cb8af86242899dc18cbc0c6e2224` (`5d7dfc6`; later commits only change `docs/`) |
| Exit code                                                     | **0**                                                                                     |
| Tasks                                                         | **104 successful, 104 total**                                                             |
| Cached tasks                                                  | **0**                                                                                     |
| Duration                                                      | 11m 0s                                                                                    |
| Tests passed                                                  | **5741**                                                                                  |
| Tests failed                                                  | **0** (no package line reports a failure)                                                 |
| Baseline (G-01 / G-02 final run, 104 tasks, 0 cached, exit 0) | 5574 passed                                                                               |
| Delta                                                         | **+167**                                                                                  |
| Prettier                                                      | `prettier --check .` passes (pre-commit hook on every commit)                             |
| Log                                                           | `.tmp/pre-m14-complete/regression.log` (not committed)                                    |

Each package is counted once, from its own `Tests N passed` (vitest) or `ℹ pass N` (node:test) summary line; no log is added twice. Counting script: `scripts/pre-m14/regression-counts.mjs <baseline.log> <current.log>`.

## 2. Per-package comparison with the verified G-01 / G-02 baseline

| Package              | Baseline | Final | Delta |
| -------------------- | -------: | ----: | ----: |
| asset-core           |      251 |   251 |    +0 |
| blocking-preview     |       43 |    43 |    +0 |
| character-core       |      133 |   137 |    +4 |
| database             |     1333 |  1393 |   +60 |
| database-entry-core  |     1095 |  1095 |    +0 |
| desktop              |      646 |   745 |   +99 |
| error-codes          |        9 |     9 |    +0 |
| execution-domain     |       23 |    23 |    +0 |
| execution-production |       25 |    25 |    +0 |
| ipc-contracts        |       60 |    60 |    +0 |
| location-core        |      103 |   103 |    +0 |
| logger               |        9 |     9 |    +0 |
| portfolio-domain     |       23 |    23 |    +0 |
| portfolio-production |       83 |    87 |    +4 |
| project-core         |      243 |   243 |    +0 |
| prompt-domain        |       14 |    14 |    +0 |
| prompt-engine        |      104 |   104 |    +0 |
| prompt-workspace     |       18 |    18 |    +0 |
| screenplay-engine    |      563 |   563 |    +0 |
| server               |        5 |     5 |    +0 |
| shared-types         |       39 |    39 |    +0 |
| story-engine         |      261 |   261 |    +0 |
| ui                   |        1 |     1 |    +0 |
| workflow-domain      |       39 |    39 |    +0 |
| workflow-production  |       56 |    56 |    +0 |
| world-map-core       |      395 |   395 |    +0 |

Packages with a non-zero delta: `character-core` +4 (relations), `database` +60 (library catalog, relation, cast and work-link migrations and constraints), `desktop` +99 (native suites for G-01b, G-03, G-06, G-07, G-08, G-11 profile / cast / work link, R-6 / R-13, G-12 and the parity tests), `portfolio-production` +4 (work lock rollback, repeat, adoption and isolation).

## 3. Runs before the final one (all root causes fixed or explained)

| Run                        | Result                                    | Root cause                                                                                                                                                                                | Fix                                                                                                                   |
| -------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Early partial runs (twice) | stopped by hand at the build / lint stage | production code was still changing (G-11 cast, then the 作品 link)                                                                                                                        | none needed; superseded                                                                                               |
| Run 1 (91 tasks)           | failed: `prompt-workspace#test`           | a sealed M09 test writes `.tmp/m09/artifacts/a13-e2e-proof.json` into a gitignored folder that exists in the old worktree but not in a fresh one; the test does not create it             | created the folder inside the project (environment, not code); the whole run was repeated                             |
| Run 2 (104 tasks)          | failed: 1 desktop test                    | my own test `pre-m14-g11-story-profile` looped over _all_ write channels of the group after the group gained the cast and Beat-title channels, with request bodies for the first two only | test corrected to the two channels it covers; rollback / duplicate-prevention tests added; the whole run was repeated |
| Final run                  | **passed**                                | —                                                                                                                                                                                         | —                                                                                                                     |

Logs of the failed runs: `.tmp/pre-m14-complete/regression-run1-m09-dir-missing.log`, `regression-run2-story-profile-test-bug.log`.

## 4. Electron smoke on the same code

| Item                            | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code                            | the committed `5d7dfc6` build produced by the regression's own build step                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ABI                             | `pnpm native:electron` before, `pnpm native:node` after (both ran `[native] done.`); the repository is back on the Node ABI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Runs                            | two launches of the built app with a restart, isolated `userData` under `.tmp/pre-m14-complete/electron-runtime/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| API endpoint                    | a loopback mock server inside the smoke script; no network, no charge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Result                          | **PASS**, no page error, console error or fatal output                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Covered                         | Movie project and Short Drama project; close / reopen after restart; `safeStorage` credential; provider connection test (`CONNECTED`) and refusal of an insecure cloud address; screenplay document, blocks, checkpoint, edit, restore; character relations; character AI "not available"; library overview, category, entry; story profile, scene purpose, Beat title, cast with 关联场次; 作品 create, category lock, repeat refused, rename, bound collection and 作品集 work present; asset import → terrain bind → normalize → elevation refusal; portfolio `create-work`; World Map list and limits after restart; terrain pin `PINNED_CURRENT` after restart |
| Persisted-data check (Node ABI) | PASS: 36 production migrations in both projects; relation, script, cast, profile, Beat title, work-link rows; registry rows; provider row; one credential ciphertext file; the API key found in none of 67 files                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Evidence                        | `.tmp/pre-m14-complete/artifacts/electron-smoke.log`, `electron-runtime-result.json`, `runtime-verify.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
