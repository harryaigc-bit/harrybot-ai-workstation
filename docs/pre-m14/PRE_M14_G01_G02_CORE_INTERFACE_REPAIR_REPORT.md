# PRE-M14 — G-01 + G-02 Core Interface Repair Report

| Item   | Value                                                                                                                                              |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch | `pre-m14-g01-g02-core-interface-repair` (worktree `hairuibo-pre-m14-reservation`)                                                                  |
| Base   | `c3470db` (terrain binding bridge), which contains G-05 `d31715c` and the reservation `9534de9`; ancestry verified back to `ab82902` (`m13-final`) |
| Scope  | G-01 legacy IPC error transport and G-02 secure project creation / listing. **No M14 UI, no 3D engine, no migration.**                             |

## 1. Readiness flags

Status: **READY for review.**

```
G01_LEGACY_ERROR_REPAIR=YES          (all 373 legacy handlers; code kept, Chinese message, bounded context; native + Electron)
G01_RENDERER_ERROR_DISPLAY=YES       (useIpcInvoke decodes; real React error text verified in the Electron app)
G02_SECURE_PROJECT_CREATION=YES      (Main-owned folder dialog, sender + exact shape + name + folder checks, cancel,
                                      production migrations, compensation, reopen; legacy create refuses Renderer paths)
G02_PROJECT_LISTING=YES              (real names from project data, availability MISSING / MISMATCH / UNREADABLE,
                                      stable order, no paths, cloned / imported listed, survives restart)
PROJECT_LIFECYCLE_PASS=YES           (create → open → close → open-by-id (rw / read-only) → clone / export → import → restart)
WORLD_MAP_COMPATIBILITY=YES          (38 World Map channels unchanged; their suites pass in the full regression)
TERRAIN_BINDING_COMPATIBILITY=YES    (create → import → bind → normalize → close / reopen: PINNED_CURRENT, FK clean)
IPC_PRELOAD_PARITY=YES               (3 new channels ↔ 3 new Preload methods; exact parity test passes)
ELECTRON_RUNTIME_PASS=YES            (built app, 2 launches with restart, post-run verify on disk)
FULL_REGRESSION_PASS=YES                (104/104 tasks, 0 cached, exit 0, 5574 passed / 0 failed)
HISTORICAL_SEALS_PRESERVED=YES       (M09–M13 seal / final tags identical; protected branches untouched)
GIT_CLEAN=YES
3D_RENDERER_IMPLEMENTED=NO
3D_TERRAIN_EDITOR_IMPLEMENTED=NO
REAL_3D_GEOMETRY_CONVERSION=NOT_IMPLEMENTED
```

## 2. Root causes

| Gap  | Root cause (verified in code)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-01 | The 373 handlers in `project-` (22), `story-` (33), `character-` (45), `database-entry-` (251, incl. 37 location) and `asset-handlers.ts` (22) threw the **plain object** returned by `serializeIpcError`. Electron only transports the string form of a rejection, so the Renderer got `Error invoking remote method '…': [object Object]`, and `useIpcInvoke` displayed exactly that. Non-domain errors also forwarded raw English / SQLite text. |
| G-02 | `project:create` used `request.parentDir` from the Renderer as the storage location (arbitrary path write). `project:list-recent` hard-coded `displayName: null` and `lastOpenedAt: null`. Clone / import registered the new project through a lazy `require()` inside project-core that is skipped silently outside a CommonJS bundle, so a copy could be missing from the list.                                                                   |

## 3. G-01 — repaired legacy error behaviour

### 3.1 Design (centralized, contract-compatible)

- **`packages/ipc-contracts/src/ipc-rejection.ts`** (new): `toIpcRejection(error)` returns an `IpcRejectionError` — an `Error` whose `message` is the JSON payload `{ code, message, context? }` (the pattern already used by `WorldMapIpcError` / `AssetIpcError`). `decodeIpcError` is the Renderer counterpart. `serializeIpcError` and the M09–M13 `{ ok:false, error }` envelopes are **unchanged**.
- **`apps/desktop/src/main/ipc/legacy-ipc-boundary.ts`** (new): `legacyIpcMain.handle` wraps `ipcMain.handle` for the five modules. Each module changed only its import line, and each handler one token (`serializeIpcError` → `toIpcRejection`). Handler bodies and success values are untouched.
- **Renderer**: `useIpcInvoke` decodes the payload (`error` = Chinese message, new additive `errorCode`); the 7 legacy list/detail components show `错误：<message>`.

### 3.2 Contract

