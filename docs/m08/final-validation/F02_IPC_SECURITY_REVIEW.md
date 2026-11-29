# F02 — IPC / Security Review

- Stage: M08 Final Integration Validation, F02
- Branch: `feature/m08-f01-f08-final-validation`
- Base: `integration/m08` @ `b00b1e4` (POST-B18 React test harness fix)
- Prior checkpoint: F01 @ `15a28c0`
- Scope: Electron boundary `renderer → preload → IPC → main → domain services`

## Executive result

| Flag                     | Result                          |
| ------------------------ | ------------------------------- |
| UNBOUNDED_IPC            | 0                               |
| RAW_IPCRENDERER_EXPOSURE | 0                               |
| CROSS_PROJECT_ACCESS     | 0                               |
| PATH_TRAVERSAL           | 0                               |
| SESSION_SPLIT_DEFECT     | 0 (real defect found and fixed) |

One **real functional defect** was found and closed (RED → GREEN): four handler modules
talked to **private** `ProjectSessionService` instances and could never see the project
opened through the Project UI. Both brittle fixed-count security tests (the `128` /
`403` debt) were upgraded into self-maintaining **parity + allowlist contracts** on both
sides of the bridge. No test was deleted or weakened.

## F02.1 IPC inventory

The single source of truth for channel names is `packages/ipc-contracts/src/channels.ts`
(`IPC_CHANNELS` aggregate + per-domain groups + `isAllowedChannel`). The desktop main
process registers handlers for exactly eight groups; preload exposes exactly one method
per registered channel.

| Channel group           | Channels | Main handler module                                  | Preload methods |
| ----------------------- | -------: | ---------------------------------------------------- | --------------: |
| APP_CHANNELS            |        1 | `handlers.ts` (inline get-version)                   |               1 |
| PROJECT_CHANNELS        |       22 | `project-handlers.ts`                                |              22 |
| ASSET_CHANNELS          |       27 | `asset-handlers.ts`                                  |              27 |
| CHARACTER_CHANNELS      |       45 | `character-handlers.ts`                              |              45 |
| STORY_CHANNELS          |       33 | `story-handlers.ts`                                  |              33 |
| LOCATION_CHANNELS       |       37 | `database-entry-handlers.ts`                         |              37 |
| DATABASE_ENTRY_CHANNELS |      214 | `database-entry-handlers.ts`                         |             214 |
| WORLD_MAP_CHANNELS      |       24 | `world-map-handlers.ts` (internal `handle()` helper) |              24 |
| **Wired total**         |  **403** |                                                      |         **403** |
| SCREENPLAY_CHANNELS     |       36 | **not wired** (no desktop main screenplay handler)   |               0 |

Mapping chain for every wired channel:

```
renderer action
  → window.hairuiboAPI.<method>            (preload/index.ts, one method per channel)
  → invokeChannel(IPC_CHANNELS.<X>, ...)   (whitelist gate: isAllowedChannel)
  → ipcRenderer.invoke(<channel>)
  → ipcMain.handle(<channel>, ...)         (one of the 403 registrations)
  → module handler → domain service
```

Findings:

- **No missing registration, no duplicate registration, no orphan channel, no
  unreachable handler, no naming drift.** Proven automatically (see F02.5): the
  registered channel set and the preload-invocable channel set are both asserted to
  equal the same contract-derived set of the eight wired groups, with no duplicates.
- **SCREENPLAY_CHANNELS (36)** are declared and whitelisted in `ipc-contracts` but have
  **no main handler and no preload method** in the desktop app yet (the screenplay
  engine package exists but is not IPC-wired). Both parity tests explicitly assert they
  stay unregistered / uninvocable until a real handler module lands, so the gap is
  documented and enforced rather than silently present. This is out of M08-F scope.
- World Map registers through an internal `handle()` helper, so a naive grep for
  `ipcMain.handle(` undercounts it (1 literal vs 24 real registrations); the parity test
  reads the actual `ipcMain.handle` mock calls and is not fooled by the helper.

