# F07 — Architecture Self Review

**Stage:** M08 Final Integration Validation (`feature/m08-f01-f08-final-validation`)
**Base:** `integration/m08` @ `b00b1e4`
**Goal:** Find structural problems that would fail later (data correctness, security, runtime, public API), not cosmetic cleanup. This review adds **no features**.

Severity scale: **BLOCKER / HIGH / MEDIUM / LOW / CLEAN_DEBT**. BLOCKER/HIGH affecting data, security, runtime or public API must be closed in the F phase; dead code, duplicate helpers, naming, lint and dependency tidy go to M08-CLEAN.

---

## F07.1 Domain ownership — PASS

Three physical databases with distinct ownership, never merged:

| Scope          | File              | Owns                                                                     |
| -------------- | ----------------- | ------------------------------------------------------------------------ |
| `APP_REGISTRY` | `app-registry.db` | registered-project records (userData/registry)                           |
| `GLOBAL`       | `database.db`     | global scene templates, global DB entries, global places (userData/data) |
| `PROJECT`      | `project.db`      | all project-owned entities (per project dir)                             |

Packages map 1:1 to domains (`asset-core`, `character-core`, `story-engine`, `screenplay-engine`, `database-entry-core`, `location-core`, `world-map-core`, `project-core`). No entity has two incompatible sources of truth. Cross-domain reuse is implemented by explicit **copy services with provenance** (`scene-template-copy-service`, `place-location-copy-service`, `project-location-save-service`), clearly marked as adapters, not second truth stores.

## F07.2 Duplicate systems — PASS (one CLEAN_DEBT helper)

No parallel Character / Scene / Location / Asset / Project Session / World Map / DB Entry **system** was found. The copy/adapter services above are explicitly one-way bridges.

- **CLEAN_DEBT (low):** the IPC error-boundary helper `serializeError` is copy-pasted in 5 handler modules (`asset`, `character`, `database-entry`, `project`, `story`). Behaviour is consistent; consolidate into one shared boundary helper in M08-CLEAN.

## F07.3 Global ↔ Project — PASS (explicit one-time copy)

Copy is an explicit, user/IPC-triggered, **one-time** operation producing new UUIDs; there is no two-way or automatic sync. Proven at three levels:

- unit/integration copy-fidelity tests (F03),
- the runtime smoke (F06): a global template was copied to a project place, then the global was renamed and the project place stayed unchanged (`global.noAutoSync` PASS).
  Global payloads carry reusable architecture/dimensions/anchors/environment/visual traits/generic blocking but never project ownership, story-scene/character/shot/segment ids, or project-only editor state.

## F07.4 Database boundary — PASS (no cross-DB foreign key)

No `ATTACH DATABASE` and no cross-database FK exist. The schema and services explicitly document _"NO cross-database FK — validated at service layer"_ (e.g. `builtin-migrations.ts:1406`, `place-location-copy-service.ts:18`, `schema.prisma:73`). Cross-database coordination is injected at the IPC/handler boundary (services that would otherwise span DBs throw `"requires cross-database coordination — implement in IPC handler"`, e.g. `database-entry-asset-service.ts:515`). References cross boundaries only via stable ids + provenance.

## F07.5 Session ownership — PASS (single canonical path)

After F02 and F06 there is exactly one construction site for each runtime root:

```
new ProjectSessionService   -> only apps/desktop/src/main/ipc/project-session-access.ts:31
new DatabaseClientFactory   -> only apps/desktop/src/main/ipc/project-session-access.ts:47
```

All project-scoped handlers (asset / character / story / database-entry / location / world-map / project) obtain the active session from this module; none lazily news up its own session or factory (the F02 split defect is closed and regression-tested by `project-session-ownership.test.ts`). F06 further folded the registry + global app databases into the same shared factory (`getAppScopedDatabase`), so there is a single ownership path for project **and** app-level databases. Runtime-confirmed by the F06 smoke: all five domain handlers resolve the same active project/session/database.

- **MEDIUM → M08-CLEAN:** app-level (registry/global) migration bootstrap is currently **lazy** (on first accessor call, gated by `hasClient()`). It is correct and tested, but an explicit eager composition-root bootstrap at app `ready` would make startup ordering obvious. Not a correctness defect; deferred.

## F07.6 Migration discipline — PASS

- Migrations are append-only ordered arrays per scope in `packages/database/src/migrations/builtin-migrations.ts`: **APP_REGISTRY 3 / GLOBAL 15 / PROJECT 24 = 42** migration objects; `getMigrationsForScope`/`getAllBuiltinMigrations` return fresh copies.
- `git diff --name-status b00b1e4..HEAD -- migrations prisra` is **empty**: the F branch neither modified a historical migration nor added a migration file. F03's SpatialAnchor fix used canonical+legacy **dual-write in the repository**, not a schema/history change; F06 merely runs the existing built-in migrations against app-level DBs at startup.
- Migrations are idempotent and recorded in `_migrations`; fresh-install (F06 native registry/global/project DBs created from zero) and upgrade paths run the same ordered set. F03 real-schema tests exercise the migrated schema.

## F07.7 Runtime module identity — PASS

