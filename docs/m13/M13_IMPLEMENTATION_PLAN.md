# M13 Implementation Plan — Generation Execution Module

Authority: [M13_MASTER_INSTRUCTION_EN.txt](M13_MASTER_INSTRUCTION_EN.txt). Worktree `D:/hairuibo-worktrees/hairuibo-m13`, branch `integration/m13`, created from `m12-final^{}` = `96447223223c4426f24d4a12401c74a83148ce03`. No push, no merge, no M13 tags, no M14.

## Execution chain

```
M10 GenerationSegment ─► M09/M10 GenerationExecutionPackage (canonical, adopted binding)
                      ─► M11 workflow package unit (exportId + generationSegmentId)
                      ─► M13 ExecutionTask  (persisted, explicit state machine)
                      ─► RuntimeAdapter     (ComfyUI first: M12 runtime bridge → ComfyUI API)
                      ─► ComfyUI queue      (POST /prompt, /history, /queue, /interrupt, /view)
                      ─► M13 ResultAsset    (new Asset + AssetVersion + provenance, never overwrite)
```

A task is created from an existing **completed M11 workflow export** unit. The unit names the exact M09
GenerationExecutionPackage (via its M10 package binding) that M11 compiled. M13 never builds a package,
compiles a prompt, picks a model or changes camera/knowledge facts: those come from Director Core
through M09/M10/M11 as they are.

## Ownership

| Concern                                                                                                                   | Owner                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contracts: `ExecutionTask`, `ExecutionStatus` + transitions, `ExecutionFailure`, `ExecutionResultAsset`, `RuntimeAdapter` | new `@hairuibo/execution-domain` (pure, no I/O)                                                                                                                                                                                                                                              |
| Persistence, source resolution, provider gate, lifecycle service, result collection, lifecycle contributor                | new `@hairuibo/execution-production`                                                                                                                                                                                                                                                         |
| Provider/capability checks                                                                                                | Director Core public root API via `@hairuibo/prompt-engine` bridges (`createWorkspaceProviderBridge` → `ProviderRegistry`/`CapabilityRegistry`/`ProviderResolver`/`CapabilityValidator`; `validateExecutionPackageForAdapter`; `validateExecutionTransition` for the Core status projection) |
| ComfyUI runtime adapter                                                                                                   | `apps/desktop/src/main/comfyui/` next to M12, reusing M12 connection, package preparation, verified upload and frontend bridge. ComfyUI's own frontend converts the UI graph (`app.graphToPrompt`); the workstation implements no node engine                                                |
| Main composition, IPC, recovery                                                                                           | `apps/desktop/src/main/execution/` with typed `hairuibo:generation:execution-*` channels                                                                                                                                                                                                     |
| Minimal UI                                                                                                                | `apps/desktop/src/renderer/execution/` page "生成任务" (Chinese only, no redesign)                                                                                                                                                                                                           |

## State machine

`CREATED → VALIDATING → READY → RUNNING → PROCESSING_OUTPUT → COMPLETED`, with `FAILED` and `CANCELLED`
terminal. Every transition is appended to `t_execution_transition` in the same SQLite transaction as the
task update. Illegal transitions throw. Retry creates a **new** task (`retryOfTaskId`, `attempt + 1`);
a failed task is never reset.

## Failure model

Every failure carries `code`, Chinese `message`, `stage` (the state in which it occurred) and `retry`
(`retryable`, `attempt`, `maxAttempts`). Codes: `WORKFLOW_INVALID`, `MODEL_MISSING`,
`PROVIDER_UNAVAILABLE`, `CAPABILITY_MISMATCH`, `PACKAGE_INVALID`, `SOURCE_CHANGED`, `RUNTIME_REJECTED`,
`EXECUTION_FAILED`, `EXECUTION_TIMEOUT`, `OUTPUT_MISSING`, `OUTPUT_INVALID`, `INTERRUPTED`.

## Persistence (Project migration 32)

`t_execution_task` (task JSON + key columns), `t_execution_transition`, `t_execution_result`. History
survives restart, project reopen and application restart; non-terminal submitted tasks resume polling on
project open. Clone/import remaps IDs; non-terminal copied tasks are closed with a recorded `INTERRUPTED`
transition so a copy never polls the origin's runtime.

## Stages

| Stage | Commit subject              | Content                                                    |
| ----- | --------------------------- | ---------------------------------------------------------- |
| A00   | `M13-A00-precheck`          | precheck script, authority, plan                           |
| A01   | `M13-A01-execution-domain`  | execution-domain contracts + unit tests                    |
| A02   | `M13-A02-persistence`       | migration 32, repository, native tests                     |
| A03   | `M13-A03-runtime-adapter`   | RuntimeAdapter + ComfyUI adapter + stub-server tests       |
| A04   | `M13-A04-provider`          | provider gate on Core public API + tests                   |
| A05   | `M13-A05-execution-service` | lifecycle service, recovery, Main/IPC/Preload              |
| A06   | `M13-A06-result`            | result collection into new assets + chain integration test |
| A07   | `M13-A07-ui`                | 生成任务 page                                              |
| A08   | `M13-A08-validation`        | full regression, Electron runtime, reports and flags       |

## Test evidence policy

Authored stub servers and fixtures are labelled as such and never reported as live ComfyUI execution.
Live execution against the user's ComfyUI is attempted only with the user's permission; otherwise it is
recorded as `NOT_TESTED_LIVE`.