## F02.2 Security boundary

### Window / renderer hardening (`main/browser-window.ts`)

- `contextIsolation: true`
- `sandbox: true`
- `nodeIntegration: false`
- `webviewTag: false`; `devTools` only in dev
- `will-navigate` blocks navigation outside the dev origin / `file://`
- `setWindowOpenHandler` denies new windows and routes URLs to `shell.openExternal`
- Preload is the only bridge: `preload/../index.cjs`

### Preload (`preload/index.ts`)

- Exactly one namespace exposed: `contextBridge.exposeInMainWorld('hairuiboAPI', ...)`.
- The object holds **403 function members and nothing else** — no data, no raw objects.
- Every method routes through `invokeChannel()`, which rejects any channel that fails
  `isAllowedChannel` (`[Security] IPC channel not allowed`) before touching
  `ipcRenderer`.
- The **only** `ipcRenderer.*` token in the file is the single `ipcRenderer.invoke`
  inside `invokeChannel`. There is **no** `send`, `sendSync`, `on`, `once`,
  `removeListener`, `postMessage`, and no `ipcRenderer` object is exposed.
- No Node APIs (`fs`, `path`, `child_process`, `process`, `require`) are exposed.

### Renderer

- A renderer-wide scan of the World Map UI sources
  (`renderer/world-map/rendererBoundary.test.ts`, M08-B16) forbids: database drivers /
  `@hairuibo/database` / core business packages, `electron` / `ipcRenderer`, Node module
  imports / `require(`, browser storage, `fetch`/`XHR`/`WebSocket`, hard-coded
  `hairuibo:` channel strings, raw `.invoke(`, SQL text, and `eval`/`new Function`. It
  also enforces that `hairuiboAPI` is reached in exactly one module (`worldMapApi.ts`),
  contract imports are type-only, and view components are pure. A grep across all of
  `renderer/` found no `electron` / `ipcRenderer` / Node import in any non-test source.

### Main handlers

- No main IPC handler performs direct filesystem access or runs SQL. There is no
  `node:fs` / `fs/promises` usage under `src/main` (outside tests) and no
  renderer-supplied SQL path; the only `.prepare/exec` matches are unrelated type names.
  File work (map import/export, backup/restore) lives in package services, and the World
  Map import/export IPC surface exchanges **JSON text only** (`packageJson` string) via a
  stage / confirm-overwrite / commit / cancel flow — no renderer-supplied file path,
  hence no path-traversal surface on that channel.
- Channels are static constants (no dynamic / wildcard `ipcMain.handle`), and every
  registered channel is on the global whitelist.
- Error crossing the boundary is serialized to `{ code, message, context? }` with no
  stack, SQL, absolute path, or internal metadata (see F01 and the World Map
  `WorldMapIpcError` JSON-in-message encoding).

### Project isolation

- Project-scoped modules only ever receive the **active project's** database connection
  from the shared session; a renderer cannot name an arbitrary database path or pass a
  different project's connection.
- The World Map guard goes further and rejects a request whose `projectId` is not the
  active project with `WORLD_MAP_CROSS_PROJECT_REFERENCE` before any service runs.

**Result:** no unbounded IPC, no raw `ipcRenderer`, no arbitrary fs / raw SQL, no
path-traversal channel, no cross-project access.

## F02.3 Input validation

- World Map (the richest M08 surface) validates every request in
  `world-map-ipc-guard.ts` before touching a service:
  - request must be a plain object;
  - `projectId` must be a non-empty string **and equal the active project**;
  - per-channel required ids (`worldMapId`, `routeId`, `placeId`, `templateId`,
    `stagingId`), required objects (`edit`, `decision`, `target`), and enums
    (`transportMode` ∈ `TRANSPORT_MODES`, edit `kind` ∈ `MAP_EDIT_REQUEST_KINDS`, import
    `action` ∈ `MAP_IMPORT_ACTIONS`, copy target `NEW_PLACE`/`EXISTING_PLACE`);
  - `speedMetersPerSecond` must be a number; `packageJson` must be a string.
  - Deep value validation (range / NaN / negativity / extent / passability) is
    intentionally delegated to the domain services; the guard documents this layering.
