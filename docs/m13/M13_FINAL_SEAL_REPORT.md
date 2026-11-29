# M13 Final Seal Report — Generation Execution Module

This is the official seal procedure. It adds no feature, refactor, UI change or architecture change. Nothing is pushed or merged. M14 is not started.

## Baseline

| Item                  | Value                                                                                                                                                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worktree              | `D:/hairuibo-worktrees/hairuibo-m13`                                                                                                                                                                                                                                       |
| Branch                | `integration/m13`                                                                                                                                                                                                                                                          |
| Base seal             | `m12-final^{}` = `96447223223c4426f24d4a12401c74a83148ce03`                                                                                                                                                                                                                |
| A09 code fix          | `6021918` — targeted-only cancellation and transient-failure recovery (last code change)                                                                                                                                                                                   |
| A09 report            | `92b90bf` — seal candidate, verified clean                                                                                                                                                                                                                                 |
| M13_FINAL_HEAD        | The documentation-only seal commit that adds this report on top of `92b90bf`. `M13-FINAL-SEALED` and `m13-final` point to it. Its hash and the tag object hashes are recorded outside the commit in `.tmp/m13/seal/final-seal-evidence.json`, as in the M11 and M12 seals. |
| Diff candidate → seal | `docs/m13/M13_FINAL_SEAL_REPORT.md` only                                                                                                                                                                                                                                   |

Pre-operation checks at `92b90bf`:

- `git status --porcelain` is empty: no uncommitted changes and no untracked files. Ignored build and scratch output exists only in `node_modules`, `dist`, `.turbo`, `*.tsbuildinfo` and `.tmp/`.
- No M13 tag existed before this operation.

## Protected history

| Protected item                  | Verification at the candidate                                                                                                                                                                                                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `m09-final`, `M09-FINAL-SEALED` | tag objects `3e48b374…`, `6c0c79de…` → `60c6a4e9…`, unchanged                                                                                                                                                                                                                                                         |
| `m10-final`, `M10-FINAL-SEALED` | tag objects `a98b1e9e…`, `cef3c393…` → `45f129bb…`, unchanged                                                                                                                                                                                                                                                         |
| `m11-final`, `M11-FINAL-SEALED` | tag objects `54dd3afa…`, `afcf2a3f…` → `a7acea5a…`, unchanged                                                                                                                                                                                                                                                         |
| `m12-final`, `M12-FINAL-SEALED` | tag objects `8f85023a…`, `74f5a614…` → `96447223…`, unchanged                                                                                                                                                                                                                                                         |
| Director Core                   | `vendor/` and `metadata/` unchanged; pinned archive SHA256 `42ce6533…bf78`; `prompt-engine`/`prompt-domain`/`prompt-workspace` unchanged; 0 private Core imports                                                                                                                                                      |
| Migrations / schema             | 7 earlier milestone migration modules byte-identical; `builtin-migrations.ts` differs only by one import and two list entries; one migration added (`m13_a02_execution`); no historical table altered                                                                                                                 |
| M11 workflow package contract   | `workflow-domain` and `workflow-production` unchanged                                                                                                                                                                                                                                                                 |
| M10 portfolio owners            | `portfolio-domain`, `portfolio-production`, `project-core`, `asset-core` unchanged                                                                                                                                                                                                                                    |
| M12 ComfyUI mirror architecture | M12 renderer page, overlay, overlay preload and ComfyUI preload API unchanged. Main: `comfy-handlers.ts` additionally hands its window's runtime adapter to M13; `comfy-views.ts` carries the isolated, tested startup fix (`classifyMirrorNavigation`, ignores only the workstation's own `about:blank` placeholder) |

Evidence: `scripts/m13/final-audit.mjs` → `FINAL_AUDIT=PASS` (`.tmp/m13/artifacts/final-audit.json`), and the git diff checks recorded in `.tmp/m13/seal/final-seal-evidence.json`.

## M13 scope

