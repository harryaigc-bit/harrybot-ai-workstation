# PRE-M14 — API Gaps and Decisions (A07)

Delivery model (from the audit instruction): **Pre-M14 = backend/API**, **Open Design = final UI spec**,
**M14 = implement the approved UI and bind interfaces.** This audit implemented none of the APIs below.

Classes: READY_FOR_UI_BINDING / NEEDS_PRE_M14_API / NEEDS_CONTRACT_ADJUSTMENT / NEEDS_DESIGN_CLARIFICATION /
DEPENDS_ON_UNMERGED_WORK / BLOCKED_BY_MISSING_EVIDENCE.

Channel ids are `hairuibo:<group>:<name>` constants from `packages/ipc-contracts`; bound/unbound counts come from
[PRE_M14_INTERFACE_INVENTORY.csv](PRE_M14_INTERFACE_INVENTORY.csv).

## 1. Gap register

### G-01 — M03–M08 IPC error envelope · NEEDS_CONTRACT_ADJUSTMENT

| Field                   | Value                                                                                                                                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intended interaction    | Every page shows the error state required by DESIGN-MANIFEST (`requiredStates: error`) with a readable message/code                                                                                                                |
| Missing capability      | Errors thrown as plain objects arrive as `[object Object]` (runtime-verified, E-12)                                                                                                                                                |
| Reusable services       | `serializeIpcError`, `packages/error-codes`, the M09–M13 `{ok,value}\|{ok:false,error}` envelope and validators                                                                                                                    |
| API contract            | Option A: wrap M03–M08 handlers in the `{ok}` envelope (renderer API changes; 86 bound callers unaffected, they are M09–M13). Option B: throw `new Error(JSON.stringify(serialized))` and decode in preload (no signature change). |
| Data ownership          | n/a                                                                                                                                                                                                                                |
| Permission / validation | Add `event.sender` checks and request validators while touching the handlers (Q-2)                                                                                                                                                 |
| Scope                   | 378 handler registrations in 5 files                                                                                                                                                                                               |
| Dependencies            | none                                                                                                                                                                                                                               |
| Order                   | **1** (every other binding depends on it)                                                                                                                                                                                          |

### G-02 — Project creation and named project list · NEEDS_CONTRACT_ADJUSTMENT + NEEDS_DESIGN_CLARIFICATION

| Field                   | Value                                                                                                                                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intended interaction    | User creates a work/project and picks it by name (`writing.html` 新建作品; portfolio/prompt pickers)                                                                                                     |
| Missing capability      | No create UI; registry list yields no display name → `未命名项目` (portfolio-page.tsx:74–86)                                                                                                             |
| Reusable services       | `ProjectService.create`, `ProjectRegistryService`, `project.CREATE` / `LIST_RECENT` channels (registered, unbound)                                                                                       |
| API contract            | `LIST_RECENT` returns `{projectId, projectRoot, displayName, type, lastOpenedAt}`; displayName read from the project DB or cached in the registry at register/rename time; create returns the same shape |
| Data ownership          | APP_REGISTRY (list cache) ← PROJECT (`t_project` name is the source)                                                                                                                                     |
| Permission / validation | Storage parent chosen through a main-process dialog; name length/charset validation                                                                                                                      |
| Scope                   | project group (22 channels)                                                                                                                                                                              |
| Dependencies            | Design: is 作品 (portfolio work) = M03 Project, or one Project with many 作品? (PRD/M10 contract use both terms)                                                                                         |
| Order                   | 2                                                                                                                                                                                                        |

### G-03 — AI provider / model / credential management · NEEDS_PRE_M14_API

