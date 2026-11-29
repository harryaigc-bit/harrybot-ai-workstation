# M13 work-package ledger

Specification: [M13_MASTER_INSTRUCTION_EN.txt](M13_MASTER_INSTRUCTION_EN.txt). Plan: [M13_IMPLEMENTATION_PLAN.md](M13_IMPLEMENTATION_PLAN.md).

Worktree `D:/hairuibo-worktrees/hairuibo-m13`, branch `integration/m13`, created from `m12-final^{}` = `96447223223c4426f24d4a12401c74a83148ce03`. No push, no merge, no M13 tags, no M14. Logs and evidence live in `.tmp/m13/` (gitignored), never on the Desktop.

## Checkpoints

| Stage   | State | Evidence                                                                                                                                                                                                                                                                                    |
| ------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M13-A00 | PASS  | `scripts/m13/precheck.mjs` exit 0 (`.tmp/m13/logs/a00-precheck.log`, `.tmp/m13/artifacts/a00-precheck-evidence.json`). Install `.tmp/m13/logs/a00-install.log` exit 0.                                                                                                                      |
| M13-A01 | PASS  | `@hairuibo/execution-domain`: state machine, failure model, task, result asset, RuntimeAdapter. Vitest 23/23 (`.tmp/m13/logs/a01-tests.log`), typecheck, lint and build exit 0.                                                                                                             |
| M13-A02 | PASS  | Project migration `m13_a02_execution` (32), `ExecutionRepository`, `ExecutionLifecycleContributor`, `EXE` error codes. Native 6/6 (`a02-tests.log`), database 1322/1322, error-codes 9/9, M11 lifecycle 2/2; typecheck and lint exit 0.                                                     |
| M13-A03 | PASS  | `RuntimeAdapter.cancel` outcome; `ComfyRuntimeAdapter` + ComfyUI runtime API + queue script; authored stub server. Desktop ComfyUI tests 49/49 (`a03-comfyui-tests.log`, 12 new); domain 23/23; desktop typecheck and lint exit 0.                                                          |
| M13-A04 | PASS  | `admitExecutionPackage` + `assertCoreTransition` on Core public APIs via Prompt Engine bridges. Native 4/4 with real Core packages (`provider-gate.test.mjs`); typecheck, lint exit 0; no private Core imports.                                                                             |
| M13-A05 | PASS  | `ExecutionService` (+ recorder, polling, source resolver). Native 16/16 (`a05-tests.log`): lifecycle, failures, cancel races, restart recovery, source drift, short drama. Typecheck and lint exit 0.                                                                                       |
| M13-A06 | PASS  | `ExecutionAssetCollector`; complete chain integration (Movie + Short Drama). Native 19/19 (`a06-tests.log`), chain 2/2 (`a06-chain.log`); typecheck and lint exit 0.                                                                                                                        |
| M13-A07 | PASS  | IPC `hairuibo:generation:execution-*`, Main `ExecutionMainService`, Preload `execution`, renderer page 生成任务. Desktop 555/555 (`a07-desktop-tests.log`), ipc-contracts 42/42, desktop build exit 0, typecheck and lint exit 0.                                                           |
| M13-A08 | PASS  | Full regression 104/104, 0 cached, exit 0, 5384 tests (`a08-full-regression.log`); Electron runtime PASS (`run-agMLuD`); final audit PASS. [M13_FINAL_REGRESSION_REPORT.md](M13_FINAL_REGRESSION_REPORT.md), [M13_COMPLETION_REPORT.md](M13_COMPLETION_REPORT.md).                          |
| M13-A09 | PASS  | Targeted audit: global-interrupt risk, false CANCELLED and transient-failure defects fixed (`6021918`). Full regression 104/104, 0 cached, exit 0, 5396 tests; Electron PASS (`run-yvr8F2`); preservation audit PASS. [M13_A09_TARGETED_AUDIT_REPORT.md](M13_A09_TARGETED_AUDIT_REPORT.md). |

## A00 precheck

