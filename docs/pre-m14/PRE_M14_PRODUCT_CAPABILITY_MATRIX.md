# PRE-M14 — Product Capability Matrix (A05), Unmerged Work (A03), Extra Features (A06)

Baseline `m13-final` (`ab82902`). Product reference: PRD v1.0 (`哈睿波特_AI工作站_UI与功能_PRD_v1.0.docx`, text
extract E-08), MASTER §5/§46, Open Design MODS (E-07), M14 UI instructions in the Open Design project (E-07).

Status vocabulary: FULLY_IMPLEMENTED / BACKEND_ONLY / UI_ONLY / PARTIALLY_INTEGRATED / UNREACHABLE /
PLANNED_NOT_IMPLEMENTED / UNMERGED / NOT_FOUND / UNVERIFIED.

Column meaning:

- **Main** = present on `m13-final`; **Branch** = only on an unmerged branch.
- **Design** = an Open Design screen covers it (`Y` / `N` / `partial`), with its approval provenance in the UI diff report.
- **Access** = reachable by a user in the running app (runtime capture E-12), not just by code.
- **Tested** = `RUN` means the package suite was executed in this audit (E-14); `RT` means exercised in the runtime
  capture; `—` means no executed evidence.
- **M14-ready** = the backend/API is sufficient for M14 UI binding without new APIs (`Y` / `N` → gap id in
  [PRE_M14_API_GAPS_AND_DECISIONS.md](PRE_M14_API_GAPS_AND_DECISIONS.md)).

Interface counts are taken from [PRE_M14_INTERFACE_INVENTORY.csv](PRE_M14_INTERFACE_INVENTORY.csv)
(group = prefix of the channel constant; `bound` = END_TO_END_BOUND).

## A05.1 Matrix

### Project and settings

| Capability                                                   | Status                                                   | Main      | Branch | Design                                          | Access                             | Tested  | M14-ready                         | Evidence                                   |
| ------------------------------------------------------------ | -------------------------------------------------------- | --------- | ------ | ----------------------------------------------- | ---------------------------------- | ------- | --------------------------------- | ------------------------------------------ |
| Create project                                               | BACKEND_ONLY                                             | Y         | —      | N (no screen shows it)                          | **No** (`createProjectUi=false`)   | RUN     | N (G-02)                          | project 3/22 bound; E-12                   |
| Open recent project                                          | PARTIALLY_INTEGRATED                                     | Y         | —      | partial (portfolio)                             | Yes, but options read `未命名项目` | RUN, RT | N (G-02 displayName)              | portfolio-page.tsx:74–86; E-12             |
| Close / backup / restore / relocate / clone / import project | BACKEND_ONLY                                             | Y         | —      | N                                               | No                                 | RUN     | Y (bind)                          | 19 project channels unbound                |
| Error reporting to UI for M03–M08                            | PARTIALLY_INTEGRATED (defect)                            | Y         | —      | —                                               | Shows `[object Object]`            | RT      | N (G-01)                          | E-12 projectOpenError                      |
| 总设置 (settings) page                                       | PLANNED_NOT_IMPLEMENTED                                  | N         | —      | Y `settings.html` (15 sections)                 | No                                 | —       | N (G-03, G-04)                    | App.tsx NAV_ITEMS                          |
| API 管理: AI provider/model/credential write                 | NOT_FOUND (no service/IPC write path; repositories only) | read-only | —      | Y (`api-management-design.md`, `api-config.js`) | No                                 | —       | N (G-03)                          | prompt-credential-reader.ts (decrypt only) |
| 视频模型 settings                                            | NOT_FOUND                                                | N         | —      | Y (settings section)                            | No                                 | —       | N (G-03)                          | —                                          |
| ComfyUI endpoint persistence                                 | NOT_FOUND by design (M12 session-only)                   | —         | —      | Y (settings → ComfyUI)                          | No                                 | —       | NEEDS_DESIGN_CLARIFICATION (G-04) | comfy-connection.ts:2 "Never persisted"    |

### 提示词 (Prompt)