| Field                   | Value                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intended interaction    | 总设置 → API 管理 and 视频模型 (`settings.html`, `api-management-design.md`, `api-config.js`)                                                                                                                                                                                                                                                                                                                                             |
| Missing capability      | Repository-level writes exist but no service or IPC exposes them; the app only reads profiles (`prompt-model-profiles.ts`, `portfolio-model-commands.ts`); credentials can only be decrypted (`prompt-credential-reader.ts:40`) — nothing in the app encrypts/stores a secret                                                                                                                                                             |
| Reusable services       | APP_REGISTRY tables `t_ai_provider_profile`, `t_ai_model_profile`, `t_credential_reference`, `t_app_setting`; `AIProviderProfileRepository` / `AIModelProfileRepository` / `CredentialReferenceRepository` (inherit `create/update/softDelete` from `RepositoryBase`, packages/database/src/repositories/repository-base.ts:104–180); `ProjectAISettingsService` (per-project defaults); M09 model-profile reader; Electron `safeStorage` |
| API contract            | `settings:provider-list/upsert/delete`, `settings:model-list/upsert/delete`, `settings:credential-set/clear/status` (status returns presence only — **never returns the secret**), `settings:provider-test` (no paid call by default)                                                                                                                                                                                                     |
| Data ownership          | APP_REGISTRY (provider/model/credential-reference rows); secret bytes in a `safeStorage`-encrypted file under userData, main-process only                                                                                                                                                                                                                                                                                                 |
| Permission / validation | sender check; secrets never cross to the renderer; validate base URLs; redact in logs                                                                                                                                                                                                                                                                                                                                                     |
| Scope                   | new channel group                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Dependencies            | G-01 pattern                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Order                   | 3                                                                                                                                                                                                                                                                                                                                                                                                                                         |

### G-04 — ComfyUI endpoint persistence · NEEDS_DESIGN_CLARIFICATION

| Field                   | Value                                                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Intended interaction    | 总设置 → ComfyUI section (`settings.html`)                                                                                              |
| Missing capability      | M12 made the endpoint deliberately session-only (`comfy-connection.ts:2` "Never persisted"; UI copy "地址只在本次运行中使用，不会保存") |
| Reusable services       | M12 connection/validation code                                                                                                          |
| API contract            | If approved: `comfy:endpoint-get/set/clear` storing only host/port in GLOBAL; auth stays in ComfyUI                                     |
| Data ownership          | GLOBAL                                                                                                                                  |
| Permission / validation | localhost/LAN validation as in M12                                                                                                      |
| Scope                   | small                                                                                                                                   |
| Dependencies            | **User decision**: does the settings design supersede the sealed M12 rule?                                                              |
| Order                   | after decision                                                                                                                          |

### G-05 — Asset import pipeline · NEEDS_PRE_M14_API

| Field                   | Value                                                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intended interaction    | 参考素材 in 提示词, 作品集, 数据库 entries, 写作台 references                                                                                                                                      |
| Missing capability      | `asset.IMPORT/REPLACE` record `''` mime, `0` size, `''` hash and the user's original path as storagePath; no file copy into the project (asset-handlers.ts:124–163)                                |
| Reusable services       | `AssetService.import/replace`, duplicate-decision logic, project storage layout from M03                                                                                                           |
| API contract            | Main process opens the file dialog (or receives a path from a drop), copies into the project assets folder, computes sha256/size/mime, then calls the service; renderer never supplies storagePath |
| Data ownership          | PROJECT (asset rows + files under projectRoot)                                                                                                                                                     |
| Permission / validation | sender check; size limits; type allow-list; path traversal guard                                                                                                                                   |
| Scope                   | asset group (27 channels; 2 change)                                                                                                                                                                |
| Dependencies            | G-01                                                                                                                                                                                               |
| Order                   | 4                                                                                                                                                                                                  |

### G-06 — Screenplay (剧本) IPC layer · NEEDS_PRE_M14_API

