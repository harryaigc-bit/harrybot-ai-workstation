# M11 Workflow Export Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline for the user's authorized sequential A00-A12 execution. No per-stage implementation delegation. Fresh independent review at A11.

**Goal:** Implement a project-scoped local Workflow Compiler, Template Manager and physical Export subsystem using the sealed M09/M10 owners.

**Architecture:** A pure `workflow-domain` defines immutable transfer contracts. `workflow-production` consumes public existing owners, owns templates/records, serializes only proven graph mappings, and publishes verified directory packages atomically. Main composes the single ProjectSession and safe dialogs; typed Preload is the sole Renderer authority.

**Tech Stack:** Existing TypeScript 6.0.3, React 18, Electron 33.4.11, better-sqlite3, Vitest and existing native test/Playwright tools. Node 24.19.0, pnpm 12.3.4. No new runtime libraries or Core rebuild.

**Spec:** `docs/m11/M11_MASTER_INSTRUCTION_EN.txt` (exact supplied M11-DEV-01 source).

## Global Constraints

- Execute A00-A12 sequentially, focused tests/report/commit/clean status after each stage.
- Start only from verified M10 `45f129bb7fbb993a2f934d74db59713ac4910bd2`; `integration/m11` at `D:/hairuibo-worktrees/hairuibo-m11`.
- Preserve all M08/M09/M10 seals, immutable Prompt Versions and pinned Core artifacts. Append migrations only.
- ALL visible product UI copy: Simplified Chinese.
- No business segment 15-second cap, whole-film/series shortcut, invented Episode or generation-unit picker.
- Inherit canonical configuration; session overrides invalidate checks and block unsupported adaptation without changing upstream facts.
- No synthetic product templates, vendor/GPU/cloud execution, generated-video claims, raw Renderer JSON/DB/Node/private Core access.
- Reports `docs/m11/`; disposable evidence `.tmp/m11/`; approved normal build dirs; actual exports only in chosen destinations. No generated Desktop output.
- Every pnpm command uses `--store-dir .tmp/m11/pnpm-store --package-import-method copy`; logs redirected to `.tmp/m11/logs/` with exit evidence.
- Missing genuine artifacts block dependent proof. Never claim target-loadable or executed from JSON parsing alone. No final seal tags without explicit user authorization.

## Review Focus

- Concurrent Project close/switch between dialog, async source reads, staging and publication must invalidate authority and roll back (A04/A06/A08).
- Multiple READY generation plans for one Shot must not silently pick the latest or export duplicate historical plans; resolve canonical adoption or block ambiguity (A04).
- Negative conditioning, linked widgets and custom-node semantics must not be guessed into positive Prompt bindings (A02/A03/A05).
- Asset replaced, tampered, symlinked or removed after readiness must fail publication; exact adopted AssetVersion must never become current-version substitution (A04/A06).
- Clone/restore rekeys live ownership while retained archive paths/hashes remain historical; re-export must obtain a new exact source snapshot (A07/A08).

## Checkpoint process

For each task: read spec section, record starting commit; write behavioral failing tests first; run and inspect RED; implement the narrow boundary; run focused/affected suite and typecheck/lint/build as relevant; format/diff check; write actual result in stage report/ledger; commit with hooks; inspect clean status; announce SHA/result/remaining risks; proceed. Baseline full workspace must finish before A01. Final full force/no-cache regression at A11 supersedes focused diagnostics. Tests containing authored data are explicitly test fixtures, never proof of real vendor generation.

### M11-A01: Public domain contracts

**Files:** packages/workflow-domain/src/{source-contract,template-contract,export-contract,validation,index}.ts. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A01_REPORT.md`.

**Interfaces:**

- Consumes: PortfolioProductionState and PromptWorkspaceState type-only public contracts.
- Produces: WorkflowExportSelection; immutable snapshot; template/mapping/capability; plan/record; disabled future handoff.
- Boundary: `assertWorkflowSelection(value, state), freezeWorkflowSnapshot(snapshot), classifyWorkflowPlan(segments)`.

- [ ] Write tests for Reject cross-parent/project selections and inconsistent Movie/Episode; business duration 600 remains valid; zero-ready blocks; unfinished skips differ from incompatible blockers; snapshots detach/deep-freeze.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a01): public domain contracts`; verify clean state.

### M11-A02: Template registry and external JSON import

