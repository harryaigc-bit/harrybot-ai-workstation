# F06 — Electron Native Runtime Smoke

**Stage:** M08 Final Integration Validation (`feature/m08-f01-f08-final-validation`)
**Base:** `integration/m08` @ `b00b1e4`
**Scope:** Real Windows Electron desktop app — main + preload + renderer + native better-sqlite3 + IPC + project session + M08 core pages — verified against the **production build**, not only Vitest.

---

## 1. Result summary

| Flag                         | Value   |
| ---------------------------- | ------- |
| `ELECTRON_BOOT_PASS`         | **YES** |
| `BETTER_SQLITE3_NATIVE_PASS` | **YES** |
| `IPC_RUNTIME_PASS`           | **YES** |
| `PROJECT_OPEN_CLOSE_PASS`    | **YES** |
| `LOCATION_RUNTIME_PASS`      | **YES** |
| `WORLD_MAP_RUNTIME_PASS`     | **YES** |
| `PERSISTENCE_RESTART_PASS`   | **YES** |
| `NEW_RUNTIME_FATAL_ERROR`    | **0**   |

**End-to-end runtime smoke: 42/42 PASS, two launches (fresh boot + restart), phase1 pageErrors=0 consoleErrors=0, phase2 pageErrors=0 consoleErrors=0, fatalErrors=0.**
Evidence: `.tmp/m08-f/f06/f06-runtime-report.json` (run8). The smoke drives the real packaged app via `playwright-core/_electron.launch`, with an isolated `--user-data-dir=.tmp/m08-f/runtime/userdata` (no Desktop / shared checkout pollution).

Boot discovery (`.tmp/m08-f/f06/boot-discover.json`): window `<h1>` = `Hairuibo AI Workstation`; preload exposes exactly **403** API methods; `rawIpcExposed=false`; versions Electron **33.4.11** / Chrome **130.0.6723.191** / Node **20.18.3**.

---

## 2. Real defects found and fixed (RED → GREEN)

F06 exercised the actual Electron runtime and surfaced **three genuine boot/native defects**. All three are runtime/packaging core failures; per instruction §12 they must be fixed in the F phase even though they pre-existed this branch. None were "test-only".

### Defect 1 — better-sqlite3 ABI mismatch (native, environment provisioning)