- Single React runtime: lockfile has one `react`/`react-dom` version (**18.3.1**) — no duplicate React that would cause the hook-identity failure seen in the Vitest harness (fixed at `b00b1e4`; WorldMapView 39/39 and F06 renderer load with 0 page/hook errors).
- Native module identity: after F06, better-sqlite3 is externalized from the main bundle and resolves to a **single physical** `.pnpm` copy (both `packages/database` and `apps/desktop` node_modules are junctions to it), eliminating duplicate native instances.
- No ESM/CJS split-identity problem observed; the renderer/preload configs never reference the native driver (guarded by `native-bundle-config.test.ts`).

## F07.8 Performance / resource lifecycle — PASS

- Renderer: `WorldMapPage` creates one `WorldMapStore` per mount and calls `store.dispose()` on unmount; `dispose()` clears the listener Set and releases the open map's edit session; map switches release the previous session; `useSyncExternalStore` subscriptions return their unsubscribe; the only `URL.createObjectURL` user (`fileTransfer.ts`) revokes via `revokeObjectURL`.
- Main: `WorldMapAppService` owns one `MapEditSessionRegistry`; the IPC layer caches a single app per open-project **sessionId** and calls `cached.app.dispose()` (which `registry.clear()`s undo state) before creating the next session, so undo state cannot leak across projects.
- B17 performance work is intact and the F phase changed no hot algorithmic path (the externalization change only improves load correctness). No new benchmark is warranted.
- **LOW → M08-CLEAN:** the cached `WorldMapAppService` is disposed on session replacement and shutdown, but not explicitly on a bare `closeProject` (it lingers, bounded to one instance, until the next open). Wire disposal to project close for tidiness.

## F07.9 Scope leak (M09+) — PASS

No M09+ formal system exists in source. The prohibited terms (`ComfyUI`, Provider Runtime, Generation Engine, generation/shot-segment runtime) appear **only in planning docs** (`.env.example`, [ARCHITECTURE.md](../../ARCHITECTURE.md), [DEVELOPMENT_RULES.md](../../DEVELOPMENT_RULES.md), `docs/MASTER.txt`). The `shot` nodes in `screenplay-engine` and `generation-provenance-service` in `asset-core` are pre-M08, in-scope modules (screenplay editor node type and asset metadata provenance) — not new generation runtimes. No Shot/Generation-Segment system, Provider Runtime, ComfyUI runtime, or final M14 UI redesign was introduced.

---

## Findings ledger

| ID   | Severity          | Item                                                                                                                                                                   | Disposition                                                                     |
| ---- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| A-1  | — (closed in F02) | ProjectSessionService split across 4 handler modules                                                                                                                   | **Fixed** (`1affb7c`) + ownership test                                          |
| A-2  | — (closed in F03) | SpatialAnchor create failed on real NOT NULL schema                                                                                                                    | **Fixed** (`02b065d`) dual-write + real-schema tests                            |
| A-3  | — (closed in F03) | Clone/restore contributor failure only warned (partial data)                                                                                                           | **Fixed** (`02b065d`) atomic + tests                                            |
| A-4  | — (closed in F06) | better-sqlite3 ABI / bundled native / app-DB not migrated                                                                                                              | **Fixed** (`2e3de81`) + guards                                                  |
| A-5  | MEDIUM            | App-level DB migration bootstrap is lazy, not an eager composition-root step                                                                                           | **M08-CLEAN**                                                                   |
| A-6  | LOW               | Cached WorldMapAppService not disposed on bare closeProject                                                                                                            | **M08-CLEAN**                                                                   |
| A-7  | CLEAN_DEBT        | 5 duplicate `serializeError` IPC boundary helpers                                                                                                                      | **M08-CLEAN**                                                                   |
| A-8  | CLEAN_DEBT        | Electron native rebuild toolchain absent (no @electron/rebuild / electron-builder / postinstall)                                                                       | **M08-CLEAN / packaging milestone**                                             |
| A-9  | CLEAN_DEBT        | `anchor_type` NOT NULL legacy column kept alongside canonical `type` (dual-write)                                                                                      | **M08-CLEAN** (drop legacy column in a future migration; history untouched now) |
| A-10 | CLEAN_DEBT        | 220 unused reserved error codes + 7 test-only codes                                                                                                                    | **M08-CLEAN** (F01)                                                             |
| A-11 | CLEAN_DEBT        | Clone/restore/import orchestration lacks an explicit pre-flight `validate` pass (atomicity already enforced)                                                           | **M08-CLEAN**                                                                   |
| A-12 | CLEAN_DEBT        | Workspace lint 1080 errors / 1066 warnings; incl. project-handlers 11 naming + 1 await-thenable; story-handlers JSON.parse `any`; `require`/`no-undef` false positives | **M08-CLEAN** (F05)                                                             |
| A-13 | CLEAN_DEBT        | Unused/duplicate dependency deep scan                                                                                                                                  | **M08-CLEAN** (F05)                                                             |

**BLOCKER: 0 · HIGH (open): 0.** All data-correctness, security, runtime and public-API issues found during F01–F06 were closed in-phase. The remaining items are cleanup/onboarding/compatibility debt for M08-CLEAN.

**F07 checkpoint: PASS.** Proceed to F08.