| Capability                                      | Status               | Main | Branch | Design                                     | Access                   | Tested  | M14-ready                       | Evidence                     |
| ----------------------------------------------- | -------------------- | ---- | ------ | ------------------------------------------ | ------------------------ | ------- | ------------------------------- | ---------------------------- |
| Prompt generation via Director Core             | FULLY_IMPLEMENTED    | Y    | —      | Y `prompts.html`                           | Yes (after project open) | RUN, RT | Y                               | prompt 13/13 bound; M09 seal |
| Prompt page structure (U2 平台 + U3 three-zone) | UI structure differs | Y    | —      | Y                                          | Yes                      | RT      | Y (UI only)                     | UI diff D-P1                 |
| @mention references (characters/assets)         | PARTIALLY_INTEGRATED | Y    | —      | Y `prompt-mention-design.md`, `mention.js` | partial                  | RUN     | N (G-08 depends on 角色库/资产) | —                            |
| Execution package → workflow                    | FULLY_IMPLEMENTED    | Y    | —      | Y                                          | Yes                      | RUN     | Y                               | M09/M11 seals                |

### 写作台 (Writing: story / screenplay)

| Capability                            | Status                                      | Main        | Branch | Design                      | Access                           | Tested     | M14-ready    | Evidence                                                  |
| ------------------------------------- | ------------------------------------------- | ----------- | ------ | --------------------------- | -------------------------------- | ---------- | ------------ | --------------------------------------------------------- |
| Story / outline / acts / scenes (M06) | BACKEND_ONLY                                | Y           | —      | Y `writing.html`            | No (2/33 used only by portfolio) | RUN        | Y (bind)     | story 2/33 bound                                          |
| Screenplay editor (M07)               | BACKEND_ONLY (package, no IPC)              | Y (package) | —      | Y `writing.html`            | No                               | RUN        | **N (G-06)** | `script` 30 + `aiwriting` 6 channels declared, 0 handlers |
| AI writing assistance                 | PLANNED_NOT_IMPLEMENTED (mock gateway only) | mock        | —      | partial                     | No                               | RUN (mock) | N (G-06)     | ai-writing-service.ts:129                                 |
| Focus mode / sizing                   | PLANNED_NOT_IMPLEMENTED (design only)       | N           | —      | Y (M14 写作台 instructions) | No                               | —          | Y (UI only)  | E-07                                                      |

### 角色库 (Characters)

| Capability                                     | Status                         | Main | Branch                  | Design              | Access | Tested     | M14-ready                                   | Evidence                           |
| ---------------------------------------------- | ------------------------------ | ---- | ----------------------- | ------------------- | ------ | ---------- | ------------------------------------------- | ---------------------------------- |
| Character CRUD, relations, state nodes, assets | BACKEND_ONLY                   | Y    | —                       | Y `characters.html` | No     | RUN        | Y (bind)                                    | character 0/45 bound               |
| Character AI proposal                          | UNVERIFIED (stub wired to IPC) | stub | —                       | N                   | No     | RUN (stub) | N — REQUIRES_USER_DECISION                  | character-ai-proposal-service.ts:7 |
| Character ↔ expression linkage (表情联动)      | BACKEND_ONLY                   | Y    | FACS branches extend it | Y (characters.html) | No     | RUN        | partial (DEPENDS_ON_UNMERGED_WORK for FACS) | M08-A12 tables                     |

### 作品集 (Portfolio)

| Capability                                                    | Status                               | Main    | Branch | Design                                      | Access                        | Tested  | M14-ready | Evidence              |
| ------------------------------------------------------------- | ------------------------------------ | ------- | ------ | ------------------------------------------- | ----------------------------- | ------- | --------- | --------------------- |
| 电影台 / 短剧台 works, episodes, director, generation records | FULLY_IMPLEMENTED (M10 scope)        | Y       | —      | Y `portfolio.html` (M10 contract)           | Yes (after project open)      | RUN, RT | Y         | portfolio 10/10 bound |
| 创意广告 platform                                             | PLANNED_NOT_IMPLEMENTED ("即将上线") | —       | —      | partial                                     | Disabled tab                  | RT      | N         | E-12 text             |
| U3 四页签 作品简介/大纲/角色关系图/地图                       | PARTIALLY_INTEGRATED                 | partial | —      | Y (M14 补充指令 L176)                       | 地图 only as separate U1 page | RT      | N (G-09)  | UI diff D-W1          |
| World map (2D/3D, places, routes, terrain)                    | FULLY_IMPLEMENTED as standalone page | Y       | —      | placement only (地图 tab, floating windows) | Yes (U1 世界地图)             | RUN, RT | Y (remap) | worldmap 23/24 bound  |

### 数据库 (Database, 10 libraries per M14 数据库模块指令 §二)