- Electron 33.4.11 embeds Node with module ABI **130** (Node 20.18.3). The preinstalled `better-sqlite3@12.11.1` native binary was built for Node ABI **137** (1,919,488 bytes) → `ERR_DLOPEN_FAILED` / `NODE_MODULE_VERSION` mismatch on load.
- The repo has **no** `@electron/rebuild` / `electron-builder` / `postinstall` step, so the Electron-ABI binary was never provisioned.
- **Probe (RED):** loading the ABI137 binary in Electron failed; after fetching the official Electron v130 prebuild (via the store's `prebuild-install@7.1.3`, `--runtime electron --target 33.4.11 --arch x64 --platform win32`) the probe reported `loaded:true`, created a table and returned `{c:1}` (GREEN). The active binary is 1,918,976 bytes, ABI130.
- This is a **local node_modules provisioning action, not a committed change** (node_modules is gitignored). The original ABI137 binary is backed up at `.tmp/m08-f/f06/native-backup/better_sqlite3.node.abi137`. Both `packages/database/node_modules/better-sqlite3` and the new `apps/desktop/node_modules/better-sqlite3` are junctions to one physical `.pnpm` copy (single native instance).
- **Debt handed to M08-CLEAN:** the repository lacks an automated Electron-native rebuild/provisioning toolchain (rebuild script or electron-builder). Final packaging milestone is later than M08; recorded, not built now.

### Defect 2 — better-sqlite3 bundled into the main CJS chunk (production build failure) — source fix

- `apps/desktop/vite.config.main.ts` externalized only Electron and Node built-ins, so Rollup **bundled** better-sqlite3 into the main chunk. At runtime `@rollup/plugin-commonjs` emitted `Could not dynamically require "...apps\desktop\build\better_sqlite3.node"` (`HAIRUIBO_DB_E_0001`) — **no project database could ever open in the packaged app**.
- Constraint: workspace package `@hairuibo/database` ships `main=./src/index.ts` with **no CJS build** (Vite compiles its TS source), so workspace packages cannot be blanket-externalized; and with `.npmrc shamefully-hoist=false` better-sqlite3 is not hoisted and was not resolvable from `apps/desktop` or `dist/main` (`MODULE_NOT_FOUND`).
- **Minimal fix (GREEN):**
  - `vite.config.main.ts`: add `/^better-sqlite3($|[/\\])/` to the external array (with explanatory comment), keeping the native driver an external runtime `require`.
  - `apps/desktop/package.json`: declare `"better-sqlite3": "12.11.1"` in `dependencies`, pinned to the exact version used by `@hairuibo/database`, so the externalized module resolves from the Electron host.
  - Ran `pnpm install --ignore-scripts --config.confirmModulesPurge=false` (offline warm store; lockfile supply-chain 769 entries verified; ABI130 `.node` preserved; a desktop junction to the same `.pnpm` package created).
- Rebuilt main bundle: the chunk now contains `const Database = require("better-sqlite3")` and contains **no** `Could not dynamically require` / `better_sqlite3.node` literal. The 42/42 smoke (which opens real project/registry/global DBs) is the end-to-end confirmation.
- **Regression guard added:** `src/main/native-bundle-config.test.ts` (3 tests, node env) asserts the host app declares better-sqlite3, the main config externalizes it, and the renderer/preload configs never reference it.

### Defect 3 — App-level (registry/global) database never created/migrated in Electron main — source fix

Two coupled root causes:

1. `project-handlers.ts#getRegistryDb()` used `let client = factory.getClient(APP_REGISTRY); if (!client) { createClient(...) }`. But the real `DatabaseClientFactory.getClient()` **throws `HAIRUIBO_DB_E_0003` (`CLIENT_NOT_INITIALIZED`) when unconnected — it never returns `undefined`**, so the lazy-create branch was unreachable and the registry DB was never created (observed: `project:create` failed with `DB_E_0003`).
2. `DatabaseClient.connect()` only opens the file and sets pragmas; **schema is applied separately** by `new MigrationRunner().run(db, getMigrationsForScope(scope))`. PROJECT databases are migrated by project-core's create/open/duplicate/restore/import services, but the GLOBAL and APP_REGISTRY databases were **never migrated in Electron main** → after fixing (a), `no such table: t_registered_project` appeared.

- **Minimal fix (GREEN), single ownership path (consistent with F02/F07):** app-scoped DB access is consolidated into `src/main/ipc/project-session-access.ts`:
  - new `getRegistryDatabase()` alongside the existing `getGlobalDatabase()`, both delegating to a private `getAppScopedDatabase(scope)`;
  - the gate is **`hasClient()`** (the authoritative check — not `getClient()`);
  - after `createClient`, it immediately runs `new MigrationRunner().run(db, getMigrationsForScope(scope))` and throws `HairuiboError(DB_ERROR_CODES.MIGRATION_FAILED)` when `result.errors.length > 0` (no silent migration failure; migrations are idempotent and record in `_migrations`).
  - `project-handlers.ts` deletes its private factory/initialize and its `getRegistryDb()` now delegates to the shared accessor (`ReturnType<typeof getRegistryDatabase>`).
- **Tests added:** `src/main/ipc/app-database-access.test.ts` (2 tests) — registry DB is created on first use via `hasClient` (never hits `DB_E_0003`) and reused; registry + global share one factory (mocks mirror the real factory semantics where `getClient` throws when unconnected). `project-session-ownership.test.ts` mock updated for `hasClient`/`MigrationRunner`/`getMigrationsForScope`.
- No historical migration was modified and **no new migration was added** — F06 merely mounts the existing built-in migrations onto the app-level databases at startup.

---

## 3. Smoke coverage (42 checks)

**Phase 1 — fresh boot (34):**

- Project: create / open / currentId / close.
- **Single shared session (F02 runtime confirmation):** asset, character, story, location, world-map handlers all resolve the **same** active project/session/database.
- Location: create.
- **SpatialAnchor on a real migrated native project DB:** create / read / update / delete — confirms the F03 canonical+`anchor_type` dual-write works on the native path (not just sql.js).
- World Map: create; place ×2; search; hand-drawn route = 50 m; append waypoint → 70 m; transport WALK = 1.4 m/s; transport table; derived ETA = 70/1.4 = **50 s**; undo → 50; redo → 70; export (`{fileNameHint,contentHash,json}`); stage + commit import with RENAME decision (second map).
- Global: global template create; explicit one-time Global→Project place copy; rename global afterward and assert the project place is unchanged (**no auto-sync**); places persist within session.

**Phase 2 — full app restart (8):** reopen same project; location persists; both maps (incl. imported) persist; places (incl. "From Global") persist; route = 70 m and appended waypoint persist; WALK speed 1.4 persists; anchor deletion persists; close.

> Contract notes captured while driving the real API (and corrected in the harness, not the product): valid project types are MOVIE/SHORT_DRAMA/SERIES/COMMERCIAL/MV/CUSTOM; `WAYPOINT_ADD` without `atSequence` appends to the route end and reports `{kind:'WAYPOINT_EDIT', entityKind:'ROUTE'}`; route ETA is read at `route.eta.{distanceMeters,durationSeconds}`; export package text is the `json` key.

---

## 4. Verification commands & evidence

| Check                   | Command                                                                                        | Result                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Desktop typecheck       | `pnpm --filter ./apps/desktop run typecheck` (`tsc --noEmit`)                                  | exit 0                                                 |
| Desktop unit tests      | `pnpm --filter ./apps/desktop exec vitest run`                                                 | **305/305 pass, 14 files**, exit 0                     |
| Native ABI probe        | Electron load + create/select                                                                  | ABI130 `loaded:true`, `{c:1}`                          |
| Main bundle externalize | rebuild + grep chunk                                                                           | `require("better-sqlite3")`, no dynamic-require marker |
| Full runtime smoke      | `.tmp/m08-f/f06/f06-runtime-smoke.cjs` (playwright `_electron`, prod build, isolated userData) | **42/42**, 0 page/console/fatal                        |
| Changed-file prettier   | `prettier --write` on all F06 files                                                            | all unchanged/formatted                                |
| Changed-file eslint     | eslint on F06 TS files                                                                         | **0 new errors/warnings**                              |

Lint note: `project-handlers.ts` still shows 11 `@typescript-eslint/naming-convention` errors on pre-existing `private _xxxService` fields (11 such fields at base `b00b1e4` = 11 now) plus 1 pre-existing `await-thenable` on `deleteLocalProject` (present at base). These are part of the historical desktop lint debt already inventoried in F05 (desktop 14 errors) and are **not** introduced by F06; they go to M08-CLEAN. All F06-new/touched non-historical files lint clean (exit 0).

---

## 5. Scope and limitations (honest disclosure)

- Verified through the **real Electron shell, real native better-sqlite3, real main/preload IPC and real renderer load** (window title rendered, 403 API surface, no raw ipcRenderer, zero renderer page/console errors, no white screen / hook crash). This is genuine native+session+renderer loading evidence, not a Vitest mock.
- The harness drives functionality through the preload IPC API (the same API the UI calls) rather than performing manual mouse clicks on every visual control; pixel-level visual interaction of map canvases was not hand-clicked. There were no renderer fatal/hook errors and the World Map view loaded, satisfying the F06.6 bar (no hook error / white screen / fatal crash / new fatal console). This is recorded as the only residual, non-blocking verification-mode note; it is **not** a blocked UI gate — the runtime launched and the full IPC chain passed.
- The Electron ABI130 binary is provisioned locally (gitignored). Committed source now correctly externalizes and declares the native driver; an automated native-rebuild toolchain is listed for M08-CLEAN.

**F06 checkpoint: PASS.** Proceed to F07.