- **Seal tags unchanged.** Tag objects and targets equal the M12 seal evidence: `m09-final`/`M09-FINAL-SEALED` → `60c6a4e9`, `m10-final`/`M10-FINAL-SEALED` → `45f129bb`, `m11-final`/`M11-FINAL-SEALED` → `a7acea5a`, `m12-final`/`M12-FINAL-SEALED` → `96447223`. Ancestry m09 → m10 → m11 → m12 → HEAD holds. No M13 tag exists.
- **Clean tree.** No tracked change at the baseline; the M12 worktree is clean.
- **Existing contracts.** Director Core root exports `ProviderRegistry`, `CapabilityRegistry`, `ProviderResolver`, `CapabilityValidator`, `DefaultExecutionAdapter`, `validateExecutionPackageForAdapter`, `validateExecutionTransition`, `GenerationExecutionPackage`, `ExecutionProvider`, `ExecutionAdapter`; the pinned archive SHA256 is `42ce6533…bf78`. Prompt Engine exposes the public provider/execution bridges. M12 runtime bridge modules (connection, frontend bridge, package preparation, verified upload), M10 `PortfolioExecutionService`/`PortfolioVideoService` and M11 `WorkflowRepository`/`verifyWorkflowPackage` exist.
- **Package structure.** No execution package exists yet.
- **Database state.** The last Project migration is `m11_a07_workflow` (31). No `t_execution_*` table exists. Hashes of `builtin-migrations.ts` and every milestone migration module are recorded for the later unchanged-history check.

```
M13_BASELINE_VERIFIED=YES
```

## A01 execution domain

- `ExecutionStatus`: the eight explicit states, a closed transition table (no skips, no self or backward moves, terminal states have no exits) and Chinese labels. `projectCoreExecutionStatus` maps each state plus runtime phase onto Director Core's public `ExecutionStatus` so the production layer can cross-check transitions with Core's `validateExecutionTransition`.
- `ExecutionFailure`: code, Chinese message, stage, retry information (`retryable`, `attempt`, `maxAttempts` = 5) and bounded detail. Source/contract failures (`WORKFLOW_INVALID`, `CAPABILITY_MISMATCH`, `PACKAGE_INVALID`, `SOURCE_CHANGED`) are not retryable.
- `ExecutionTask` records task, project, work, division, segment, scene, shot, generation segment, generation package, package binding, workflow package (M11 export id) and unit, prompt binding/version, provider, model, model version, mode, capability version, runtime information, status, timestamps, failure and output asset ids. `applyExecutionTransition` is pure and returns the transition record to persist with the task. Film and short drama share every field.
- `ExecutionResultAsset` preserves project, work, segment, scene, shot, generation task, generation package, workflow package, prompt version, model and runtime execution id; `classifyOutputFile` admits image/video/audio only.
- `RuntimeAdapter`: `availability`, `prepare`, `submit`, `queryStatus`, `cancel`, `collectResult`, `readOutput`.

## A02 persistence

- Migration `m13_a02_execution` is appended after `m11_a07_workflow`; earlier migration bodies are unchanged (only an import and two list entries were added to `builtin-migrations.ts`). Tables: `t_execution_task` (key columns + validated task JSON, revision), `t_execution_transition` (one row per status change, `UNIQUE(task_id, seq)`, failure JSON on FAILED) and `t_execution_result` (`UNIQUE(task_id, output_key)` for idempotent collection).
- `ExecutionRepository` writes each status change and its transition row in one transaction with revision compare-and-set; a competing writer gets `HAIRUIBO_EXE_E_0003`. Corrupt rows are reported (`HAIRUIBO_EXE_E_0004`), never skipped. Tasks are project-scoped.
- Persistence across a real SQLite disconnect/reconnect is covered (restart at storage level).
- `ExecutionLifecycleContributor` rekeys tasks, transitions and results on clone/import, follows the asset owner's remap for generated assets, keeps source identities as origin history and closes copied active tasks with a recorded `INTERRUPTED` failure.

## A03 runtime adapter

- Domain: `RuntimeAdapter.cancel` returns `CANCELLED` or `NOT_ACTIVE`, so an execution that already finished is never silently reported as cancelled.
- `ComfyRuntimeAdapter` (`apps/desktop/src/main/comfyui/`) reuses the M12 connection (availability = connected, frontend ready, mirror on the endpoint origin), M12 `preparePackage` (M11 verifier, `hairuibo-h3-ui/1` scope), the M12 verified uploader and the M12 missing-node probe.
  - **prepare**: package id and generation unit must match the task; the graph must carry the exact adopted Prompt Version text (`SOURCE_CHANGED` otherwise); missing node types → `MODEL_MISSING`.
  - **submit**: stages exact media (SHA256 read-back) and rewrites only the M11 binding paths, then one fixed mirror script opens the graph as a native tab (M12 read-back rule), converts it with ComfyUI's own `app.graphToPrompt()` and queues it with ComfyUI's own frontend `api.queuePrompt`. This keeps the user's ComfyUI session (account-based API nodes such as MiniMax H3) inside ComfyUI; the workstation handles no credentials. If the frontend exposes no queue API, Main posts `/api/prompt` itself. The converted prompt must still carry the Prompt Version text.
  - **queryStatus**: `/api/history/{id}` (success, error with node/exception detail, interrupted) then `/api/queue` (executing, queued with position), else `UNKNOWN`.
  - **cancel**: queued → `/api/queue` delete; running → `/api/interrupt` with `prompt_id`; otherwise `NOT_ACTIVE`.
  - **collectResult/readOutput**: `type=output` image/video/audio files only (temp previews excluded), bounded download via `/api/view`.
  - `/prompt` rejections: missing node type or model file (`value_not_in_list` on a model input) → `MODEL_MISSING`; other validation errors → `WORKFLOW_INVALID`; anything else → `RUNTIME_REJECTED`. Network/401/403 → `PROVIDER_UNAVAILABLE`.