| Capability                                            | Status                                                                               | Main         | Branch                       | Design                                       | Access                                    | Tested  | M14-ready                                | Evidence                          |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------ | ---------------------------- | -------------------------------------------- | ----------------------------------------- | ------- | ---------------------------------------- | --------------------------------- |
| 动作库 (Action / ActionSequence)                      | PARTIALLY_INTEGRATED (read-only English list)                                        | Y            | —                            | Y `database.html`                            | Yes (U1 动作)                             | RUN, RT | Y (bind CRUD)                            | dbentry 6/214 bound overall       |
| 表情库 (Expression, FACS AU)                          | PARTIALLY_INTEGRATED                                                                 | Y            | FACS authoring/3D (UNMERGED) | Y `database.html`, `facs-expression-v4.html` | Yes (U1 表情)                             | RUN, RT | partial (DEPENDS_ON_UNMERGED_WORK, G-10) | —                                 |
| 场景库 (Location + Scene Template)                    | PARTIALLY_INTEGRATED                                                                 | Y            | —                            | Y                                            | Yes (U1 场景位置; errors without project) | RUN, RT | Y (bind)                                 | location 2/37 bound               |
| 对话库 (DialogueCase / Turn)                          | PARTIALLY_INTEGRATED                                                                 | Y            | —                            | Y                                            | Yes (U1 对白)                             | RUN, RT | Y (bind)                                 | —                                 |
| 镜头 / 光影 / 服装 / 道具 / 声音 / 俗语 libraries     | NOT_FOUND (no dedicated domain model; only generic `t_database_entry.category` text) | generic only | —                            | Y                                            | No                                        | —       | N (G-07)                                 | builtin-migrations.ts:181         |
| Library → 3-level category tree → entry               | NOT_FOUND (flat `category` column)                                                   | N            | —                            | Y                                            | No                                        | —       | N (G-07)                                 | same                              |
| Global vs Project scope, copy/sync/fork, delete guard | BACKEND_ONLY                                                                         | Y            | —                            | Y                                            | No                                        | RUN     | Y (bind)                                 | M08-A26/A27/A31/A33               |
| Whole-library import / export                         | BACKEND_ONLY (import/update services)                                                | Y            | —                            | Y                                            | No                                        | RUN     | partial (export contract G-07)           | database-import-service.ts        |
| Generic 资料库 browser (A36)                          | UI_ONLY minimum browser (English)                                                    | Y            | —                            | N (replaced by 10-library design)            | Yes (U1 资料库)                           | RT      | —                                        | E-12 "No database entries found." |

### 资产 (Assets)

| Capability                                           | Status                                           | Main | Branch | Design                                  | Access       | Tested                         | M14-ready    | Evidence                  |
| ---------------------------------------------------- | ------------------------------------------------ | ---- | ------ | --------------------------------------- | ------------ | ------------------------------ | ------------ | ------------------------- |
| Asset import / replace (file copy, hash, mime, size) | PARTIALLY_INTEGRATED (DB record only)            | Y    | —      | partial (参考素材 in prompts/portfolio) | No           | RUN (tests assert placeholder) | **N (G-05)** | asset-handlers.ts:124–163 |
| Asset list / tag / link / delete                     | BACKEND_ONLY                                     | Y    | —      | partial                                 | No           | RUN                            | Y (bind)     | asset 0/27 bound          |
| Generation results saved as assets (M13)             | FULLY_IMPLEMENTED (stub-tested; live NOT_TESTED) | Y    | —      | N (no M13 screen)                       | via 生成任务 | RUN                            | Y            | M13 seal flags            |

### 工作流 / ComfyUI / 生成

| Capability                                            | Status                                              | Main | Branch | Design                                    | Access            | Tested                         | M14-ready                           | Evidence                                         |
| ----------------------------------------------------- | --------------------------------------------------- | ---- | ------ | ----------------------------------------- | ----------------- | ------------------------------ | ----------------------------------- | ------------------------------------------------ |
| Workflow export (templates, checks, package, records) | FULLY_IMPLEMENTED                                   | Y    | —      | Y `workflow.html` (provenance UNVERIFIED) | Yes               | RUN, RT                        | Y                                   | workflow 10/10 bound (M11)                       |
| ComfyUI mirror (session endpoint, overlay)            | FULLY_IMPLEMENTED (no live ComfyUI in this audit)   | Y    | —      | Y `comfyui.html` (approved by hash, M12)  | Yes               | RUN, RT (not-configured state) | Y                                   | 9 `workflow:comfyui-*` per-window channels bound |
| Generation execution (submit/cancel/recover/results)  | FULLY_IMPLEMENTED (stub execution; LIVE NOT_TESTED) | Y    | —      | N                                         | Yes (U1 生成任务) | RUN, RT                        | Y; placement REQUIRES_USER_DECISION | generation 7/7 bound                             |