| Thrown in Main                                                                         | Renderer receives (`decodeIpcError`)                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HairuiboError` with an English developer message                                      | **same code**; Chinese message derived from the code (682 of 738 registered codes get a specific message, the rest a domain message such as 剧本操作失败，请稍后重试)                                                                                                        |
| `HairuiboError` with a Chinese message                                                 | same code; message kept (filesystem paths redacted to `[路径]`)                                                                                                                                                                                                              |
| A message that says "readonly database"                                                | same code; 当前项目以只读方式打开，不能修改                                                                                                                                                                                                                                  |
| Raw `SqliteError`                                                                      | `SQLITE_READONLY` → `PROJECT_PATH_NOT_WRITABLE` (read-only message); UNIQUE → `RECORD_ALREADY_EXISTS`; FOREIGN KEY / other constraint → `INVALID_QUERY_PARAMS`; BUSY → `TRANSACTION_TIMEOUT`; CORRUPT → `PROJECT_DB_CORRUPT`; other → `TRANSACTION_FAILED`. **No SQL text.** |
| Any other `Error` / non-Error throw                                                    | `UNKNOWN_ERROR`, 操作失败，请稍后重试. The original stays only in the Main process (`cause`).                                                                                                                                                                                |
| A structured object `{ code, message, context }`                                       | its code (if well-formed), localized message, sanitized context                                                                                                                                                                                                              |
| Request argument present but not an object, or missing where the handler crashed on it | `IPC_REQUEST_INVALID`, 请求参数无效 (`context.channel`)                                                                                                                                                                                                                      |

Context sanitization: at most 12 keys; only primitives and short arrays; strings ≤ 120 chars, single line, not path-like; keys containing path / dir / root / file / stack / sql / query / table / column / constraint / secret / token / password / credential / cause / errors are dropped.

### 3.3 Evidence

| Case (requirement)            | Where verified                                                                                                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Story error                   | native: `story-get` unknown → `HAIRUIBO_STORY_E_0001` 故事不存在; Electron: same via `getStory`                                                                                                |
| Character error               | native: `character-get` unknown → `CHARACTER_NOT_FOUND` 角色不存在                                                                                                                             |
| Database error                | native: `dbentry:get` (Global DB) → `HAIRUIBO_DBENTRY_*`, Chinese; `location:get` → 场景地点不存在                                                                                             |
| Project error                 | native: `project:rename` unknown id → `HAIRUIBO_PROJECT_*` / `HAIRUIBO_DB_*`, Chinese                                                                                                          |
| Asset error                   | native + Electron: `asset:get` unknown → 素材不存在                                                                                                                                            |
| Missing active project        | native: story / character / asset / location → `PROJECT_NOT_OPEN` 当前没有打开的项目，请先打开项目; Electron: same, **and the real React page shows `错误：当前没有打开的项目，请先打开项目`** |
| Invalid request               | native: `null`, string, array, number, missing argument → `IPC_REQUEST_INVALID`; Electron: `createStory(null)`                                                                                 |
| Read-only rejection           | native + Electron: real read-only session (SQLite read-only connection) → `story-create` refused with the read-only message; story count unchanged (also verified on disk)                     |
| Internal exception            | native: service throws `Error('boom … C:\secret\project.db')` → `UNKNOWN_ERROR` 操作失败，请稍后重试, no text leaked                                                                           |
| Unknown structured error      | native: `{ code: 'LEGACY_STRUCTURED', … projectRoot }` → code kept, generic Chinese message, `projectRoot` dropped                                                                             |
| Existing M09–M13 errors       | `serializeIpcError` unchanged (unit test); all M09–M13 suites pass unchanged in the full regression                                                                                            |
| Success contracts             | `story-create` returns `{ story }`, `story-list` `{ records, total }`, legacy `project:create` returns the same five keys; all existing handler suites pass                                    |
| No `[object Object]` anywhere | every native rejection is checked on the Electron wire string; an `afterAll` sweep asserts no path, stack, SQL or `[object Object]` in any message                                             |

Unit suite `ipc-rejection.test.ts`: 17 tests (every registered code localizes to Chinese without placeholders; SQLite mapping; sanitization; decode from the Electron string, from `WorldMapIpcError`, from garbage).

Two existing tests asserted the old defect and were updated to the repaired contract: `asset-handlers.test.ts` (3 cases expected the raw English message on a plain object) and `project-restore-session.test.ts` (2 cases matched the English text).

## 4. G-02 — secure project creation

### 4.1 Contract — `hairuibo:project:create-with-dialog` (Preload `createProjectWithDialog`)

Request (exact keys, anything else is refused): `name`, `type` (one of `PROJECT_TYPES`), optional `description`, `aspectRatio`, `resolutionWidth`, `resolutionHeight`, `targetDurationSec`, `targetEpisodeCount`, `openAfterCreate` (default true). **There is no path field.**

Response: `{ status: 'CANCELLED' }` or `{ status: 'CREATED', project: ProjectEntrySummary, opened, sessionId }` — no path.

Order of checks: trusted sender (`PROJECT_IPC_SENDER_INVALID`) → exact shape and values (`PROJECT_REQUEST_INVALID`; name trimmed, 1–100 chars, no control characters) → **native folder dialog on the requesting window** → folder validation (`PROJECT_PATH_INVALID` / `PROJECT_PATH_NOT_WRITABLE`: absolute, exists, is a directory, not inside an existing project (manifest or `project.db` in it or any ancestor), real write probe) → `ProjectService.create` (staging folder, production migrations, manifest, verification, atomic rename; it cleans its own staging on failure) → App Registry registration (**if this fails, the created folder is removed**) → close the active project → open the new one through the shared `ProjectSessionService`.

The legacy `project:create` now refuses `parentDir` (不能由界面指定项目保存位置，请通过“新建项目”选择文件夹) and validates name / type the same way; without `parentDir` it still creates in the Main-owned default folder with the same response shape. The field stays in the TypeScript contract, marked `@deprecated`.

Two error codes were added to `PROJECT_ERROR_CODES` (no migration): `PROJECT_REQUEST_INVALID` (`HAIRUIBO_PROJECT_E_0016`), `PROJECT_IPC_SENDER_INVALID` (`HAIRUIBO_PROJECT_E_0017`).

### 4.2 New-project migration verification

- Native suite: the created project's `_migrations` equals **all** `getMigrationsForScope(PROJECT)` ids; `t_project` holds the trimmed name and type; the manifest carries the project id and name; exactly one folder in the chosen parent, no staging leftovers.
- Electron: the app created the project in the injected folder; the post-run verifier (Node ABI) found **33 / 33** production migrations, `t_project` = 电子运行项目 / `SERIES`, one registry row pointing at that folder, `foreign_key_check` empty.
- Note (pre-existing, unchanged): the folder name is an opaque UUID that is **not** the project id (`ProjectService.create` draws a separate UUID for the folder). Identity is always the project id from the manifest / database.

### 4.3 Evidence

| Case                              | Result                                                                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Untrusted sender, 13 bad shapes   | refused in Chinese **before any dialog opens** (dialog call counter = 0; parent folder empty)                               |
| Cancel                            | `{ status: 'CANCELLED' }`, nothing written, list still empty (native + Electron)                                            |
| Bad folders                       | missing, a file, a relative path, the project folder itself, a sub-folder of a project → refused, nothing created           |
| Create + open                     | `CREATED`, `opened: true`, `isCurrent: true`, current context = new project, writable                                       |
| Registration failure              | real ProjectService + a registry without its table → Chinese error without SQL, **created folder removed**                  |
| Open failure after creation       | `PROJECT_OPEN_FAILED` 项目已创建，但打开失败：项目数据库已损坏, `context.created = true`; project stays registered          |
| Path conflict from ProjectService | 目标位置已存在同名项目文件夹, path dropped from context (stubbed service: the UUID folder name cannot be forced to collide) |
| `openAfterCreate: false`          | created and listed, session untouched                                                                                       |
| Renderer path on legacy create    | refused; the Renderer-chosen folder stays empty (native + Electron)                                                         |

## 5. G-02 — project listing and reopen

### 5.1 Contracts

- `hairuibo:project:list` (`listProjects`): request `{ limit? }` (1–200, default 50). Each entry: `projectId`, `name`, `type`, `availability` (`AVAILABLE` / `MISSING` / `MISMATCH` / `UNREADABLE`), `availabilityMessage` (Chinese, null when available), `createdAt`, `lastOpenedAt`, `lastSeenAt`, `isCurrent`. **No path.** Order: `lastSeenAt` descending, then `projectId` ascending (stable for equal timestamps).
- `hairuibo:project:open-by-id` (`openProjectById`): `{ projectId (UUID), readOnly? }` → `{ project, sessionId, readOnly }`. Main resolves the folder from the App Registry, checks availability, closes the current project if needed (re-using the session when the same project is already open in the same mode).
- `hairuibo:project:list-recent` (legacy): `displayName` and `lastOpenedAt` now come from the project data instead of `null`; shape unchanged.
- Names are read from the project's own data — `t_project` through a read-only connection (source of truth), manifest as fallback when the database is unreadable. Nothing is copied into the App Registry; **no migration**.

### 5.2 Evidence

| Case            | Result                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Empty state     | `{ projects: [] }` for `list` (with and without request) and `list-recent`                                                                   |
| Real names      | 雾港档案, 旧通道项目, 雾港档案 副本 (clone), 导入的雾港 (export → import), 地形集成项目                                                      |
| Clone / import  | listed as `AVAILABLE` (the handlers now register them idempotently)                                                                          |
| Stable order    | descending `lastSeenAt`; with all timestamps equal, ordered by `projectId`; `limit` respected                                                |
| Moved / missing | folder renamed away → `MISSING` 项目文件夹不存在或已被移动; `open-by-id` → `PROJECT_PATH_MISSING`; renamed back → `AVAILABLE` again          |
| Replaced        | manifest id changed → `MISMATCH`; `open-by-id` → `PROJECT_ID_MISMATCH`                                                                       |
| Corrupted       | `project.db` overwritten → `UNREADABLE`, name from the manifest                                                                              |
| Reopen          | read-only and writable reopen by id; unknown id → 项目未登记，无法打开; bad id / extra key / untrusted sender refused                        |
| Restart         | native: fresh module graph lists the same ids / names / availability and reopens; Electron: second launch lists 电子运行项目 and reopens it  |
| No path leaks   | the JSON of every `create-with-dialog`, `list` and `open-by-id` response is checked for the run folder and Windows paths (native + Electron) |

## 6. 3D / terrain compatibility (integration)

Create Project → Open → Import Real Asset → Bind Terrain Source → Normalize → Close / Reopen → Verify, through the real handlers:

- Native: `create-with-dialog` → `worldmap:create` → `asset:import` (real STL outside the project, dialog result injected) → `source-bind` → `terrain-normalize` (`NORMALIZED`, source = the imported AssetVersion, hash = the external file) → `project:close` → `open-by-id` → `source-list` `PINNED_CURRENT` on that exact AssetVersion, `terrain-validate` READY / PINNED / content-verified → on disk: `t_world_map.project_id` = the project, `t_asset_version.hash_sha256` = the file, `foreign_key_check` empty.
- Electron: the same chain in the built app; after the **restart** the binding is still `PINNED_CURRENT` on the imported AssetVersion; the verifier re-checked map ownership, version hash and FK integrity on disk.

## 7. Electron runtime

Scripts `scripts/pre-m14/g0102-{prepare-runtime,runtime-smoke,verify-runtime}.mjs`; artifacts `.tmp/pre-m14-impl/artifacts/g0102-*.json`; log `.tmp/pre-m14-impl/g0102-electron.log`. Built app (real Main, Preload, sandboxed Renderer, `BrowserWindow` sender); userData isolated under `.tmp/pre-m14-impl/electron-runtime/`; only the native dialog's return value is injected.

Steps: launch 1 — empty list → legacy error without project (API wire string + React page text) → create refusals with dialog count 0 → cancel → create → story / invalid-request / asset errors → import → bind → normalize → read-only reopen and refused write → named list and `list-recent` → close; launch 2 (restart) — list → reopen → binding `PINNED_CURRENT` → story count 1 → close. **pageErrors 0, consoleErrors 0, fatal 0.** Post-run verify: PASS (§4.2, §6).

## 8. Full regression

`npx turbo run build typecheck lint test --force --concurrency=1` on the final code: **104/104 tasks successful, 0 cached, exit 0, 11m15s; 5574 passed, 0 failed** (log `.tmp/pre-m14-impl/g0102-full-regression.log`; counts `.tmp/pre-m14-impl/artifacts/g0102-regression-final.json`). Lint and typecheck: 0 errors, 0 warnings. Prettier (`prettier --check .`): clean.

An earlier run on the same code (5574 passed, exit 0) logged ten React `act(...)` environment warnings from the two new component tests; the tests were corrected (`IS_REACT_ACT_ENVIRONMENT`) and the **whole regression was rerun**; the final log has 0 such warnings. The first log is kept as `g0102-full-regression-run1-act-warnings.log`.

| Package                   | Bridge baseline | G-01/G-02 final | Failed |                                                                Delta |
| ------------------------- | --------------: | --------------: | -----: | -------------------------------------------------------------------: |
| `@hairuibo/ipc-contracts` |              43 |              60 |      0 |                                      +17 (rejection transport tests) |
| `@hairuibo/desktop`       |             625 |             646 |      0 | +21 (native G-01/G-02 14, create branches 4, Preload 1, component 2) |
| all other 24 packages     |            4868 |            4868 |      0 |                                                                    0 |
| **Total (26 packages)**   |        **5536** |        **5574** |  **0** |                                                              **+38** |

No package is below baseline. Counts are parsed per package from the final log (each package counted once).

## 9. Security findings

| #   | Finding                                                                                                                                                                                                                                    | Status                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| S-1 | Legacy `project:create` wrote to a Renderer-supplied `parentDir`.                                                                                                                                                                          | **Fixed** (refused; Main-owned dialog flow added)              |
| S-2 | Legacy rejections could carry raw SQLite text, English developer messages with absolute paths, and context with `projectRoot` / `stagingRoot` / migration errors.                                                                          | **Fixed** (localized message, sanitized context)               |
| S-3 | The 373 legacy handlers check neither the sender nor that `projectId` is the open project. A foreign `projectId` now fails readably (FK, nothing written) but is not refused up front. Read-only rests on the SQLite read-only connection. | Open — **G-01b** in the gaps list                              |
| S-4 | Other lifecycle channels (`open`, `switch`, `resolve-root`, `duplicate`, `relocate`, `rebind`, `backup`, `restore`, `export`, `import`, `delete`) still take or return filesystem paths.                                                   | Open — **G-02b** (not yet bound to an M14 screen)              |
| S-5 | `CharacterCollectionRepository.create` reports every insert failure as `CHARACTER_COLLECTION_NOT_FOUND` with the raw SQLite text. G-01 keeps that business code (identity preserved) but shows the read-only / generic Chinese message.    | Pre-existing, documented; not changed (business logic)         |
| S-6 | Clone / import registry registration depended on a lazy `require()` that fails silently outside CommonJS.                                                                                                                                  | **Fixed** at the handler (idempotent `registerProject`)        |
| S-7 | **G-12** `applyProposal` returns a false success `{ applied: true }` without writing anything.                                                                                                                                             | Open — **product integrity risk**, unchanged, must stay hidden |

## 10. Changed files

| Area           | Files                                                                                                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contracts      | `ipc-contracts/src/ipc-rejection.ts` (new), `project-entry.ts` (new), `channels.ts`, `requests.ts`, `responses.ts`, `index.ts`; `error-codes/src/error-codes.ts` (+2 codes)                                                                                                           |
| Main           | `legacy-ipc-boundary.ts` (new), `project-entry-handlers.ts` (new); `project-`, `story-`, `character-`, `database-entry-`, `asset-handlers.ts` (import line + one token per handler; project: legacy create guard, list-recent names, clone / import registration, entry registration) |
| Preload        | `preload/index.ts` (+3 methods)                                                                                                                                                                                                                                                       |
| Renderer       | `hooks/useIpcInvoke.ts`; 7 components (`错误：` prefix)                                                                                                                                                                                                                               |
| Tests          | new: `ipc-rejection.test.ts`, `pre-m14-g01-g02-core-interface.native.test.ts`, `project-entry-handlers.native.test.ts`; updated: `asset-handlers.test.ts`, `project-restore-session.test.ts`, `preload/index.test.ts`, `DatabaseEntryList.test.tsx`                                   |
| Scripts / docs | `scripts/pre-m14/g0102-*.mjs`; this report; `PRE_M14_REMAINING_API_GAPS.md`                                                                                                                                                                                                           |

Unchanged (0 files versus `c3470db`): migrations, `database` services and repositories, `asset-core`, `world-map-core`, `project-core`, `story-engine`, `character-core`, World Map handlers / guard, M09–M13 packages.

## 11. Remaining gaps

See [PRE_M14_REMAINING_API_GAPS.md](PRE_M14_REMAINING_API_GAPS.md). G-01 and G-02 moved to "closed". Still open and **not** touched here: G-03, G-06, G-07, G-08, G-11, G-12 (product integrity risk), G-13, R-6, R-13, R-10, D-1, U-3, D-F11, G-04, G-10 (blocked), plus the two follow-ups found here, G-01b and G-02b.

## 12. Commits

| Commit                   | Content                                         |
| ------------------------ | ----------------------------------------------- |
| `1267a51`                | G-01 + G-02 code, tests, Electron smoke scripts |
| (docs commit, this file) | report and remaining-gaps update                |

Baseline `c3470db`. Head: see `git log` (the docs commit is the branch tip).
