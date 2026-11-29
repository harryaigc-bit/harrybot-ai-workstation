# M13 Final Regression Report

Worktree `D:/hairuibo-worktrees/hairuibo-m13`, branch `integration/m13`. All logs and evidence are in `.tmp/m13/` (gitignored); nothing was written to the Desktop.

## 1. Clean baseline (before any M13 code)

Run in a separate detached worktree `.tmp/m13/baseline-tree` at the A00 commit `c1646e7` (= `m12-final` + M13 documents only), so that no in-progress edit could contaminate it.

| Item    | Result                                                                                             |
| ------- | -------------------------------------------------------------------------------------------------- |
| Command | `npx turbo run build typecheck lint test --force --concurrency=1`                                  |
| Tasks   | **96/96 successful, 0 cached, exit 0**, 26m33.6s                                                   |
| Tests   | **5317 passed, 0 failed**                                                                          |
| Log     | `.tmp/m13/logs/a00-baseline-serial.log` (install `.tmp/m13/logs/a00-baseline-install.log`, exit 0) |

## 2. Full regression at A08 (`929c7b1`)

Same command in the M13 worktree on the committed A08 tree; no file was edited during the run.

| Item       | Result                                                                                 |
| ---------- | -------------------------------------------------------------------------------------- |
| Tasks      | **104/104 successful, 0 cached, exit 0**, 22m51.863s (96 + 8 for the two new packages) |
| Tests      | **5384 passed, 0 failed, 0 skipped** (+67)                                             |
| Lint       | 0 errors, 0 warnings in every package                                                  |
| Typecheck  | exit 0 in every package                                                                |
| Build      | exit 0 in every package, Desktop `vite build` included                                 |
| Log        | `.tmp/m13/logs/a08-full-regression.log`                                                |
| Comparison | `.tmp/m13/artifacts/regression-comparison.json` (`scripts/m13/collect-regression.mjs`) |

| Package                          | Baseline |      A08 |       Δ |
| -------------------------------- | -------: | -------: | ------: |
| `@hairuibo/asset-core`           |      231 |      231 |       0 |
| `@hairuibo/blocking-preview`     |       43 |       43 |       0 |
| `@hairuibo/character-core`       |      133 |      133 |       0 |
| `@hairuibo/database`             |     1322 |     1322 |       0 |
| `@hairuibo/database-entry-core`  |     1095 |     1095 |       0 |
| `@hairuibo/desktop`              |      535 |      557 |     +22 |
| `@hairuibo/error-codes`          |        8 |        9 |      +1 |
| `@hairuibo/execution-domain`     |      new |       23 |     +23 |
| `@hairuibo/execution-production` |      new |       19 |     +19 |
| `@hairuibo/ipc-contracts`        |       40 |       42 |      +2 |
| `@hairuibo/location-core`        |      103 |      103 |       0 |
| `@hairuibo/logger`               |        9 |        9 |       0 |
| `@hairuibo/portfolio-domain`     |       23 |       23 |       0 |
| `@hairuibo/portfolio-production` |       83 |       83 |       0 |
| `@hairuibo/project-core`         |      243 |      243 |       0 |
| `@hairuibo/prompt-domain`        |       14 |       14 |       0 |
| `@hairuibo/prompt-engine`        |      104 |      104 |       0 |
| `@hairuibo/prompt-workspace`     |       18 |       18 |       0 |
| `@hairuibo/screenplay-engine`    |      563 |      563 |       0 |
| `@hairuibo/server`               |        5 |        5 |       0 |
| `@hairuibo/shared-types`         |       39 |       39 |       0 |
| `@hairuibo/story-engine`         |      261 |      261 |       0 |
| `@hairuibo/ui`                   |        1 |        1 |       0 |
| `@hairuibo/workflow-domain`      |       39 |       39 |       0 |
| `@hairuibo/workflow-production`  |       56 |       56 |       0 |
| `@hairuibo/world-map-core`       |      349 |      349 |       0 |
| **Total**                        | **5317** | **5384** | **+67** |

Every pre-existing package has the same or a higher count and no failure. Two existing test files were extended because M13 legitimately adds to what they enumerate (they were not weakened):

- `apps/desktop/src/main/ipc/project-lifecycle-registration.test.ts`: clone/import owners now include `m13`.
- `apps/desktop/src/preload/index.test.ts`: preload↔handler parity now includes the `execution` namespace and its channels.