## A05.2 Summary counts (computed from the tables above)

38 capability rows; one of them ("Prompt page structure") is a UI-structure row and carries no capability status.
The first status label of each remaining row is counted:

| Status                  | Count                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| FULLY_IMPLEMENTED       | 8                                                                                                                   |
| PARTIALLY_INTEGRATED    | 9 (includes the M03–M08 error-reporting defect row)                                                                 |
| BACKEND_ONLY            | 9                                                                                                                   |
| UI_ONLY                 | 1 (A36 generic 资料库 browser)                                                                                      |
| PLANNED_NOT_IMPLEMENTED | 4                                                                                                                   |
| NOT_FOUND               | 5                                                                                                                   |
| UNVERIFIED              | 1 (Character AI proposal stub)                                                                                      |
| UNREACHABLE             | 0 — every mainline backend is exposed through preload; "Access = No" rows are BACKEND_ONLY because no UI calls them |
| UNMERGED                | FACS knowledge/authoring/3D line, tracked separately in A03 (not a mainline row)                                    |
| **Total counted**       | **37**                                                                                                              |

---

## A03 — Multi-agent and unmerged work

Source: `.tmp/pre-m14/artifacts/branch-merge-status.tsv` (E-03), `git worktree list`, `git log`.
All 73 branches were checked with `git merge-base --is-ancestor <branch> m13-final`.

### A03.1 FACS knowledge / authoring line — UNMERGED

| Field                    | Value                                                                                                                                                                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SOURCE_BRANCH            | `codex/cf02-facs-production-runtime` (tip `017778b`, most complete), `codex/facs-canonical-data-seal`, `feature/facs-authoring-a`, `feature/facs-authoring-b-interface-prep`, `feature/facs-knowledge-implement-a/b/c/c-builtin-guard/d/e/e-packaging-hotfix`, `integration/3d` (12 branches)  |
| SOURCE_WORKTREE          | `D:/hairuibo-worktrees/hairuibo-3d`, `D:/hairuibo-worktrees/hairuibo-authoring-b`                                                                                                                                                                                                              |
| AVAILABLE_COMMITS        | 14 commits ahead of their merge base, 156 behind `m13-final`; ~216 files, +37,646 lines (`git diff --stat m13-final...017778b`)                                                                                                                                                                |
| FUNCTIONAL_SCOPE         | New packages `facs-knowledge-core`, `facs-preflight`; canonical FACS dataset + production seed; knowledge repository/indexes; FacialPerformanceResolver; FACS Authoring workspace and atomic expression save; read-only FACS IPC/preload; docs `FACS_FINAL_SEAL.md`, `M14-FACS-UI-CONTRACT.md` |
| CURRENT_STATUS           | UNMERGED; no tags; branch-local "seal" docs only                                                                                                                                                                                                                                               |
| MAINLINE_EQUIVALENT      | Partial: mainline has M08-A10/A11 FACS extension set, expression AU/phase tables and the expression library, but **not** the knowledge core, preflight, authoring workspace or 3D face UI                                                                                                      |
| INTEGRATION_DEPENDENCIES | Touches `apps/desktop` (75 files), `database-entry-core` (30), `ipc-contracts` (9), `error-codes`; 156 commits of drift (M09–M13 changed ipc-contracts, handlers, migrations) → conflicts expected                                                                                             |
| EVIDENCE                 | E-03; Open Design `facs-3d-ui-handoff.md`, `facs-expression-v4.html`                                                                                                                                                                                                                           |

### A03.2 3D world map (M08-B) — MERGED (distinct from FACS 3D)

`feature/m08-b01` … `feature/m08-b11-b18-world-map-final` are all ancestors of `m13-final` (tags B01–B18).
The 3D import adapters (B06) are in mainline. **FACS 3D (facial) and 3D world map are separate scopes;** only
FACS is unmerged.

### A03.3 Other unmerged branches

