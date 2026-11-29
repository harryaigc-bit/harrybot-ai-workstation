# PRE-M14 — M01–M13 Evolution and Early-Code Quality (A00 + A01)

Audit baseline: `m13-final` / `M13-FINAL-SEALED` = `ab82902`. Audit branch: `audit/pre-m14-product-alignment`
(worktree `D:/hairuibo-worktrees/hairuibo-pre-m14-audit`). No production code was changed by this audit.

Evidence conventions: `E-xx` ids refer to [PRE_M14_EVIDENCE_INDEX.md](PRE_M14_EVIDENCE_INDEX.md).
Labels used exactly as defined by the audit instruction:
`HISTORICAL_SPEC_UNAVAILABLE`, `APPROVAL_UNVERIFIED`, `FUNCTIONAL_STATUS_UNVERIFIED`,
`HISTORICAL_IMPLEMENTATION`, `CURRENT_IMPLEMENTATION`, `SUPERSEDED_IMPLEMENTATION`, `REMOVED_IMPLEMENTATION`,
`UNMERGED_IMPLEMENTATION`.

---

## A00 — Historical forensics

### A00.1 Source of truth that exists

| Source                                          | Covers                                          | Status                                                                    |
| ----------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| `docs/MASTER.txt`                               | M00–M16 plan (§46), U1 list (§5), module scopes | Present. The only spec text for M01–M07.                                  |
| `docs/m08/` (2 files)                           | M08 clean C01–C07, final validation F01–F08     | Present (summary-level; the per-stage A/B instructions are not in git)    |
| `docs/m09/` … `docs/m13/` (23/22/22/22/7 files) | Instructions, contracts, audits, seal reports   | Present                                                                   |
| Open Design project `6bae1512-…`                | UI prototype, PRD v1.0, M14 UI instructions     | Present, read-only (E-07, E-08)                                           |
| `C:/Users/MECHREVO/Desktop/给cluade的ui.zip`    | M10 handoff bundle (DESIGN-HANDOFF/MANIFEST)    | Present, read-only, sha256 `61db3594…` (E-09)                             |
| Git authorship                                  | 271 commits on `m13-final`                      | All authored as `hairuibo-ai`; agent identity is NOT recoverable from git |

### A00.2 Milestone timeline (from `git rev-list` between seal tags, E-02)

| Milestone | Seal tag (sha)      | Commits in range | Date       | Spec in repo                              | Label                                       |
| --------- | ------------------- | ---------------- | ---------- | ----------------------------------------- | ------------------------------------------- |
| M00       | `m00-final` f39087a | 3                | 2026-09-09 | MASTER only                               | HISTORICAL_SPEC_UNAVAILABLE (detail)        |
| M01       | `m01-final` 9aaea62 | 3                | 2026-09-09 | MASTER §46                                | HISTORICAL_SPEC_UNAVAILABLE                 |
| M02       | `m02-final` f42b8a3 | 3                | 2026-09-09 | MASTER §46                                | HISTORICAL_SPEC_UNAVAILABLE                 |
| M03       | `m03-final` cf84758 | 2                | 2026-09-10 | MASTER §46                                | HISTORICAL_SPEC_UNAVAILABLE                 |
| M04       | `m04-final` 920b1ea | 2                | 2026-09-11 | MASTER §46                                | HISTORICAL_SPEC_UNAVAILABLE                 |
| M05       | `m05-final` 4076a2f | 1                | 2026-09-12 | MASTER §46                                | HISTORICAL_SPEC_UNAVAILABLE                 |
| M06       | `m06-final` d569aa0 | 1                | 2026-09-13 | MASTER §46                                | HISTORICAL_SPEC_UNAVAILABLE                 |
| M07       | `m07-final` 00a5151 | 1                | 2026-09-13 | MASTER §46                                | HISTORICAL_SPEC_UNAVAILABLE                 |
| M08       | `m08-final` 9b5b0a1 | 169              | 2026-10-08 | docs/m08 (2 summary files) + tags A37–B18 | Partial; per-stage instructions unavailable |
| M09       | `m09-final` 60c6a4e | 23               | 2026-10-09 | docs/m09                                  | Documented                                  |
| M10       | `m10-final` 45f129b | 17               | 2026-10-10 | docs/m10                                  | Documented                                  |
| M11       | `m11-final` a7acea5 | 14               | 2026-10-10 | docs/m11                                  | Documented                                  |
| M12       | `m12-final` 9644722 | 19               | 2026-10-11 | docs/m12                                  | Documented                                  |
| M13       | `m13-final` ab82902 | 13               | 2026-10-11 | docs/m13                                  | Documented                                  |