| Field                   | Value                                                                                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intended interaction    | 写作台 screenplay editor, versions (版本历史), import/export, navigator, search/replace                                                                               |
| Missing capability      | 36 channels (`script` 30, `aiwriting` 6) declared in ipc-contracts, **no handler registered**, no preload consumer                                                    |
| Reusable services       | `packages/screenplay-engine` (18 test files, 127 unconsumed exports)                                                                                                  |
| API contract            | Implement handlers for the existing 30 `script:*` channels as declared; `aiwriting:*` only after G-03 provides a real provider (today only `MockScreenplayAIGateway`) |
| Data ownership          | PROJECT (M07 tables)                                                                                                                                                  |
| Permission / validation | validators per request; sender check                                                                                                                                  |
| Scope                   | 30 channels now, 6 later                                                                                                                                              |
| Dependencies            | G-01; `aiwriting` depends on G-03                                                                                                                                     |
| Order                   | 5                                                                                                                                                                     |

### G-07 — Database library tree (10 libraries, ≤3-level categories, per-work groups, export) · NEEDS_PRE_M14_API + NEEDS_CONTRACT_ADJUSTMENT

| Field                   | Value                                                                                                                                                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intended interaction    | 数据库 → 10 libraries (动作/表情/场景/镜头/光影/服装/道具/声音/俗语/对话) → ≤3 category levels → entry; 对话库/服装库 grouped as 通用 + 《作品》; Global/Project; whole-library import/export (M14 数据库模块指令 §一–十二)                                                                        |
| Missing capability      | `t_database_entry.category` is a flat TEXT column (builtin-migrations.ts:181); no library entity, no category tree; dedicated domain models exist only for Action, Expression, Dialogue, Scene Template/Location; 镜头/光影/服装/道具/声音/俗语 have none; whole-library export contract not found |
| Reusable services       | DatabaseEntryService, DomainPayloadContributor registry, import/update/sync/delete-guard services, WorkScope binding                                                                                                                                                                               |
| API contract            | `dbentry:library-list`, `dbentry:category-tree-get/create/rename/move/delete` (max depth 3), entry list filtered by library+category+scope, `dbentry:library-export/import`                                                                                                                        |
| Data ownership          | GLOBAL (templates) and PROJECT (facts); migration needed for category tree → **migration change, outside this audit**                                                                                                                                                                              |
| Permission / validation | depth ≤ 3; Global→Project never silently overwrites (PRD L164/L345)                                                                                                                                                                                                                                |
| Scope                   | dbentry group (214 channels, 6 bound) + new                                                                                                                                                                                                                                                        |
| Dependencies            | G-01; design confirmation of the six libraries' fields                                                                                                                                                                                                                                             |
| Order                   | 6                                                                                                                                                                                                                                                                                                  |

### G-08 — Character relationship graph · NEEDS_PRE_M14_API

| Field                | Value                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------- |
| Intended interaction | `characters.html` 人物关系; 作品集 U3 角色关系图 tab                                         |
| Missing capability   | Only free-text `baseRelationshipNotes` (character-core/src/types.ts:135); no relation entity |
| Reusable services    | CharacterService, timeline events                                                            |
| API contract         | `character:relation-list/create/update/delete` (from, to, type, label, validity range)       |
| Data ownership       | PROJECT                                                                                      |
| Order                | 7                                                                                            |

### G-09 — Map inside 作品集 · NEEDS_DESIGN_CLARIFICATION

| Field                | Value                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------- |
| Intended interaction | 作品集 U3 tab 地图, floating map windows, bottom task bar (M14 补充指令 L176–201)      |
| Missing capability   | World map is project-scoped and shown as its own U1 page; no work (作品) ↔ map binding |
| Reusable services    | world-map-core + 24 channels (23 bound)                                                |
| API contract         | Possibly `worldmap:list-by-work`; depends on G-02 作品/Project answer                  |
| Order                | after G-02 decision                                                                    |

### G-10 — FACS expression authoring / 3D face · DEPENDS_ON_UNMERGED_WORK

| Field                | Value                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Intended interaction | `facs-expression-v4.html`, `facs-3d-ui-handoff.md`, characters 表情联动                                           |
| Missing capability   | Knowledge core, preflight, authoring workspace and FACS IPC exist only on the FACS branches (A03.1)               |
| Dependencies         | Integration of `codex/cf02-facs-production-runtime` (156 commits behind) — **branch merge is outside this audit** |
| Order                | separate integration milestone; user decision                                                                     |

