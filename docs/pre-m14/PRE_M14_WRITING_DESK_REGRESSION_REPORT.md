# Pre-M14 Writing Desk — Full Regression Report

## 1. Final result

| Item                                                                                     | Value                                                                                     |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Command                                                                                  | `npx turbo run build typecheck lint test --force --concurrency=1`                         |
| Code HEAD tested                                                                         | `9352349ab687e9f75ea023b3b06fd38c8ec4d4c3` (`9352349`; later commits change only `docs/`) |
| Exit code                                                                                | **0**                                                                                     |
| Tasks                                                                                    | **104 successful, 104 total**                                                             |
| Cached tasks                                                                             | **0**                                                                                     |
| Duration                                                                                 | 10m 41s                                                                                   |
| Tests passed                                                                             | **5757**                                                                                  |
| Tests failed                                                                             | **0**                                                                                     |
| Baseline (verified Pre-M14 complete remediation, `5d7dfc6`: 104 tasks, 0 cached, exit 0) | 5741 passed                                                                               |
| Delta                                                                                    | **+16**                                                                                   |
| Typecheck, ESLint, build                                                                 | part of the same command, all successful                                                  |
| Prettier                                                                                 | `prettier --check .` passes (pre-commit hook on every commit)                             |
| Log                                                                                      | `.tmp/pre-m14-writing-desk/regression.log` (not committed)                                |

Each package is counted once from its own summary line (`scripts/pre-m14/regression-counts.mjs <baseline.log> <current.log>`).

## 2. Per-package comparison with the verified baseline

| Package              | Baseline | Final | Delta |
| -------------------- | -------: | ----: | ----: |
| asset-core           |      251 |   251 |    +0 |
| blocking-preview     |       43 |    43 |    +0 |
| character-core       |      137 |   137 |    +0 |
| database             |     1393 |  1398 |    +5 |
| database-entry-core  |     1095 |  1095 |    +0 |
| desktop              |      745 |   756 |   +11 |
| error-codes          |        9 |     9 |    +0 |
| execution-domain     |       23 |    23 |    +0 |
| execution-production |       25 |    25 |    +0 |
| ipc-contracts        |       60 |    60 |    +0 |
| location-core        |      103 |   103 |    +0 |
| logger               |        9 |     9 |    +0 |
| portfolio-domain     |       23 |    23 |    +0 |
| portfolio-production |       87 |    87 |    +0 |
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

No package is below its baseline. `database` +5 (Writing Desk migration suite and its constraint / cascade cases), `desktop` +11 (the Writing Desk native suite; the parity tests count the 23 new channels without adding tests).

## 3. Focused checks before the full run

| Check                                                                                                                                                                  | Result                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Writing Desk migration suite + sealed M05 / M06 down-migration tests + all `database` migration tests                                                                  | 21 files, 214 tests, green (the first attempt failed: foreign keys to tables the sealed down migrations drop early; fixed by triggers, design §19) |
| Writing Desk native suite                                                                                                                                              | 11 / 11                                                                                                                                            |
| Parity tests (`handlers.test.ts`, `preload/index.test.ts`)                                                                                                             | green with the 23 new channels                                                                                                                     |
| `ipc-contracts` (incl. "every registered error code has a specific Chinese message"), `error-codes`, `story-engine`, `asset-core`, `database` lint / typecheck / tests | green                                                                                                                                              |
| Mutation check (remove `STORY_NOTE` from the Asset contributor)                                                                                                        | the lifecycle test fails, then passes again after restoring                                                                                        |

## 4. Electron smoke on the same code

| Item                            | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ABI                             | `pnpm native:electron` before, `pnpm native:node` after (both `[native] done.`); the repository is back on the Node ABI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Runs                            | two launches of the built app with a restart; isolated `userData` under `.tmp/pre-m14-writing-desk/electron-runtime/`; no AI endpoint configured or contacted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Result                          | **PASS**, no page error, console error or fatal output                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Covered                         | IPC error display with no project; Movie project (作品 lock, outline, two characters, relation, location, imported Asset): world rule / faction with member and place / superseded setting, forged `origin` refused, events with chronological and derived narrative order, character state change with relation and state references and a refused mismatching state, research note with Asset attachment, comment resolved, refused double anchor, overview, read-only reopen (reads work, write refused: 当前项目以只读方式打开，不能修改); Short Drama project on its own story (cross-story access answers 故事不存在); restart; every record, order and overview still equal; both projects apart |
| Persisted-data check (Node ABI) | PASS: 37 production migrations in both projects; Writing Desk rows (Movie: 3 world entries, 2 links, 2 events, 3 event links, 1 arc point, 2 notes; Short Drama: 1 / 1 / 1 / 1); every row inside its project and story; one `STORY_NOTE` Asset reference; `PRAGMA foreign_key_check` empty; nothing written by the Renderer has origin other than USER                                                                                                                                                                                                                                                                                                                                                 |
| Evidence                        | `.tmp/pre-m14-writing-desk/electron-smoke.log`, `artifacts/electron-runtime-result.json`, `artifacts/runtime-verify.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