- `scripts/m13/comfy-stub-server.mjs` is an **authored stub** (real HTTP server + fake frontend page), used for adapter tests and later Electron tests. It is not ComfyUI and is never reported as live execution.

## A04 provider integration

- `admitExecutionPackage` uses only Director Core's root API through the existing Prompt Engine bridges: `validateExecutionPackageForAdapter` (invalid → `PACKAGE_INVALID`, needs capability → `CAPABILITY_MISMATCH`), `createWorkspaceProviderBridge` (`ProviderRegistry`, `CapabilityRegistry`, `ProviderResolver`, `CapabilityValidator`) with `resolveWorkspaceProvider` (inactive provider → `PROVIDER_UNAVAILABLE`, other incompatibility → `CAPABILITY_MISMATCH`), and `createWorkspaceExecutionAdapter` (Core `DefaultExecutionAdapter`) to obtain Core's admitted `hairuibo-execution-task/1`. The admission provider has no runtime side effect; submission stays with the async RuntimeAdapter.
- The only local fact is the provider declaration `COMFYUI_EXECUTION_SCOPE`: the ComfyUI runtime executes M11 `hairuibo-h3-ui/1` UI workflows for `minimax_h3/h3`, one generation segment per task (`multiSegment: true`). Model definitions come from Core's default target platform; capability profile and source are the package's adopted ones, validated by Core's `CapabilityValidator`.
- `assertCoreTransition` checks each recorded M13 transition with Core's `validateExecutionTransition` through `projectCoreExecutionStatus`.
- Evidence: a real canonical package built through the sealed M09/M10 services is admitted; inactive provider, too-short capability duration, missing AssetContext, foreign adapter and API format are refused. A scan finds no `provider-architecture` or other private Core import in M13 code.

## A05 execution service

- **Source.** `ExecutionSourceResolver` lists completed current-project M11 exports and resolves one unit by re-reading every owner: the M11 record, the package `manifest.json` (SHA256 must equal the record), the canonical M09 package (deep-equal to the snapshot M11 compiled), the Prompt Version and the M10 package binding. Any drift is `SOURCE_CHANGED`. The task records `workflowRecordId` (M11 record) besides `workflowPackageId` (the package `exportId`).
- **Lifecycle.** `create` = the "Generate" action (CREATED, persisted). `start`: VALIDATING (re-resolve, same-source check, Core admission, runtime `prepare`) → READY → `submit` → RUNNING with execution id, client id, endpoint, runtime version and ComfyUI tab name. `advance`/`tick`: runtime status → phase/queue progress (no status change, persisted), FAILED (`EXECUTION_FAILED` with ComfyUI detail), CANCELLED (interrupted in ComfyUI), or SUCCEEDED → PROCESSING_OUTPUT → collect → COMPLETED. Timeout → `EXECUTION_TIMEOUT` (default 3 h, best-effort runtime cancel). Repeated `UNKNOWN` → `EXECUTION_FAILED`. While ComfyUI is disconnected or points elsewhere the task waits.
- **Cancel.** Before submission: CANCELLED and the in-flight step is aborted; a submission that lands after the cancel is withdrawn from ComfyUI. RUNNING: queue delete / interrupt, recorded note. A runtime that already finished is not cancelled (`HAIRUIBO_EXE_E_0006`), its outputs are collected.
- **Retry.** Always a NEW task (`attempt + 1`, `retryOfTaskId`); failed tasks need a retryable failure; copied (origin) tasks cannot be retried.
- **Recovery.** CREATED resumes; VALIDATING/READY become `INTERRUPTED` (READY notes that ComfyUI may have received it); RUNNING/PROCESSING_OUTPUT continue polling. Covered with a real SQLite reconnect and a new service instance.
- Every status change passes the domain machine, Core's `validateExecutionTransition` and the CAS repository. Movie and short drama run the identical path.

