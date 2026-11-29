# M13-A09 Targeted Audit Report

Scope: the narrowly scoped final audit requested before M13 sealing. No M14 work, no seal tags, no UI redesign, no paid H3 generation, no change to historical tags. Logs and evidence are under `.tmp/m13/` (gitignored); nothing was written to the Desktop.

## 1. Repository state

| Item                  | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audit baseline        | The instruction expected `929c7b1` as the latest A08 commit. The actual A08 HEAD was **`f5801da`**, a second A08 commit on top of `929c7b1` with the reports, two read-only scripts and one style-only change (`execution.css`, task-row layout). The A08 full regression (104/104, 5384 tests) ran at `929c7b1`; after it only `execution.css` changed, followed by Desktop 557/557 and the final Electron run, as recorded in the A08 regression report. Working tree clean at `f5801da`. |
| A09 HEAD              | **`6021918`** `M13-A09-audit: targeted-only cancellation and transient-failure recovery` (code + tests), followed by this documentation commit.                                                                                                                                                                                                                                                                                                                                             |
| Seal tags             | `m09-final`, `M09-FINAL-SEALED`, `m10-final`, `M10-FINAL-SEALED`, `m11-final`, `M11-FINAL-SEALED`, `m12-final`, `M12-FINAL-SEALED`: tag objects and targets equal the A00 evidence. No M13 tag (`scripts/m13/final-audit.mjs`, `.tmp/m13/artifacts/a09-final-audit.json`).                                                                                                                                                                                                                  |
| Historical migrations | All 7 earlier milestone migration modules byte-identical; `builtin-migrations.ts` differs from `m12-final` only by one import and two list entries; one file added (`m13-execution-migration.ts`).                                                                                                                                                                                                                                                                                          |
| M12 Main startup fix  | Isolated to `apps/desktop/src/main/comfyui/comfy-views.ts` (+20/−5): the pure `classifyMirrorNavigation` ignores only the workstation's own `about:blank` placeholder; tested by `comfy-navigation.test.ts` (2 tests). M12 UI files unchanged.                                                                                                                                                                                                                                              |
| Regression evidence   | A08: `.tmp/m13/logs/a08-full-regression.log` at `929c7b1`. A09: `.tmp/m13/logs/a09-full-regression.log` at `6021918` (section 6).                                                                                                                                                                                                                                                                                                                                                           |

## 2. Running-task cancellation — defects confirmed and fixed

**Evidence.** The local ComfyUI server source (`ComfyUI-master/server.py`, version `0.33.0`, read only) implements `POST /interrupt` as follows. With `prompt_id` in the body, it interrupts only when that prompt is the one currently running and otherwise does nothing. Without `prompt_id` it interrupts globally. A server that predates this handling ignores the body, so an interrupt carrying `prompt_id` still stops whatever is running there. ComfyUI exposes no feature flag for targeted interruption (`/features` lists frontend/WebSocket flags only), and the bundled OpenAPI spec describes a deployment variant whose `/api/interrupt` "cannot target a specific job". `POST /queue {"delete": [id]}` removes only that pending prompt.

**Findings in the A08 implementation:**

1. **Risk of global interruption (real).** `ComfyRuntimeAdapter.cancel` sent `/api/interrupt` with `prompt_id` after a queue snapshot. On a server without targeted support, that interrupt would stop any running prompt, including another task. Even with a fresh snapshot, the task could finish before the interrupt arrived, letting another prompt start.
2. **False CANCELLED (real).** The adapter returned `CANCELLED` right after sending the interrupt. A task that finished in that window was then marked CANCELLED although ComfyUI completed it.
3. **Unconfirmed local cancel (real).** When ComfyUI was unreachable, the service still marked a RUNNING task CANCELLED ("未能通知 ComfyUI 停止"), so a job that later completed on ComfyUI was recorded as cancelled.

**Fixes (production):**