**Files:** packages/workflow-production/src/{template-import,graph-validation,template-registry}.ts. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A02_REPORT.md`.

**Interfaces:**

- Consumes: WorkflowTemplate and TemplateImportAnalysis from A01.
- Produces: Original bytes/hash; recognized UI or API format; bounded graph and dependency inventory.
- Boundary: `analyzeWorkflowJson(text, filename): TemplateImportAnalysis`.

- [ ] Write tests for Invalid JSON/shape/size/depth/dangerous keys; duplicate node/link IDs; dangling edges; format identity and hash; genuine external H3 graph without fabricated support claims.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a02): template registry and external j`; verify clean state.

### M11-A03: First-use mapping and reuse

**Files:** packages/workflow-production/src/{mapping-analysis,mapping-validation,template-registry}.ts. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A03_REPORT.md`.

**Interfaces:**

- Consumes: A02 analyzed graph and versioned registry.
- Produces: Typed approved input paths and explicit semantic provenance.
- Boundary: `approveWorkflowMapping(analysis, mapping): MappingDefinition[]`.

- [ ] Write tests for Reject positive mapping of proven negative slots; linked/widget ambiguity; incorrect type/role/node path; preserve versioned mapping on reuse; unresolved required slots block.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a03): first-use mapping and reuse`; verify clean state.

### M11-A04: Source snapshot and scope resolution

**Files:** packages/workflow-production/src/{source-resolver,source-readiness,asset-materialization}.ts. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A04_REPORT.md`.

**Interfaces:**

- Consumes: Public PortfolioProductionService, PortfolioGenerationService.plans, PortfolioExecutionService.view, PromptWorkspaceRepository, Asset/Version owners.
- Produces: Exact ordered canonical snapshot and checked asset materializations; skips with reasons.
- Boundary: `WorkflowSourceResolver.list(projectId); resolve(selection): Promise<WorkflowExportSnapshot>`.

- [ ] Write tests for Native real owners for Movie Act/Drama Episode; unfinished enumeration; 600-second interval; exact adoption/Prompt/AssetVersion; stale/source races; ambiguous active plans block; cross-project rejection.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a04): source snapshot and scope resolu`; verify clean state.

### M11-A05: Config and capability-based compiler

**Files:** packages/workflow-production/src/{workflow-compiler,comfyui-serializer,template-resolution}.ts. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A05_REPORT.md`.

**Interfaces:**

- Consumes: A03 approved mappings and A04 immutable snapshot.
- Produces: Per-generation graph instances with mode/target/capability checks and dependency claims.
- Boundary: `compileWorkflowPlan(snapshot, templates, strategy): WorkflowExportPlan`.

- [ ] Write tests for Actual sourced H3 fixture only for verified mappings; missing mode blocks; override to another model produces adaptation blocker; source remains byte-identical; individual per-unit Prompt and parameters preserved.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a05): config and capability-based comp`; verify clean state.

### M11-A06: Validation and atomic package writer

**Files:** packages/workflow-production/src/{package-writer,package-manifest,package-verifier}.ts. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A06_REPORT.md`.

**Interfaces:**

- Consumes: A05 plan with real graph content, A04 real scoped input bytes.
- Produces: Atomic directory package, Chinese README, relative ComfyUI staging semantics, integrity manifest.
- Boundary: `writeWorkflowPackage(plan, destination, guard): Promise<WorkflowExportResult>`.

- [ ] Write tests for Real images/video/audio where required; independent clean-directory reopen and hash; unsafe paths/symlinks; no overwrite; rollback after guard/hash/write failures; skipped IDs; long interval with multiple units.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a06): validation and atomic package wr`; verify clean state.

### M11-A07: Records and Project lifecycle

**Files:** packages/workflow-production/src/{workflow-repository,workflow-lifecycle-contributor}.ts; packages/database/src/migrations/m11-workflow-migration.ts. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A07_REPORT.md`.

**Interfaces:**

- Consumes: A01 immutable records and existing ProjectLifecycleRemap.
- Produces: Project-only appended migration and contributor; retained failure/file-missing status.
- Boundary: `WorkflowRepository.saveTemplate/listTemplates/saveRecord/listRecords; WorkflowLifecycleContributor`.

- [ ] Write tests for Real native restart/clone/import/backup/restore; scoped record preservation and source recheck; remapped template/record ownership; no Global writes or old migration change.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a07): records and project lifecycle`; verify clean state.

### M11-A08: Main, IPC and Preload

**Files:** packages/ipc-contracts/src/workflow.ts; apps/desktop/src/main/ipc/workflow-*.ts; apps/desktop/src/preload/workflow-api.ts. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A08_REPORT.md`.

**Interfaces:**

- Consumes: A04-A07 production services and shared ProjectSession.
- Produces: Typed allowlisted source/template/import/map/inspect/check/export/records/open operations.
- Boundary: `WorkflowMainService.run(channel, request); WorkflowApi methods`.

- [ ] Write tests for Authoritative file/destination dialogs; renderer cannot select arbitrary read paths; UUID/revision validation; cancellation/context-switch/deletion/race; sanitized Chinese errors; no path/token from another project.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a08): main, ipc and preload`; verify clean state.