- The other modules validate ids / payloads in their domain services and are isolated by
  construction (the only available DB is the active project's DB).
- Noted for F03/F07: numeric range checks (NaN / Infinity / negative speed and
  coordinate/dimension values) are the services' responsibility; lifecycle/domain tests
  in F03 exercise the real schema and services.

## F02.4 ProjectSessionService mandatory issue — real defect, fixed

### Defect

`asset-handlers.ts`, `character-handlers.ts`, `story-handlers.ts`, and
`database-entry-handlers.ts` each defined a private context that lazily did
`new ProjectSessionService()` and (for database-entry) also owned a **private** global
`DatabaseClientFactory`. Only `project-handlers.ts` and `world-map-handlers.ts` used the
shared `getSharedProjectSession()`.

Consequence in the real Electron app: `openProject` populated the **shared** session,
but Asset / Character / Story / Database Entry handlers read from their own never-opened
private sessions, so their `getProjectDb()` always threw `PROJECT_NOT_OPEN` after the
user opened a project. The old header comment in `project-session-access.ts` explicitly
admitted this split was "pre-existing … intentionally not changed".

### RED → GREEN

- New `main/ipc/project-session-ownership.test.ts` registers the full handler set with a
  stateful `ProjectSessionService` mock (each constructed instance starts closed;
  `getDb()` throws the real `HairuiboError(PROJECT_NOT_OPEN)` until that instance is
  opened). It opens a project through the canonical `project:open` handler, then invokes
  one lightweight project-scoped handler per module (asset `get`, character
  `collection-list`, story `story-list`, db-entry `bind-to-project`).
  - **RED before the fix:** the post-open calls rejected with
    `Project session is not open`, and five `ProjectSessionService` instances were
    constructed.
  - **GREEN after the fix:** every module resolves on the opened session; the asset
    handler reads the exact database the project was opened with; exactly **one**
    `ProjectSessionService` instance exists.
- Minimal fix (composition-root style, reusing the accessor the Project/World Map
  handlers already treated as canonical):
  - the four contexts' `sessionService` / `getProjectDb()` now resolve through
    `getSharedProjectSession()`;
  - database-entry's global DB now resolves through `getGlobalDatabase()`; its private
    factory, `initialize()`, and unused `app` / `DatabaseClientFactory` /
    `DATABASE_SCOPES` imports were removed;
  - updated the `project-session-access.ts` ownership documentation.
- No new ad-hoc global was introduced: all six handler modules now share the single
  pre-existing canonical accessor. Runtime re-confirmation of this fix is part of F06.

## F02.5 Fixed-count test debt (the two `128` tests)

Both tests that hard-coded an expected count (128 while the real surface is 403) were
replaced with **stronger contracts that derive the expected surface from the contract**.
No number was hard-coded to 403; the tests grow with the contract and fail on any drift.

1. Main side — `main/ipc/handlers.test.ts`:
   - registers handlers once (file-level `beforeAll`, snapshot) and asserts the
     registered channel set **exactly equals** the union of the eight wired contract
     groups;
   - no channel is registered twice (`calls.length === Set.size`);
   - every registration passes `isAllowedChannel`;
   - renderer-internal / arbitrary channels (`ipcRenderer.invoke`, `ipcRenderer.send`,
     `ipcRenderer.on`, `node:fs:readFile`, `child_process:exec`) are never registered;
   - SCREENPLAY channels are asserted unregistered;
   - the security-critical `project:open/close/switch` handlers are present.
   - The first dynamic import is heavy (the database-entry handler is several thousand
     lines) and exceeded the default 5 s under full-suite CPU contention, so the one-time
     registration runs in a bounded file-level `beforeAll` (20 s) that snapshots the
     channels; assertions run against the snapshot. This is a scoped, bounded timeout for
     a documented one-time cost — not `forceExit`, not a blanket 300 s patch, not a skip.
2. Preload side — `preload/index.test.ts`:
   - every exposed value is a function; forbidden keys (`send`, `invoke`, `on`, `once`,
     `removeListener`, `ipcRenderer`, `require`, `process`, `fs`) are absent;
   - invokes all 403 methods and captures the channel each routes to, then asserts a 1:1
     method ↔ channel mapping (no duplicate channel) whose set **exactly equals the same
     eight contract groups** as the main side — true preload ↔ handler parity;
   - every invoked channel is whitelisted; SCREENPLAY is not invocable;
   - the legacy M01–M06 required-method list is retained as a required-surface check.

The two old tests had genuine security intent ("don't accidentally expose / forget an
API"); the replacements preserve and strengthen that intent without a brittle count.

## F02.6 Verification

| Check               | Command (worktree-local)                       | Result                                                   |
| ------------------- | ---------------------------------------------- | -------------------------------------------------------- |
| Desktop full suite  | `pnpm exec vitest run` (apps/desktop)          | **300/300 pass**, 12 files (baseline after F01: 294/296) |
| New ownership test  | `project-session-ownership.test.ts`            | 2/2 pass                                                 |
| Handler parity      | `handlers.test.ts`                             | 11/11 pass                                               |
| Preload parity      | `preload/index.test.ts`                        | 15/15 pass                                               |
| project-core suite  | `pnpm exec vitest run` (packages/project-core) | 200/200 pass                                             |
| Desktop typecheck   | `pnpm exec tsc --noEmit` (apps/desktop)        | exit 0                                                   |
| Changed-file lint   | `eslint` on the 8 F02 files                    | **0 new problems**                                       |
| Changed-file format | `prettier --check` on the 8 F02 files          | clean                                                    |

Lint baseline comparison (via `git stash` against the F01 commit) on the F02 files shows
only **pre-existing** issues remain, all outside the lines F02 changed:

- `story-handlers.ts:608` — `JSON.parse(request.context)` yields `any` passed to a
  `Record<string, unknown> | undefined` parameter (pre-existing; wrapped in try/catch and
  serialized; low risk, recorded for M08-CLEAN).
- `Missing return type` warnings on `getProjectDb()` in asset/character/story contexts
  (pre-existing).

The new test file and both rewritten test files are lint-clean (test files use the same
targeted `eslint-disable` convention as the sibling handler tests).

## Changed files

Production:

- `apps/desktop/src/main/ipc/asset-handlers.ts` — shared session
- `apps/desktop/src/main/ipc/character-handlers.ts` — shared session
- `apps/desktop/src/main/ipc/story-handlers.ts` — shared session
- `apps/desktop/src/main/ipc/database-entry-handlers.ts` — shared session + shared global DB; removed private factory
- `apps/desktop/src/main/ipc/project-session-access.ts` — ownership documentation

Tests:

- `apps/desktop/src/main/ipc/project-session-ownership.test.ts` — **new**, RED→GREEN single-ownership proof
- `apps/desktop/src/main/ipc/handlers.test.ts` — fixed-count → main-side parity/allowlist contract
- `apps/desktop/src/preload/index.test.ts` — fixed-count → preload-side parity/security contract

## Remaining debt (handed to M08-CLEAN, not blocking F02)

- `story-handlers.ts:608` unsafe `JSON.parse(...)` typing (pre-existing) — tighten with a
  safe parse / `Record<string, unknown>` validation.
- `getProjectDb()` missing explicit return types in three contexts (pre-existing).
- Five handler modules each implement their own near-identical `serializeError`;
  consolidate into one shared IPC error boundary (World Map's guard is the most mature
  model). Architecture-level cleanup for F07/CLEAN.
- SCREENPLAY_CHANNELS remain unwired in the desktop app; wire when the screenplay main
  handler module is scheduled (out of M08 scope).