- `comfy-runtime-api.ts`: `TARGETED_INTERRUPT_MIN_VERSION = '0.33.0'` (the version whose `server.py` was verified) and `supportsTargetedInterrupt(version)`. The version comes from `/api/system_stats`.
- `ComfyRuntimeAdapter.cancel` handles each case as follows:
  - Queued: removed by prompt id, then re-checked; if it started meanwhile, the running branch applies.
  - Running on a verified server: targeted interrupt.
  - Running on an older or unknown server: **no request is sent**, outcome `NOT_SUPPORTED`.
  - After an interrupt, `CANCELLED` is reported only when `/history` shows `execution_interrupted`. A success or failure there yields `NOT_ACTIVE`; still running yields `REQUESTED`.
- `RuntimeCancelOutcome` (domain) is now `CANCELLED | REQUESTED | NOT_ACTIVE | NOT_SUPPORTED`.
- `ExecutionService.cancel` marks a submitted task CANCELLED only after confirmation, or when ComfyUI no longer knows the prompt. Each other case returns a Chinese `HAIRUIBO_EXE_E_0006` error and leaves the task RUNNING:
  - ComfyUI unreachable or connected to another endpoint: 无法连接执行此任务的 ComfyUI，不能确认任务状态，任务未取消。请连接后重试。
  - Communication interrupted: 与 ComfyUI 的通信中断，不能确认任务状态，任务未取消。请稍后重试。
  - Targeted stop not supported: 当前 ComfyUI 版本不支持只停止这一个正在运行的任务。为避免影响其他任务，未执行取消，请在 ComfyUI 中手动停止。
  - Finished successfully: 任务已在 ComfyUI 完成，正在保存结果，不能取消。
  - Finished with a failure: 任务已在 ComfyUI 中结束，正在更新状态，不能取消。

  `REQUESTED` returns the still-RUNNING task, and polling records the interruption (note 任务已在 ComfyUI 中被中断). The page shows 已请求 ComfyUI 停止此任务，正在等待确认。 instead of 任务已取消。

- Timeout: the best-effort stop uses the same targeted path, and the failure detail states when ComfyUI did not confirm the stop (…它可能仍在 ComfyUI 中运行。).
- The authored stub (`scripts/m13/comfy-stub-server.mjs`) now models `server.py` exactly: targeted vs legacy interrupt, reported version, and a hook to race completion against an interrupt.

**Tests added:**

- `apps/desktop/src/main/comfyui/comfy-runtime-cancel.test.ts` (6, real HTTP to the stub):
  - version gate;
  - cancelling queued A leaves B queued with no interrupt request;
  - cancelling running A interrupts only A, and B later runs to success;
  - a completed A gives `NOT_ACTIVE` with no interrupt request;
  - completion racing the interrupt (A finishes, B starts, nothing interrupted, `NOT_ACTIVE`);
  - legacy `0.3.67` and unknown versions give `NOT_SUPPORTED` with zero interrupt requests, A and B untouched, and a queued task still precisely deletable.
- `packages/execution-production/tests/a09-cancel-recovery.test.mjs`, cancellation part:
  - NOT_SUPPORTED, unreachable, communication error and other-endpoint cases each give a Chinese error, and the task stays RUNNING with transitions unchanged;
  - a task that finished with a failure is not cancelled, and polling records `EXECUTION_FAILED`;
  - REQUESTED keeps RUNNING, then polling records CANCELLED;
  - a timeout records an unconfirmed stop.
- The existing cancel-race test (cancel during an in-flight submission) still passes. Its expected note now reads 用户取消，ComfyUI 已确认停止此任务.

**Consequence for the user's environment:** the remote ComfyUI recorded in M12 reports `0.3.67`, below the verified version. There, a _running_ task is not stopped automatically; the user gets the Chinese explanation and stops it in ComfyUI. Queued tasks can still be cancelled precisely. This is deliberately conservative: support may exist in some versions before `0.33.0`, but it could not be verified.

## 3. Status recovery — one defect confirmed and fixed

**Finding (real):** while ComfyUI stayed "connected" (the mirror page loaded), a network error from `/history` or `/queue`, or while downloading an output, threw `PROVIDER_UNAVAILABLE` from the poll step, and the service recorded a permanent `FAILED`. A temporary disconnection therefore became a permanent task failure.