## A06 result collection

- `ExecutionAssetCollector` turns each runtime output into a NEW asset: file `assets/generated/<taskId>/<resultId>.<ext>` written with exclusive create (`wx`, never overwriting), magic-number check against the claimed media type, then one SQLite transaction creating `t_asset` (`IMAGE`/`VIDEO`/`AUDIO`, the M10 video type convention), `t_asset_version` 1 (`GENERATE`), the current-version pointer, `t_generation_provenance` (provider, generation task, runtime execution id, chain parameters) and the M13 result record. A failed transaction removes the written file. Collection is idempotent per runtime output.
- The result record preserves project, work kind, work, division, segment, scene, shot, generation segment, generation task, generation package, workflow package, prompt version, model, model version, mode, provider and runtime execution id. Tested: a pre-existing asset with identical bytes is untouched; a file already at the target path is never overwritten; wrong bytes or unknown media are `OUTPUT_INVALID` without partial records.
- **Complete chain** (`apps/desktop/src/main/execution/execution-chain.integration.test.ts`): generation segment and execution package through the sealed M10 services with real Director Core, the real audited M11 H3 t2v package, `ExecutionService`, the real `ComfyRuntimeAdapter` over HTTP and the real collector. ComfyUI received exactly the adopted Prompt Version text; the stub's output bytes became a new asset with the full chain, for both Movie and Short Drama. The ComfyUI side is the authored stub, not live ComfyUI.

## A07 Main, IPC, Preload and minimal UI

- **IPC.** Seven typed invoke channels in the Generation domain (`hairuibo:generation:execution-sources|list|detail|create|cancel|retry|open-result`) on the global allowlist, plus the push event `hairuibo:generation:execution-changed` (not invokable). Requests are strict (no extra keys, UUIDs, bounded offset). DTOs carry no paths, graphs, bytes or credentials; results expose only the file name. Errors are registered `HAIRUIBO_EXE_*` codes with Chinese messages; anything else is generic.
- **Main.** `registerComfyHandlers` (M12) now also hands its window's `ComfyRuntimeAdapter` to `registerExecutionHandlers`; the M12 UI is unchanged. `ExecutionMainService` follows the shared ProjectSession: on open/switch/reopen after restart it builds the session's `ExecutionService`, runs recovery and drives active tasks every 2 s; on close it releases them. Read-only projects are listed, never written (`HAIRUIBO_EXE_E_0009`). Requests are accepted only from the main window's renderer. `ExecutionLifecycleContributor` is registered for project clone and import.
- **Preload.** `window.hairuiboAPI.execution` with one method per channel and the guarded `onChanged` subscription; the subscription allowlist gains only the M13 event.
- **UI.** New U1 item **生成任务** after ComfyUI (M12 order kept). Minimal page, Chinese only: 可生成的工作流 (completed exports with 生成 per unit), 任务列表 (任务名称, 状态：等待中/正在验证/准备就绪/运行中/正在处理输出/完成/失败/已取消, ComfyUI queue hint, failure message) with 查看结果, 重新执行, 取消任务, and a detail card (failure code, stage, retry information, results with 打开结果, status history). ComfyUI not connected → 前往 ComfyUI 页面. No M14 redesign, no other page changed.
- **Existing test expectation updated:** `project-lifecycle-registration.test.ts` enumerates registered clone/import owners; it now expects the new `m13` owner in addition to `m09`, `m10`, `m11`. The preload parity test now includes the `execution` namespace. Both are the intended consequence of registering the new owner/API.

## A08 validation

- Clean baseline (detached worktree at A00): 96/96, 0 cached, exit 0, 5317 tests. A08 full regression: 104/104, 0 cached, exit 0, 5384 tests, lint warnings 0. Per-package comparison in [M13_FINAL_REGRESSION_REPORT.md](M13_FINAL_REGRESSION_REPORT.md).
- Electron (`scripts/m13/runtime-driver.mjs`, authored ComfyUI stub): task creation, status updates, failure, retry, cancel, close-while-running → relaunch → completion, short drama and Chinese UI all PASS; page/console/fatal errors 0.
- Fixed from the real runs: (1) M12 mirror startup race with an environment endpoint (Main only, `classifyMirrorNavigation` + test); (2) 生成任务 page: ComfyUI availability refreshed every cycle, durations rounded, task-row layout. After the regression only `execution.css` changed: Desktop 557/557 and format re-run, final Electron run on that build.
- Live ComfyUI generation: NOT_TESTED_LIVE (needs the user's permission and a ComfyUI with the H3 nodes).
- Native ABI restored to Node after the Electron runs.