Changes since `m12-final` are limited to:

- **Generation execution:**
  - `@hairuibo/execution-domain` (ExecutionTask, ExecutionStatus state machine, ExecutionFailure, ExecutionResultAsset, RuntimeAdapter);
  - `@hairuibo/execution-production` (repository, source resolver, Core public provider admission, execution service, polling, result collector, lifecycle contributor);
  - ComfyUI runtime bridge in `apps/desktop/src/main/comfyui/comfy-runtime-*.ts`;
  - Main session runner in `apps/desktop/src/main/execution/`.
- **Persistence:** migration `m13_a02_execution` with `t_execution_task` (execution records), `t_execution_transition` (status history) and `t_execution_result` (result provenance); the `EXE` error codes.
- **IPC/Preload:** the `hairuibo:generation:execution-*` channels and the `execution` preload namespace.
- **UI:** minimum execution UI only, the 生成任务 page (`apps/desktop/src/renderer/execution/`). `App.tsx` changes only add the navigation item, its route and its container class. No other page changed and there is no M14 redesign.
- **Supporting changes:** project lifecycle registration of the M13 owner; `pnpm-lock.yaml` adds only the two new workspace importers (no new external package); M13 scripts and documents.

## A00–A09 summary

| Stage | Commit(s)            | Summary                                                                                                                            |
| ----- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| A00   | `c1646e7`            | Precheck: seals, contracts, packages, database; `M13_BASELINE_VERIFIED=YES`                                                        |
| A01   | `b31ced4`            | Execution domain: task, explicit state machine, failure model, result asset, RuntimeAdapter                                        |
| A02   | `d2ae5b5`            | Persistence: migration 32, CAS repository with recorded transitions, clone/import contributor                                      |
| A03   | `36891ab`            | ComfyUI runtime adapter on the M12 bridge; authored stub server                                                                    |
| A04   | `2fdc791`            | Provider integration through Core public ProviderRegistry/CapabilityRegistry/ProviderResolver/CapabilityValidator/ExecutionAdapter |
| A05   | `8565332`            | Execution lifecycle service: validation, submission, polling, cancel, retry, recovery                                              |
| A06   | `0f9ae12`            | Result collection into new assets; complete chain integration (Movie + Short Drama)                                                |
| A07   | `ef94999`            | IPC, Main session runner, Preload API, 生成任务 page                                                                               |
| A08   | `929c7b1`, `f5801da` | Electron harness and real-run fixes (M12 startup race, page refresh/layout); validation reports                                    |
| A09   | `6021918`, `92b90bf` | Targeted audit: targeted-only cancellation, no false CANCELLED, transient-failure recovery; audit report                           |

## A09 closure

| Area                | Item                                                               | Status | Evidence                                                          |
| ------------------- | ------------------------------------------------------------------ | ------ | ----------------------------------------------------------------- |
| Cancellation safety | Queued task cancellation isolation                                 | PASS   | `comfy-runtime-cancel.test.ts`                                    |
|                     | Running task cancellation safety (targeted only)                   | PASS   | `comfy-runtime-cancel.test.ts`, `a09-cancel-recovery.test.mjs`    |
|                     | Completion/cancel race handling                                    | PASS   | `comfy-runtime-cancel.test.ts`, `a09-cancel-recovery.test.mjs`    |
|                     | Unsupported server safe failure (Chinese error, no interrupt sent) | PASS   | both files                                                        |
| Recovery            | Temporary network interruption                                     | PASS   | `a09-cancel-recovery.test.mjs`                                    |
|                     | Reconnect recovery                                                 | PASS   | `a09-cancel-recovery.test.mjs`; Electron close/relaunch           |
|                     | No duplicate remote jobs                                           | PASS   | `a09-cancel-recovery.test.mjs`                                    |
|                     | No false terminal states                                           | PASS   | `a09-cancel-recovery.test.mjs`, `service.test.mjs`                |
| Result ownership    | Source provenance preserved                                        | PASS   | `result-collector.test.mjs`, chain integration test               |
|                     | Original assets not overwritten                                    | PASS   | `result-collector.test.mjs`                                       |
|                     | No automatic M10 VideoResult replacement/adoption                  | PASS   | not implemented; recorded as a future user-controlled requirement |