M01–M07 were each delivered as 1–3 large commits within five days. There are no per-milestone instruction,
acceptance or approval documents for them in the repository. Therefore, for every M01–M07 capability:
**APPROVAL_UNVERIFIED** (no user approval record) and the original acceptance criteria are
**HISTORICAL_SPEC_UNAVAILABLE**. Seal tags prove that the code was frozen, not that the user approved the behaviour.

### A00.3 Implementation lineage per subsystem

| Subsystem                                                  | Origin               | Current state on `m13-final`                                                   | Label                                                                        |
| ---------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Monorepo / Electron shell                                  | M01                  | `apps/desktop` (Electron 33) is the product                                    | CURRENT_IMPLEMENTATION                                                       |
| `apps/server` (NestJS)                                     | M01                  | Shell only, no consumer in desktop                                             | HISTORICAL_IMPLEMENTATION (unused)                                           |
| Database foundation (SQLite)                               | M02                  | `packages/database`, 3 scopes, MigrationRunner                                 | CURRENT_IMPLEMENTATION                                                       |
| Prisma schemas                                             | M02                  | `packages/database/prisma/*/schema.prisma`, not used at runtime                | SUPERSEDED_IMPLEMENTATION (better-sqlite3 migrations)                        |
| AI provider/model registry tables                          | M02                  | Tables exist; read by M09 prompt-model-profiles; no write path                 | CURRENT_IMPLEMENTATION (read-only)                                           |
| Project Core                                               | M03                  | create/open/close/backup/relocate services + 22 IPC                            | CURRENT_IMPLEMENTATION; UI only uses 3 channels                              |
| Asset Engine                                               | M04                  | 27 IPC; import handler is a DB-record placeholder                              | CURRENT_IMPLEMENTATION (incomplete); FUNCTIONAL_STATUS_UNVERIFIED for import |
| Character Engine                                           | M05                  | 45 IPC, no UI; AI proposal is a stub                                           | CURRENT_IMPLEMENTATION (backend only)                                        |
| Story Engine                                               | M06                  | 33 IPC, 2 used by portfolio                                                    | CURRENT_IMPLEMENTATION (backend mostly)                                      |
| Screenplay Engine                                          | M07                  | Package present; 36 channels declared in ipc-contracts with **no handler**     | CURRENT_IMPLEMENTATION (package); IPC layer never wired                      |
| Database Entry / Location / Expression / Action / Dialogue | M08-A                | 214 + 37 IPC; minimum English browser UI (A36)                                 | CURRENT_IMPLEMENTATION                                                       |
| World Map                                                  | M08-B                | world-map-core + 24 IPC + standalone page                                      | CURRENT_IMPLEMENTATION                                                       |
| FACS Knowledge / Authoring / 3D                            | (post-M08 side line) | 12 branches, not in `m13-final`                                                | UNMERGED_IMPLEMENTATION (see A03)                                            |
| Prompt Workspace + Director Core                           | M09                  | prompt-engine bridge to vendored `@prompt-skills/h3-prompt-director` (2df8044) | CURRENT_IMPLEMENTATION                                                       |
| Portfolio                                                  | M10                  | portfolio-domain/production + page                                             | CURRENT_IMPLEMENTATION                                                       |
| Workflow export                                            | M11                  | workflow-domain/production + page                                              | CURRENT_IMPLEMENTATION                                                       |
| ComfyUI mirror                                             | M12                  | session-scoped WebContentsView + overlay                                       | CURRENT_IMPLEMENTATION                                                       |
| Generation execution                                       | M13                  | execution-domain/production + 生成任务 page                                    | CURRENT_IMPLEMENTATION                                                       |
| Old "四库/九库" database layouts                           | (design)             | Open Design `database.v3-backup.html`; superseded by the 10-library spec       | SUPERSEDED_IMPLEMENTATION (design only)                                      |

No `REMOVED_IMPLEMENTATION` was found: the audit did not find capabilities that existed at an earlier seal
and were deleted later (checked by comparing `packages/*` and `apps/*` lists at each `mNN-final`; no package
disappeared).

---

## A01 — Early-code quality (M01–M08) per subsystem

Rating scale: VERIFIED_GOOD / ACCEPTABLE_WITH_DEBT / NEEDS_REMEDIATION / BLOCKED / INSUFFICIENT_EVIDENCE.
Functional defects and visual issues are kept separate; visual issues are in the UI diff report only.