| Branch                                              | Ahead | Content                          | Assessment                                                         |
| --------------------------------------------------- | ----- | -------------------------------- | ------------------------------------------------------------------ |
| `prep/m08-a31-a34`                                  | 1     | `.gitignore` adds `.tmp/`        | Already equivalent in mainline (`.tmp/` ignored) — no action       |
| `prep/m09-blocker-closure`                          | 3     | docs(m09) audit notes            | Documentation only                                                 |
| `prep/m09-foundation-audit`                         | 1     | M09 prep audit doc               | Documentation only                                                 |
| `recovery/w1-location-reorder-preserve`             | 1     | location-core repository reorder | Preserved work; REQUIRES_USER_DECISION (likely superseded by A20+) |
| Director Core (`@prompt-skills/h3-prompt-director`) | 0     | vendored tgz pinned to `2df8044` | No unpinned commits found in the source repo                       |

---

## A06 — Extra / unplanned features

"Planned" = present in PRD v1.0, MASTER §46, or the Open Design MODS/M14 instructions. Approval uncertainty is
not authorization to remove anything; no item below is marked for deletion.

| Item                                                                                              | Type                                                                                   | Evidence                          | Action                                                            |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------- |
| U1 生成任务 (M13 execution page)                                                                  | APPROVAL_UNKNOWN (M13 instruction §10 asked for a minimum UI; not in Open Design MODS) | docs/m13 instruction; app.js MODS | REQUIRES_USER_DECISION (keep in U1, or move under ComfyUI/作品集) |
| U1 资料库 (A36 generic browser)                                                                   | POTENTIAL_DUPLICATE of 数据库                                                          | App.tsx; M14 数据库模块指令       | REMAP_TO_APPROVED_PAGE (数据库)                                   |
| U1 表情 / 动作 / 对白 / 场景位置                                                                  | UNAPPROVED_USER_EXPOSURE at U1 level (approved inside 数据库)                          | M14 数据库模块指令 §二            | REMAP_TO_APPROVED_PAGE                                            |
| U1 世界地图                                                                                       | UNAPPROVED_USER_EXPOSURE at U1 level (approved as 作品集 地图 tab/floating window)     | M14 补充指令 L176–201             | REMAP_TO_APPROVED_PAGE                                            |
| Home / app-info page (title click)                                                                | APPROVAL_UNKNOWN (diagnostic)                                                          | App.tsx `home` route              | HIDE_FROM_UI candidate — REQUIRES_USER_DECISION                   |
| Badge "M12 · ComfyUI 镜像"                                                                        | UNAPPROVED_USER_EXPOSURE (stale milestone text)                                        | header                            | HIDE_FROM_UI (M14 UI)                                             |
| Character AI proposal stub (3 channels)                                                           | NECESSARY_INTERNAL_INTERFACE today; must not surface as real AI                        | character-handlers.ts:845         | HIDE_FROM_UI until implemented — REQUIRES_USER_DECISION           |
| Screenplay `script`/`aiwriting` channels (36, no handler)                                         | UNUSED_OR_ORPHANED (contract only)                                                     | E-04                              | NEEDS_PRE_M14_API or DEPRECATE_CANDIDATE — REQUIRES_USER_DECISION |
| `apps/server` NestJS shell                                                                        | UNUSED_OR_ORPHANED                                                                     | apps/server                       | REQUIRES_USER_DECISION                                            |
| Prisma schemas                                                                                    | LEGACY_COMPATIBILITY_INTERFACE (stale)                                                 | packages/database/prisma          | DEPRECATE_CANDIDATE after dependency analysis                     |
| 5 unreferenced tables                                                                             | UNUSED_OR_ORPHANED                                                                     | CSV DB_TABLE rows                 | DEPRECATE_CANDIDATE after dependency analysis                     |
| 1,454 unconsumed package exports + 13 Core bridge exports                                         | NECESSARY_INTERNAL_INTERFACE / public package API                                      | CSV PACKAGE_EXPORT rows           | CONSOLIDATE_LATER (no action before M14)                          |
| 366 backend channels without UI                                                                   | APPROVED_PRODUCT_INTERFACE awaiting UI (M03–M08 scopes in MASTER)                      | CSV IPC rows                      | KEEP; bind in M14 per approved page                               |
| Open Design `wm-selftest.html`, `workstation.html`, `database.v3-backup.html`, `*.v*-backup.html` | Design-side prototypes/backups, not product screens                                    | E-07                              | Not to be implemented                                             |