**Fix:** `execution-polling.ts` treats `PROVIDER_UNAVAILABLE` during status polling and output collection as transient. The task stays RUNNING or PROCESSING_OUTPUT and the next step retries; collection is idempotent per output. Collection also waits while the connected endpoint differs from the task's endpoint.

Verified, with tests where coverage was missing (`a09-cancel-recovery.test.mjs` plus the existing `service.test.mjs` and `execution-main-service.test.ts`):

| Requirement                                       | Evidence                                                                                                                                                                                                                                                                     |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Temporary network loss is not a permanent failure | 6 polls with network errors → still RUNNING; network errors neither count as nor reset `UNKNOWN`.                                                                                                                                                                            |
| Disconnection / endpoint mismatch protected       | No status query at all while disconnected or while another address is connected; the task stays RUNNING (overall 3-hour timeout still applies).                                                                                                                              |
| Reconnection resumes polling and recovery         | After reconnection the task completes; two output-download network failures keep PROCESSING_OUTPUT and the third step completes with exactly one result asset.                                                                                                               |
| Three consecutive UNKNOWN                         | Only "ComfyUI no longer knows this prompt" reports from a reachable server count; the third gives a truthful, retryable `EXECUTION_FAILED`.                                                                                                                                  |
| Terminal tasks are never restarted or resubmitted | COMPLETED, CANCELLED and FAILED tasks are unchanged after restart, `recover` and three ticks; no `prepare` or `submit` call.                                                                                                                                                 |
| Recovery creates no duplicate remote jobs         | After a restart a RUNNING task is polled with its original execution id and completes; a task caught in READY becomes `INTERRUPTED` (ComfyUI 可能已收到此任务), never resubmitted; submit count unchanged. Electron: close while running → relaunch → completed (section 6). |
| Source mismatch protected                         | Unchanged: re-resolution against M11/M10/M09 owners and `SOURCE_CHANGED` (A05 tests).                                                                                                                                                                                        |

## 4. Result ownership

Confirmed by existing tests, no code change needed:

- `result-collector.test.mjs` checks that every result carries project, work, segment, scene, shot, generation task, generation package, workflow package and prompt version, plus model and runtime execution id. Provenance carries `generationTaskId`, `providerRequestId` and the chain in `parameters`.
- New files are created exclusively (`wx`) under `assets/generated/<taskId>/`. A pre-existing asset with identical bytes stays untouched and a file already at the target path is never overwritten (same test file).
- Results are discoverable through task details (`execution-main-service.test.ts`, Electron 查看结果/打开结果).
- **No automatic adoption into M10 VideoResult is implemented or claimed.** Attaching or adopting a generated video as an M10 VideoResult remains a separate, user-controlled integration requirement for a future approved stage. It needs the video duration, which M13 does not probe, and an explicit user adoption decision.

## 5. Runtime compatibility flags and authentication safety

- **Queue path.** The mirror script opens the graph as a native tab, calls ComfyUI's own `app.graphToPrompt()` and queues through ComfyUI's own frontend `api.queuePrompt(0, prompt)` (`window.comfyAPI.api.api`, else `app.api`). Account context such as `auth_token_comfy_org` is attached by ComfyUI's frontend inside the page. The script returns only `name`, read-back data, the API prompt, `prompt_id`, `clientId` and the server's rejection body. It never reads `api.authToken`, `api.apiKey` or any storage, so **no ComfyUI credential is extracted**.
- **Direct fallback.** When the frontend exposes no queue API, Main sends `POST /api/prompt` with `prompt`, `client_id` and `extra_pnginfo` only, and no credentials. Account-based API nodes (MiniMax H3) would then fail in ComfyUI and be recorded truthfully as `EXECUTION_FAILED`.
- **Assumptions to confirm live:** `app.graphToPrompt` returns `{ workflow, output }`; `api.queuePrompt(number, { output, workflow })` resolves to `{ prompt_id }` or throws with `.response`. Unlike ComfyUI's own Queue button, M13 does not apply "control after generate" seed changes, so re-executions reuse the widget values in the package.