### Cross-cutting finding Q-1 — M03–M08 IPC error contract loses the error (runtime-verified)

- QUALITY_ASSESSMENT: **NEEDS_REMEDIATION**
- EVIDENCE: `asset-handlers.ts`, `character-handlers.ts`, `database-entry-handlers.ts`, `project-handlers.ts`,
  `story-handlers.ts` use `throw serializeIpcError(error)` (a plain object). Electron reduces a thrown
  non-Error to its string form. Runtime capture (E-12) shows:
  `Error invoking remote method 'hairuibo:project:open': [object Object]`, and the 场景位置 page without an
  open project renders `Error: Error invoking remote method 'hairuibo:location:list': [object Object]`.
- RISKS: users and M14 UI cannot show error codes/messages from 378 handler registrations (`grep -c ipcMain.handle`:
  project 22, asset 27, character 45, story 33, database-entry 251 = dbentry 214 + location 37); error-code catalogue in
  `packages/error-codes` is unreachable from the renderer for these channels.
- CURRENT_RELEVANCE: High — every M14 page binding to M03–M08 backends depends on it.
- RECOMMENDED_ACTION: Pre-M14 API contract adjustment (gap G-01): adopt the M09–M13 `{ok,value}|{ok:false,error}`
  envelope, or throw `Error` with an encoded payload. Decision needed (contract change).

### Cross-cutting finding Q-2 — M03–M08 handlers lack sender checks and runtime validation

- QUALITY_ASSESSMENT: **ACCEPTABLE_WITH_DEBT**
- EVIDENCE: handler profile (E-04, CSV `SECURITY_NOTES`): asset 27 / character 45 / dbentry 251 / project 22 /
  story 33 `ipcMain.handle` registrations, 0 sender checks; requests are cast TypeScript types without
  validators. M09–M13 handlers validate input and check `event.sender` (comfy/execution) or use session guards.
- RISKS: only the app renderer can call them (context isolation + sandbox verified in E-12 home page), so the
  practical exposure is low today; risk grows if the ComfyUI mirror or another web content ever gets the preload.
- RECOMMENDED_ACTION: CONSOLIDATE_LATER; add validation when each channel gets bound in M14.

### Subsystem table

