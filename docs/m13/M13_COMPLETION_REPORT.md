# M13 Completion Report — Generation Execution Module

**Status: ready for final review (A09 targeted audit complete: [M13_A09_TARGETED_AUDIT_REPORT.md](M13_A09_TARGETED_AUDIT_REPORT.md)). No M13 seal tag has been created and M14 has not started.**

Branch `integration/m13` (worktree `D:/hairuibo-worktrees/hairuibo-m13`) builds on the M12 seal `96447223223c4426f24d4a12401c74a83148ce03`. Authority: [M13_MASTER_INSTRUCTION_EN.txt](M13_MASTER_INSTRUCTION_EN.txt). Plan: [M13_IMPLEMENTATION_PLAN.md](M13_IMPLEMENTATION_PLAN.md). Stage evidence: [M13_STAGE_LEDGER.md](M13_STAGE_LEDGER.md). Regression: [M13_FINAL_REGRESSION_REPORT.md](M13_FINAL_REGRESSION_REPORT.md).

## What M13 delivers

The execution layer that takes an already prepared generation unit to a runtime and brings the result back:

```
GenerationSegment (M10) → GenerationExecutionPackage (Director Core via M09/M10)
  → workflow package unit (M11) → ExecutionTask (M13, persisted)
  → ComfyRuntimeAdapter → M12 ComfyUI runtime bridge → ComfyUI API
  → new result asset + result record (M13)
```

1. **Execution task** (`@hairuibo/execution-domain`). Records task id, project, work kind, work, act/episode, segment, scene, shot, generation segment, generation package, package binding, workflow package and record, prompt binding/version, provider, model, model version, mode, capability version, runtime information (endpoint, ComfyUI prompt id, client id, tab name, phase, queue position, runtime version), status, timestamps, failure and output assets.
2. **Explicit state machine.** CREATED → VALIDATING → READY → RUNNING → PROCESSING_OUTPUT → COMPLETED, plus FAILED and CANCELLED. No skips, no self/backward moves, terminal states have no exits. Every change is a row in `t_execution_transition` written in the same transaction as the task (revision compare-and-set) and is also checked against Director Core's public `validateExecutionTransition`.
3. **Provider boundary.** Only Core's public root API through the existing Prompt Engine bridges: `validateExecutionPackageForAdapter`, `ProviderRegistry`, `CapabilityRegistry`, `ProviderResolver`, `CapabilityValidator` and the `ExecutionAdapter` (`DefaultExecutionAdapter`) admission. No private Core import, no model strategy, prompt compilation, camera strategy or knowledge reasoning is recreated. The only local fact is the provider declaration: the ComfyUI runtime executes M11 `hairuibo-h3-ui/1` workflows.
4. **Runtime adapter.** `RuntimeAdapter` (`availability`, `prepare`, `submit`, `queryStatus`, `cancel`, `collectResult`, `readOutput`). First implementation `ComfyRuntimeAdapter`, built on the M12 connection, package verification, verified media upload and missing-node probe:
   - queue submission through ComfyUI's own frontend: open the unit as a native tab, `app.graphToPrompt()`, `api.queuePrompt` (so the user's ComfyUI session and account-based API nodes stay inside ComfyUI; the workstation handles no credentials); fallback `POST /api/prompt`;
   - execution id tracking (ComfyUI `prompt_id`), status polling (`/api/history`, `/api/queue`), completion detection, cancel (queue delete / interrupt), output retrieval (`/api/view`, `type=output` image/video/audio only).
     No node engine, no workflow editing, no model installation.
5. **Execution service** (`@hairuibo/execution-production`). Source resolution re-reads every owner (M11 record and package manifest hash, canonical M09 package deep-equal to the M11 snapshot, Prompt Version, M10 binding). Lifecycle, polling, timeout (3 h), lost-execution detection, cancel (including a cancel that races an in-flight submission), retry as a new task, recovery after restart/reopen.
6. **Result collection.** Every output becomes a NEW asset (`assets/generated/<taskId>/…`, exclusive create, magic-number check) with AssetVersion 1, provenance and an M13 result record preserving project, scene, segment, generation task, model, workflow package and prompt version. Original assets are never overwritten; collection is idempotent.
7. **Failure handling.** Each failure has a code (`WORKFLOW_INVALID`, `MODEL_MISSING`, `PROVIDER_UNAVAILABLE`, `CAPABILITY_MISMATCH`, `PACKAGE_INVALID`, `SOURCE_CHANGED`, `RUNTIME_REJECTED`, `EXECUTION_FAILED`, `EXECUTION_TIMEOUT`, `OUTPUT_MISSING`, `OUTPUT_INVALID`, `INTERRUPTED`), a Chinese message, the stage and retry information. Unexpected errors are recorded as `EXECUTION_FAILED` with their name, never swallowed.
8. **Persistence.** Project migration `m13_a02_execution` (32): tasks, transitions, results. History survives restart, project reopen and application restart (native and Electron evidence). Clone/import rekeys history and closes copied active tasks as `INTERRUPTED`.
9. **Minimal UI.** U1 item **生成任务** after ComfyUI; Chinese only: 可生成的工作流 with 生成, 任务列表 with 状态 (等待中/正在验证/准备就绪/运行中/正在处理输出/完成/失败/已取消), 查看结果, 重新执行, 取消任务, and a detail card. No M14 redesign; the M12 UI is unchanged.
10. **Film and short drama** use exactly the same pipeline (unit, integration and Electron evidence).