### G-11 — Story version history and writing metadata · BLOCKED_BY_MISSING_EVIDENCE

| Field                | Value                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intended interaction | `writing.html` 版本历史, 故事内核, 体量与受众, 世界规则                                                                                                 |
| Missing capability   | No story version table (M07 screenplay has `version-checkpoint/restore/list`); whether 故事内核/世界规则 map to existing story fields is not documented |
| Next step            | Field-by-field mapping of `writing.html` to `t_story*` tables, confirmed by the user                                                                    |

### G-12 — Character AI proposal · NEEDS_DESIGN_CLARIFICATION

Stub wired to 3 channels (`character-handlers.ts:845/863/876`). Decide: hide in M14, or implement after G-03.

### G-13 — Other 总设置 sections · NEEDS_DESIGN_CLARIFICATION

`settings.html` lists 基础, 外观, Prompt / Token, 作品集, 存储路径, 缓存, 快捷键, 账号, 订阅, 更新, 日志, 关于 / 帮助.
No backend exists for 账号/订阅/更新 (would imply cloud services; `apps/server` is an unused shell). Scope must be
cut or confirmed before M14.

### Ready for UI binding (no new API)

| Area                                                                                                                 | Channels (registered, currently unbound)          | Note                     |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------ |
| Story (写作台 outline: acts, sequences, scenes, beats, scene characters/assets)                                      | 31                                                | after G-01               |
| Characters (collections, CRUD, states, timeline, references, portraits/voice)                                        | 42 (45 − 3 AI)                                    | after G-01               |
| Database entries (Action, Expression, Dialogue, Scene Template, Global/Project copy/sync/fork, delete guard, import) | 208                                               | library tree needs G-07  |
| Locations                                                                                                            | 35                                                | —                        |
| Project lifecycle (backup, relocate, clone, import, close)                                                           | 19                                                | after G-01/G-02          |
| Asset list/tag/link/delete                                                                                           | 25                                                | import/replace need G-05 |
| Prompt, Portfolio, Workflow, Generation, World Map                                                                   | already bound (13 / 10 / 10 + 9 ComfyUI / 7 / 23) | UI restructure only      |

## 2. Recommended order

1. G-01 error envelope (contract) — unblocks every M03–M08 binding.
2. G-02 project create + named list (+ 作品/Project decision).
3. G-03 provider/model/credential management.
4. G-05 asset import pipeline.
5. G-06 screenplay IPC (30 `script` channels).
6. G-07 database library tree (needs a migration — separate approval).
7. G-08 character relations.
8. Decisions: G-04, G-09, G-11, G-12, G-13, 生成任务 placement, FACS integration (G-10).

## 3. Decisions requested from the user

| #   | Decision                                                         | Options                                           |
| --- | ---------------------------------------------------------------- | ------------------------------------------------- |
| U-1 | 作品 vs Project                                                  | one Project per 作品 / one Project with many 作品 |
| U-2 | ComfyUI endpoint persistence (G-04)                              | keep M12 session-only / persist host+port         |
| U-3 | 生成任务 placement                                               | U1 entry / inside ComfyUI / inside 作品集         |
| U-4 | M08 standalone U1 pages after remap                              | keep temporarily / hide after M14 remap           |
| U-5 | FACS line integration                                            | integrate before M14 / after M14 / not in V1      |
| U-6 | Character AI proposal stub                                       | hide / implement after G-03                       |
| U-7 | 总设置 scope (账号/订阅/更新)                                    | V1 / later                                        |
| U-8 | Visual approval of unverified screens                            | approve as-is / revise in Open Design first       |
| U-9 | `apps/server`, Prisma schemas, 5 orphan tables, tracked `.turbo` | keep / deprecate after dependency analysis        |