| Subsystem                       | QUALITY_ASSESSMENT              | EVIDENCE                                                                                                                                                                                                                                                                           | RISKS                                                                         | CURRENT_RELEVANCE              | RECOMMENDED_ACTION                                                                       |
| ------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------- |
| M01 monorepo / build            | ACCEPTABLE_WITH_DEBT            | build passes (E-05 build.log); 231 `.turbo` cache files tracked in git (`git ls-files \| grep .turbo/`)                                                                                                                                                                            | noisy diffs, cache churn in commits                                           | Medium                         | Untrack `.turbo` in a housekeeping change (user decision)                                |
| M01 `apps/server`               | INSUFFICIENT_EVIDENCE           | NestJS shell, 1 test file, no desktop consumer                                                                                                                                                                                                                                     | dead weight / confusion                                                       | Low                            | REQUIRES_USER_DECISION (keep as future cloud shell or deprecate)                         |
| M02 database / migrations       | VERIFIED_GOOD                   | 44 test files; prepare-runtime ran all 3 scope migrations with 0 errors (E-11)                                                                                                                                                                                                     | 5 tables unreferenced (Q-5)                                                   | High                           | KEEP                                                                                     |
| M02 Prisma schemas              | NEEDS_REMEDIATION (stale)       | `packages/database/prisma/{global,project,registry}/schema.prisma`; runtime uses SQL migrations                                                                                                                                                                                    | schema drift misleads readers                                                 | Low                            | DEPRECATE_CANDIDATE after dependency analysis                                            |
| M02 AI provider registry        | ACCEPTABLE_WITH_DEBT            | APP_REGISTRY tables `t_ai_provider_profile`/`t_ai_model_profile`/`t_credential_reference`; repositories support create/update/softDelete but no service/IPC exposes writes; `prompt-credential-reader.ts` only decrypts (`safeStorage.decryptString`), nothing in the app encrypts | Settings → API 管理 cannot be implemented without a write path                | **Critical for M14**           | NEEDS_PRE_M14_API (G-03)                                                                 |
| M03 project core                | ACCEPTABLE_WITH_DEBT            | 17 test files; createProject service exists; UI exposes no create action (E-12 `createProjectUi=false`); registry entries display as `未命名项目` (portfolio-page.tsx:74–86)                                                                                                       | users cannot start a project from the app                                     | **Critical**                   | NEEDS_PRE_M14_API/contract (G-02: create + displayName)                                  |
| M04 asset engine                | NEEDS_REMEDIATION               | `asset-handlers.ts:124–163`: IMPORT/REPLACE pass `''` mime, `0` size, `''` hash and the source path as storagePath; no file copy                                                                                                                                                   | imported assets point at user files outside the project; integrity hash empty | **Critical** for 资产/参考素材 | NEEDS_PRE_M14_API (G-05)                                                                 |
| M05 character engine            | ACCEPTABLE_WITH_DEBT            | 45 IPC, 0 UI consumers; `CharacterAIProposalService` is "a placeholder implementation" (`character-ai-proposal-service.ts:7`) wired to IPC at `character-handlers.ts:845/863/876`                                                                                                  | UI could present fake AI output as real                                       | High (角色库)                  | Bind CRUD in M14; HIDE AI proposal until a real provider exists (REQUIRES_USER_DECISION) |
| M06 story engine                | ACCEPTABLE_WITH_DEBT            | 13 test files; 33 IPC, 2 bound (portfolio)                                                                                                                                                                                                                                         | none beyond Q-1/Q-2                                                           | High (写作台)                  | KEEP; bind in M14                                                                        |
| M07 screenplay engine           | NEEDS_REMEDIATION (integration) | 18 test files in package; 36 channels (`script` 30, `aiwriting` 6) declared in ipc-contracts with no handler (E-04); only `MockScreenplayAIGateway` exists (`ai-writing-service.ts:129`)                                                                                           | 写作台 剧本 cannot be built                                                   | **Critical**                   | NEEDS_PRE_M14_API (G-06)                                                                 |
| M08-A database entries          | ACCEPTABLE_WITH_DEBT            | 12+4 test files; 208/214 dbentry and 35/37 location channels unbound; A36 UI is English, read-only list                                                                                                                                                                            | product DB (10 libraries, Global/Project, import/export) not reachable        | **Critical**                   | Bind in M14; contract review for library tree (G-07)                                     |
| M08-A hand-written test schemas | NEEDS_REMEDIATION (test debt)   | asset/character/location tests create tables by hand instead of running migrations                                                                                                                                                                                                 | tests can pass while migrations drift                                         | Medium                         | CONSOLIDATE_LATER                                                                        |
| M08-B world map                 | ACCEPTABLE_WITH_DEBT            | 23/24 channels bound; page shows raw project ids (`Open 5eb0c59b-… (active)`, E-12) and English labels                                                                                                                                                                             | Visual/IA only                                                                | Medium                         | REMAP_TO_APPROVED_PAGE (作品集 → 地图)                                                   |
| Persistence hygiene             | ACCEPTABLE_WITH_DEBT            | 5 tables unreferenced outside migrations (Q-5)                                                                                                                                                                                                                                     | confusion only                                                                | Low                            | DEPRECATE_CANDIDATE after dependency analysis                                            |

### Q-5 — Unreferenced tables (from CSV rows `DB_TABLE-0006/0047/0072/0077/0078`)

| Table                                   | Scope           | Interpretation                                                                            |
| --------------------------------------- | --------------- | ----------------------------------------------------------------------------------------- |
| `t_schema_version`                      | GLOBAL, PROJECT | Created in `001`; versioning moved to `_migrations` (MigrationRunner). Orphan.            |
| `t_script_recovery_snapshot`            | PROJECT         | Created by M07 migration; never written (screenplay IPC never wired).                     |
| `t_asset_link_new` / `t_asset_link_old` | PROJECT         | Transient tables inside a rebuild migration (rename dance), not persisted product tables. |

### M09–M13 (summary)

M09–M13 have instructions, contracts, audit and seal reports in `docs/m09..m13`, consistent `{ok}` IPC envelopes,
input validators, and session/sender guards. They are rated **VERIFIED_GOOD** for contract quality with the
following carried debt: no create-project UI (they all say "先打开已有项目"), M12 endpoint deliberately
session-only, and the M13 `生成任务` U1 entry has no Open Design approval (see UI diff).

### Test execution status

The workspace test suites were executed by this audit with `pnpm -r --workspace-concurrency=1 --no-bail run test`
(node ABI). Result: exit 0; Vitest 249 files / 5,188 tests passed, node:test 208 passed, 0 failures (E-14). A test file's existence is never used as evidence that a
feature works; only the runtime capture (E-12) and the executed suites are.