```
M13_COMFYUI_STUB_EXECUTION_PASS=YES
LIVE_COMFYUI_EXECUTION=NOT_TESTED_LIVE
LIVE_VENDOR_GENERATION=NOT_EXECUTED
LIVE_VIDEO_GENERATION=NOT_EXECUTED
```

No real H3 video generation success is claimed.

## 6. Tests rerun (production code changed)

| Check                                   | Result                                                                                                                                                                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focused: ComfyUI adapter/cancel         | `src/main/comfyui` 57/57 (6 new cancellation tests)                                                                                                                                                                                         |
| Focused: execution-production           | 25/25 (`.tmp/m13/logs/a09-production-tests.log`, 6 new A09 tests)                                                                                                                                                                           |
| Desktop tests                           | 563/563 (`.tmp/m13/logs/a09-desktop-tests.log`)                                                                                                                                                                                             |
| Desktop build                           | exit 0 (`.tmp/m13/logs/a09-desktop-build.log`)                                                                                                                                                                                              |
| Typecheck / lint (changed packages)     | exit 0 / 0 errors, 0 warnings                                                                                                                                                                                                               |
| Format                                  | `prettier --check .` exit 0                                                                                                                                                                                                                 |
| **Full forced regression** at `6021918` | **104/104 tasks, 0 cached, exit 0**, 27m12s; **5396 passed, 0 failed** (baseline 5317, A08 5384); no package below baseline; lint warnings 0 (`.tmp/m13/logs/a09-full-regression.log`, `.tmp/m13/artifacts/a09-regression-comparison.json`) |
| Electron runtime (authored stub)        | PASS, fresh projects, 2 launches, page/console/fatal errors 0 (`.tmp/m13/electron-runtime/run-yvr8F2`, `.tmp/m13/artifacts/a09-electron-runtime-result.json`)                                                                               |
| Seal preservation audit                 | PASS (`.tmp/m13/artifacts/a09-final-audit.json`)                                                                                                                                                                                            |

Changed files in `6021918`:

- Production: `packages/execution-domain/src/runtime-adapter.ts`, `packages/execution-production/src/execution-service.ts`, `packages/execution-production/src/execution-polling.ts`, `apps/desktop/src/main/comfyui/comfy-runtime-adapter.ts`, `apps/desktop/src/main/comfyui/comfy-runtime-api.ts`, `apps/desktop/src/renderer/execution/execution-store.ts`.
- Tests and test tooling: `comfy-runtime-cancel.test.ts` (new), `a09-cancel-recovery.test.mjs` (new), `comfy-runtime-adapter.test.ts` (stub version string), `service.test.mjs` (new note text), `fake-runtime.mjs`, `scripts/m13/comfy-stub-server.mjs` and `.d.mts`.

## 7. Remaining limitations

- Live ComfyUI and H3 video generation were not executed (paid; the user's remote lacks the H3 nodes).
- On ComfyUI servers older than the verified `0.33.0`, or with an unknown version, a running task cannot be stopped from the workstation; the user stops it in ComfyUI. Queued tasks remain precisely cancellable.
- If a cancel wins the race against an in-flight submission and the prompt has already started on a legacy server, the task is recorded CANCELLED, but the prompt may finish in ComfyUI. Its output is not collected.
- No automatic M10 VideoResult adoption (separate future requirement); no video duration probing.
- Fixed policies: 3 consecutive UNKNOWN, 3-hour timeout; seeds are not re-randomized on re-execution.

## 8. Seal readiness recommendation

**Ready for final review and, on approval, for sealing.** All defects confirmed in this audit were fixed with targeted tests:

- the global-interrupt risk;
- the false CANCELLED on a completion race;
- the unconfirmed local cancel;
- transient network errors becoming permanent failures.

The full forced regression, Electron run and preservation audit pass. If approved, the seal should target the A09 documentation commit that follows `6021918`. `M13-FINAL-SEALED` and `m13-final` have **not** been created and await explicit approval.