**After the regression** only `apps/desktop/src/renderer/execution/execution.css` changed (task-row layout found in the Electron screenshots) plus two read-only scripts. Re-run: Desktop **557/557**, exit 0 (`.tmp/m13/logs/a08-desktop-post-css.log`); Desktop build exit 0; `prettier --check .` exit 0; the final Electron run below used this build.

## 3. Electron runtime (real app)

`scripts/m13/runtime-driver.mjs` drives the built Electron app (real Main/Preload/Renderer, sandboxed renderer, real project SQLite, real M12 mirror and the M13 runtime bridge). Projects were prepared fresh by `packages/execution-production/tests/prepare-electron-runtime.mjs` (real public M09/M10/M11 owners, real Director Core, `test_override` capability provenance). **The ComfyUI side is the authored stub server `scripts/m13/comfy-stub-server.mjs`, not ComfyUI.**

Final run `.tmp/m13/electron-runtime/run-agMLuD` — **PASS**, 2 application launches, 6 prompts received by the stub, page errors 0, console errors 0, fatal 0 (`.tmp/m13/artifacts/electron-runtime-result.json`, screenshots in `run-agMLuD/screens/`).

| Scenario         | Verified                                                                                                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Task creation    | Click **生成** on a Movie unit → task appears (等待中) and the notice 已创建生成任务 is shown.                                                                                                                                                            |
| Status updates   | The row moves to **状态：运行中** (ComfyUI queue hint) and **状态：完成** without reload; detail shows 6 recorded transitions 等待中 → 正在验证 → 准备就绪 → 运行中 → 正在处理输出 → 完成 and 打开结果.                                                   |
| Failure          | Stub reports an execution error → **状态：失败**, `EXECUTION_FAILED`, stage 运行中, retryable.                                                                                                                                                            |
| Retry            | **重新执行** creates a new task (attempt 2, `retryOfTaskId` = failed task) that completes; the failed task stays as history.                                                                                                                              |
| Cancel           | **取消任务** while queued → **状态：已取消**; the stub's queue no longer holds it.                                                                                                                                                                        |
| Restart recovery | App closed while a task was **RUNNING**; the stub finished it meanwhile; the app was relaunched, ComfyUI reconnected by itself, the project was reopened and the task became **完成** with its result file. All 5 tasks of the project were still listed. |
| Short drama      | A Short Drama project runs the identical pipeline to 完成.                                                                                                                                                                                                |
| Chinese UI       | The page's visible UI text contains no English words besides ComfyUI, model ids and numbers (prompt previews and ids are content and excluded).                                                                                                           |

Defect found by the Electron run and fixed: with an environment-configured endpoint (`HAIRUIBO_COMFYUI_HOST/PORT`) the M12 mirror classified its own initial `about:blank` placeholder as a foreign navigation and stayed **无法连接** after startup, so after an application restart ComfyUI never reconnected and recovery could not proceed. Fix in `comfy-views.ts` (`classifyMirrorNavigation`, Main only, M12 UI untouched) with a unit test.

## 4. Live ComfyUI

**NOT_TESTED_LIVE.** No live ComfyUI generation was executed. The audited M11 packages run MiniMax H3 through ComfyUI API nodes that require the user's ComfyUI account and spend credits, and the user's remote ComfyUI 0.3.67 lacks the H3 core nodes (`docs/m12/M12_REMOTE_COMFYUI_COMPATIBILITY.md`). Such a run needs the user's explicit permission.

## 5. Preservation

`scripts/m13/final-audit.mjs` (evidence `.tmp/m13/artifacts/final-audit.json`):

- All eight seal tags (`m09`…`m12`, both names) have unchanged tag objects and targets; no M13 tag exists.
- Every earlier migration module is byte-identical; `builtin-migrations.ts` changed only by one import and two list entries; one migration file added.
- M12 UI files (renderer page, overlay, overlay preload, ComfyUI preload API) are unchanged.
- No import of private Director Core paths (`dist`/`src`, `provider-architecture`) in any changed file; the pinned Core archive SHA256 is unchanged; `vendor/` and `metadata/` are unchanged.
- No changed source refers to a Desktop path.

```
NEW_FUNCTIONAL_REGRESSION=0
FULL_REGRESSION=104/104 tasks, 0 cached, exit 0; 5384/5384 tests
BASELINE=96/96 tasks, 0 cached, exit 0; 5317/5317 tests
ELECTRON_RUNTIME=PASS (authored ComfyUI stub)
LIVE_COMFYUI_EXECUTION=NOT_TESTED_LIVE
```