## Stage ledger

| Stage | Commit                 | Summary                                                                      |
| ----- | ---------------------- | ---------------------------------------------------------------------------- |
| A00   | `c1646e7`              | Precheck: seals, contracts, packages, database (`M13_BASELINE_VERIFIED=YES`) |
| A01   | `b31ced4`              | Execution domain contracts                                                   |
| A02   | `d2ae5b5`              | Migration 32, repository, lifecycle contributor, EXE error codes             |
| A03   | `36891ab`              | RuntimeAdapter and ComfyUI runtime adapter, authored stub                    |
| A04   | `2fdc791`              | Core public provider admission and transition cross-check                    |
| A05   | `8565332`              | Execution service lifecycle                                                  |
| A06   | `0f9ae12`              | Result assets and complete chain integration                                 |
| A07   | `ef94999`              | IPC, Main session runner, Preload, 生成任务 page                             |
| A08   | `929c7b1`, this commit | Electron harness, two fixes found in real runs, validation reports           |

## Verification summary

| Check                             | Result                                                                                                                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean baseline                    | 96/96 tasks, 0 cached, exit 0; 5317 tests                                                                                                                                         |
| Full regression (A08)             | **104/104 tasks, 0 cached, exit 0; 5384 tests, 0 failed** (+67)                                                                                                                   |
| Unit tests                        | state machine, failure handling, task, result mapping (23); provider adapter / rejection mapping / prompt parsing (12); error codes, IPC contract                                 |
| Integration                       | Generation Segment → Execution Package → Execution Task → Runtime Adapter → Result Asset, Movie and Short Drama, real Core + real M11 H3 package + real ComfyUI adapter over HTTP |
| Electron                          | task creation, status updates, failure, retry, cancel, restart recovery, short drama, Chinese UI: PASS                                                                            |
| Lint / typecheck / build / format | 0 errors, 0 warnings / exit 0 / exit 0 / exit 0                                                                                                                                   |
| Preservation audit                | seal tags, historical migrations, M12 UI, Core archive and provider boundary unchanged                                                                                            |

## Known limitations

- **Live ComfyUI execution was not run** (`NOT_TESTED_LIVE`). The runtime path was exercised end to end in the real app, but against an authored stub server and fake frontend. MiniMax H3 runs as ComfyUI API nodes that need the user's ComfyUI account and spend credits, and the user's remote ComfyUI 0.3.67 lacks the H3 core nodes. A live run needs the user's permission and a ComfyUI with those nodes.
- Real conversion relies on ComfyUI's frontend exposing `app.graphToPrompt` and `comfyAPI.api.api.queuePrompt` (present in current frontends; fallback `POST /api/prompt` without account context).
- Execution scope equals M11's export scope: `hairuibo-h3-ui/1` (MiniMax H3 t2v/i2v, image media).
- Each submission opens its graph as a native ComfyUI tab named `哈睿波特执行 xxxxxxxx` (the mechanism ComfyUI uses to convert it); tabs are not closed automatically.
- Generated results are new project assets with provenance; they are not automatically attached to or adopted in M10's VideoResult (adoption stays a user decision; video duration is not probed).
- Lost-execution detection uses 3 consecutive `UNKNOWN` reports; the timeout is a fixed 3 hours.
- A running task is stopped from the workstation only on ComfyUI servers verified to support targeted interruption (>= 0.33.0); on older/unknown servers the user stops it in ComfyUI (queued tasks remain cancellable). See the A09 report.
- Automatic adoption into M10 VideoResult is a separate, user-controlled requirement for a future approved stage.

## Final flags

```
M13_BASELINE_VERIFIED=YES
M13_EXECUTION_ENGINE_PASS=YES
M13_RUNTIME_ADAPTER_PASS=YES
M13_COMFYUI_STUB_EXECUTION_PASS=YES     (real app + real M12 bridge + ComfyUI HTTP API protocol, against the
                                          authored ComfyUI stub only)
M13_RESULT_COLLECTION_PASS=YES
M13_PERSISTENCE_PASS=YES
M13_ELECTRON_RUNTIME_PASS=YES
NEW_FUNCTIONAL_REGRESSION=0
LIVE_COMFYUI_EXECUTION=NOT_TESTED_LIVE
LIVE_VENDOR_GENERATION=NOT_EXECUTED
LIVE_VIDEO_GENERATION=NOT_EXECUTED
M13_A09_TARGETED_AUDIT=PASS             (see M13_A09_TARGETED_AUDIT_REPORT.md; fixes in 6021918)
M12_UI_UNCHANGED=YES
M12_MAIN_DEFECT_FIXED=YES                (environment endpoint startup race, Main only)
PRIVATE_CORE_IMPORTS=0
GIT_CLEAN=YES
M13_FINAL_SEALED=NO                      (awaiting final review; no M13 tag created)
M14_STARTED=NO
```