Details: [M13_A09_TARGETED_AUDIT_REPORT.md](M13_A09_TARGETED_AUDIT_REPORT.md).

## Testing verification

No test suite was rerun during this seal procedure. The latest recorded evidence:

| Evidence                                 | Commit    | Result                                                                                | Source                                                                                       |
| ---------------------------------------- | --------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Full forced regression                   | `6021918` | **104/104 tasks, 0 cached, exit 0; 5396 passed, 0 failed**; no package below baseline | `.tmp/m13/logs/a09-full-regression.log`, `.tmp/m13/artifacts/a09-regression-comparison.json` |
| Desktop tests                            | `6021918` | **563/563**                                                                           | `.tmp/m13/logs/a09-desktop-tests.log`                                                        |
| Execution production                     | `6021918` | 25/25                                                                                 | `.tmp/m13/logs/a09-production-tests.log`                                                     |
| Electron runtime (authored ComfyUI stub) | `6021918` | PASS, 2 launches, page/console/fatal errors 0                                         | `.tmp/m13/artifacts/a09-electron-runtime-result.json`                                        |
| Clean baseline before M13                | `c1646e7` | 96/96 tasks, 0 cached, exit 0; 5317 tests                                             | `.tmp/m13/logs/a00-baseline-serial.log`                                                      |

`92b90bf` and the seal commit change documentation only, so the evidence above applies to the sealed code. At seal time only the read-only preservation audit and git checks were executed.

## Runtime limitations

M13 is sealed on its execution architecture and the tested runtime abstraction. The ComfyUI side of all runtime tests was the authored stub server, which models ComfyUI's queue/history/interrupt/view protocol. No live ComfyUI execution, vendor generation or video generation took place.

- On ComfyUI servers older than the verified `0.33.0`, or of unknown version, a running task is not stopped from the workstation; the user stops it in ComfyUI. Queued tasks remain precisely cancellable.
- Automatic attachment/adoption into M10 VideoResult is a separate, user-controlled requirement for a future approved stage.

## Final flags

```
GIT_CLEAN=YES
HISTORICAL_TAGS_PRESERVED=YES
M13_BASELINE_VERIFIED=YES
M13_EXECUTION_ENGINE_PASS=YES
M13_RUNTIME_ADAPTER_PASS=YES
M13_COMFYUI_STUB_EXECUTION_PASS=YES
M13_RESULT_COLLECTION_PASS=YES
M13_PERSISTENCE_PASS=YES
M13_ELECTRON_RUNTIME_PASS=YES
M13_A09_TARGETED_AUDIT=PASS
CANCELLATION_SAFETY=PASS
RECOVERY=PASS
RESULT_OWNERSHIP=PASS
NEW_FUNCTIONAL_REGRESSION=0
FULL_REGRESSION=NOT_RERUN               (at seal; latest evidence 104/104, 5396/5396 at 6021918)
DESKTOP_TESTS=NOT_RERUN                 (at seal; latest evidence 563/563 at 6021918)
LIVE_COMFYUI_EXECUTION=NOT_TESTED_LIVE
LIVE_VENDOR_GENERATION=NOT_EXECUTED
LIVE_VIDEO_GENERATION=NOT_EXECUTED
M13_SEALED=YES (M13-FINAL-SEALED, m13-final)
M14_STARTED=NO
```

Annotated tags **`M13-FINAL-SEALED`** and **`m13-final`** are created on M13_FINAL_HEAD only after the checks above passed. Both tag objects and their targets are verified after creation (evidence: `.tmp/m13/seal/final-seal-evidence.json`). The M09–M12 tags are unchanged.