### M11-A09: Chinese React Workflow UI

**Files:** apps/desktop/src/renderer/workflow/{WorkflowPage,WorkflowSourceDialog,WorkflowImportDialog,WorkflowExportView,WorkflowRecords,workflow-store}.tsx; App.tsx. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A09_REPORT.md`.

**Interfaces:**

- Consumes: A08 WorkflowApi; inspected actual local Open Design artifacts.
- Produces: U1 Workflow; U2 Export/Templates/Records; compact U3 cards and subordinate technical details.
- Boundary: `WorkflowPage and real Preload-driven UI state`.

- [ ] Write tests for Movie and Drama actual selection/labels/empty/unready/skip; external file precedes mapping; override invalidates prior plan; no fabricated initial source; success after archive+record only; DOM interactions.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a09): chinese react workflow ui`; verify clean state.

### M11-A10: Actual end-to-end evidence

**Files:** scripts/m11/{prepare-runtime,runtime-driver,native-check}.mjs; packages/workflow-production/tests/*.test.mjs. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A10_REPORT.md`.

**Interfaces:**

- Consumes: A01-A09 production services and real template fixtures.
- Produces: Scoped actual package proofs and truthful target verification status.
- Boundary: `Reproducible native and actual Electron evidence drivers`.

- [ ] Write tests for All required ACT/EPISODE/full/individual/partial/long/media/tamper/dependency/override/isolation/restart scenarios; genuine file materialization and independent checksums; explicitly label test-only authored data.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a10): actual end-to-end evidence`; verify clean state.

### M11-A11: Full regression and independent review

**Files:** scripts/m11/final-audit.mjs; docs/m11/M11_FINAL_REGRESSION_REPORT.md. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A11_REPORT.md`.

**Interfaces:**

- Consumes: Completed production implementation and all focused evidence.
- Produces: Actual counts/exits; runtime three sizes; history/SQL/Core preservation audit.
- Boundary: `Fresh force/no-cache workspace and pinned Core checks; independent branch review`.

- [ ] Write tests for All workspace tests/typecheck/lint/build/format; Core regression; cold reference cycle; Electron no errors; DB integrity; lifecycle; renderer import boundaries; tag and historical migration byte equality.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `feat(m11-a11): full regression and independent `; verify clean state.

### M11-A12: Final audit and handoff

**Files:** docs/m11/{M11_COMPLETION_REPORT,M11_EXPORT_PACKAGE_CONTRACT,M11_OPEN_DESIGN_UI_ACCEPTANCE,M11_STAGE_LEDGER}.md. Focused tests beside pure source or in native `tests/` following repository conventions; short report `docs/m11/A12_REPORT.md`.

**Interfaces:**

- Consumes: A00-A11 verified evidence; no assumptions converted to PASS.
- Produces: Completion or exact blocked gates, commits/ancestry/hashes/package paths; no M11 final tags.
- Boundary: `Reviewable no-seal handoff with support matrix and flags`.

- [ ] Write tests for Reconcile every acceptance item against evidence; reproduce package verification; clean git status; preserve all historical tag objects; wait for explicit final sealing authorization.
- [ ] Run the focused test command; observe failure caused by the missing boundary/behavior, excluding setup errors.
- [ ] Implement the stated boundary using repository patterns and no upstream mutation.
- [ ] Run focused/affected tests and applicable typecheck/lint/build; all required checks must return exit 0, and lint must report no new errors/warnings. Record exact commands/counts/exits, not predicted counts.
- [ ] Format/check diff; update stage report and ledger; commit `docs(m11-a12): final audit and handoff`; verify clean state.

## Self-review and rulings

Coverage: all master sections map to stages above; acceptance 01-08 A04/A05/A09/A10, 09-10 A02/A03/A09/A10, 11-14 A05/A06/A10, 15 A07/A08/A09/A10, 16 A08/A11, 17 A10/A11, 18 A11/A12. Source and model claims remain conditional on actual source and fixture evidence. A01 pure contracts precede Renderer. Unknown capabilities stay disabled. User-selected atomic directory format is permitted by the master contract; no zip conversion dependency is required. The frozen specification and sequential execution are already explicitly authorized; routine review/approval skill gates do not re-request that authorization. Preserve this plan/ledger and worktree for user review rather than deleting evidence at skill finish.
