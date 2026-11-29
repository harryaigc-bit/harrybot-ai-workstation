# F01 — Error / Logging Review

- **Branch:** `feature/m08-f01-f08-final-validation` (from `integration/m08` @ `b00b1e4`)
- **Phase:** M08 Final Validation F01
- **Method:** static audit script (`.tmp/m08-f/f01/f01-audit.mjs`, evidence `f01-audit.json` / `f01-audit-summary.txt`) + targeted source review + RED→GREEN tests + package regression.
- **Scope:** `packages/error-codes`, `packages/logger`, all domain packages, Electron `main`/`preload`/`renderer`, map/archive import-export.

## F01.1 — Error Code Inventory

`@hairuibo/error-codes` is the single source of truth (`ALL_ERROR_CODES`).

| Metric                                           | Result                                         |
| ------------------------------------------------ | ---------------------------------------------- |
| Registered entries                               | **682**                                        |
| Unique code values                               | **682**                                        |
| Duplicate code values                            | **0**                                          |
| Duplicate constant keys                          | **0**                                          |
| Format violations (`HAIRUIBO_<MOD>_[EWI]_####`)  | **0** (existing registry test)                 |
| Used in production source                        | **455**                                        |
| Reserved / referenced nowhere (prod **or** test) | **220** — catalog reservations, see CLEAN debt |
| Referenced in tests only (no production throw)   | **7** — see observation below                  |
| Unregistered code literal in production          | **0**                                          |

Previously removed codes `ROUTE_WORLD_MAP_MISMATCH` and `ROUTE_TYPE_INVALID` remain **absent**; sequence slots `WORLDMAP_E_1103/E_1104` are explicitly documented as never reused. They were **not** reintroduced.

**Reserved-but-unreferenced (220)** are an intentionally allocated catalog (e.g. install/restore, AI provider, future world-map sub-domains). This is not a functional defect and pruning 220 entries is out of scope for validation; the full list is in `f01-audit.json` and is handed to M08-CLEAN. Distribution: WORLDMAP 44, DBENTRY 37, SCRIPT 33, LOCATION 24, DB 20, ASSET/CHARACTER/STORY 14 each, AI 12, PROJECT 3, SYS 3, APP 2.

**Test-only codes (7)** — asserted by tests but not emitted by production today (contract-ahead-of-implementation / drift to review in CLEAN):
`TRANSACTION_FAILED`, `SCENE_ENVIRONMENT_SCENE_PROJECT_MISMATCH`, `DB_ENTRY_TAG_INVALID`, `DIALOGUE_ANALYSIS_GATEWAY_UNAVAILABLE`, `DIALOGUE_ANALYSIS_VALIDATION_FAILED`, `DIALOGUE_ANALYSIS_PARTICIPANT_CONFLICT`, `DIALOGUE_ANALYSIS_TURN_CONFLICT`.

**Unregistered literal (1, benign):** `HAIRUIBO_DATABASE_E_0001` appears only in `worldMapStore.test.ts` as a deliberately fabricated backend code to exercise the autosave failure path. It is test input, not a registry gap.

## F01.2 — Exception Boundary

Target chain is in place: domain `HairuiboError` → main-process handler `try/catch` → serialized IPC error → renderer-readable error.

- World Map (M08-B16) implements the strongest boundary: `world-map-ipc-guard.ts` validates request shape **and** the active-project boundary before any service is touched, emits typed `WORLD_MAP_IPC_REQUEST_INVALID` / `WORLD_MAP_NO_ACTIVE_PROJECT` / `WORLD_MAP_CROSS_PROJECT_REFERENCE`, and `WorldMapIpcError` carries JSON-encoded `{code,message,context}` with **no stack** (Electron only delivers the string form of a rejection).
- `serializeError` in the older handler modules returns only `{code,message,context}` — never a stack. Mid-session SQLite errors that escape are constraint-class messages (no SQL text / no file path / no bound parameters); DB-open errors are already wrapped by `ProjectSessionService` into typed codes. No raw SQL / internal path leak to the renderer was found on the reachable paths.

### Fixes applied (RED→GREEN)

Reachable **operational** failures were being thrown as generic `Error` (surfacing as opaque `UNKNOWN_ERROR`). Converted to typed `HairuiboError`, preserving the exact message text:

1. `packages/project-core/src/current-project-context.ts`
   - `ProjectSessionState.getDb()` without an open session → `PROJECT_NOT_OPEN` (was generic `Error`).
   - `updateContext()` without a session → `PROJECT_NOT_OPEN`.
   - `establish()` while already open → `PROJECT_ALREADY_OPEN`.
2. `apps/desktop/src/main/ipc/database-entry-handlers.ts`
   - LOCATION_ASSET_UNBIND guard with no active project → `PROJECT_NOT_OPEN`.
   - Global scene-template UPDATE/DELETE with no backing entry → `GLOBAL_SCENE_TEMPLATE_ENTRY_REQUIRED` (2 sites).

Tests strengthened first (RED, 3 failing), then implementation made them GREEN:
`packages/project-core/src/current-project-context.test.ts` now asserts the thrown value is a `HairuiboError` with the expected code and that the not-open message contains no path/`.db`/SQL.

### Internal-invariant throws retained (not ordinary failures)

The remaining generic `throw new Error(...)` instances in production (non-smoke) are **impossible-state / defensive invariants**, not user-domain failures, and do not leak SQL or paths (messages carry at most an id):

- repository post-write consistency asserts (`*repository.ts`: "Not found after create", "Created/Updated … not found", "row missing after upsert");
- exhaustive-switch / duplicate-registration asserts (`map-package-spec.ts`, `map-3d-adapter-registry.ts`);
- renderer bootstrap (`main.tsx` root element), unreachable db-factory guard;
- pure core parsers/normalizers (`screenplay-document-codec.ts`, `terrain-normalizer.ts`, `search-replace-service.ts`, `MockAICapabilityGateway`). These are **wrapped at the service boundary** into typed codes — verified e.g. `terrain-normalization-service.ts` catches core `normalizeTerrain()` failures and rethrows `TERRAIN_NORMALIZATION_FAILED`.

These are catalogued for optional typing in M08-CLEAN (LOW). No `catch {}` silent failures exist in production (the single empty catch is in the standalone Electron smoke script, benign optional version probe / cleanup).

## F01.3 — Logging

- Formal logging API is `ILogger` (`packages/logger`); `ConsoleLogger` is the sanctioned console user and carries an eslint-disable. `sanitizeContext` redacts password/token/secret/cookie/credential keys.
- **Debug residue removed:** `story-handlers.ts` logged `console.log('[M06] Story IPC handlers registered')` at registration — deleted (it was the only stray registration log; no other handler logs one).
- Remaining `console.*` in production is legitimate and retained (deleting it would reduce diagnosability):
  - `browser-window.ts` / `ipc/handlers.ts`: **security** events (blocked navigation, rejected/unallowed IPC channel, renderer load failure) — these run before/outside the logger;
  - `apps/server/src/main.ts`: standalone Node server whose CLI sink is console.
- The `electron-smoke-*.js` files are standalone runtime smoke CLIs (not shipped app modules); their console output is the test report by design.
- No `debugger` statements, no TODO/temporary loggers in production.
- Logs were reviewed for absolute user paths / full project payloads / SQL parameters / sensitive asset metadata: the security/main console lines log only channel names/URLs/errors; no project contents or SQL parameters are logged.

## F01.4 — Import/Export & File Errors

Distinct, typed failure classes are implemented (not just registered):

- **Archive / backup** (`archive-service.ts`): `ARCHIVE_MANIFEST_MISSING/INVALID`, `ARCHIVE_FILE_MISSING`, `ARCHIVE_HASH_MISMATCH`, `ARCHIVE_ZIP_SLIP`, `ARCHIVE_ABSOLUTE_PATH_FORBIDDEN`, `ARCHIVE_DECOMPRESSION_BOMB`, `ARCHIVE_EXECUTABLE_FORBIDDEN`, `ARCHIVE_FORMAT_VERSION_UNSUPPORTED`, plus signature/symlink/path-traversal codes in the catalog.
- **World-map package** (`world-map-import-service.ts`): `MAP_IMPORT_INVALID`, `MAP_IMPORT_SCHEMA_UNSUPPORTED`, `MAP_IMPORT_INTEGRITY_FAILED`, `MAP_IMPORT_TOO_LARGE`, `MAP_IMPORT_CONFLICT_UNRESOLVED`, `MAP_IMPORT_OVERWRITE_NOT_CONFIRMED`, `MAP_IMPORT_DECISION_INVALID`, `MAP_IMPORT_STAGING_NOT_FOUND`, `WORLD_MAP_CROSS_PROJECT_REFERENCE`, `MAP_EXPORT_FAILED`.
- **3D / heightmap** (B06): `WORLD_MAP_3D_SOURCE_UNSUPPORTED/INVALID`, `WORLD_MAP_3D_VALIDATION_FAILED`, `WORLD_MAP_3D_HEIGHTMAP_INVALID`, `WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED`, integrity/binding codes; core throws are mapped to typed service errors.
- **Project lifecycle**: `PROJECT_IMPORT/EXPORT/BACKUP/RESTORE_FAILED`, `PROJECT_UUID_CONFLICT`, `BACKUP_CORRUPTED/NOT_FOUND`, package `PACKAGE_*` integrity/signature/conflict codes.

invalid-file / unsupported-format / too-large / hash-mismatch / permission / missing-file / corruption / conflict / rollback are all distinguishable. Transaction rollback behaviour is validated in F03.

## F01.5 — Tests Run

| Suite                      | Command                                                       | Result                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| error-codes registry       | vitest                                                        | format/subset/serialization tests pass (full package in F04)                                                                                                                 |
| project-core session state | `vitest run current-project-context project-session-service`  | **41/41 PASS** (incl. 3 new F01 assertions)                                                                                                                                  |
| project-core (full)        | `vitest run`                                                  | **200/200 PASS**                                                                                                                                                             |
| desktop (full)             | `vitest run` (log `.tmp/m08-f/f01/desktop-tests-postf01.txt`) | **294 pass / 2 fail = 296**; the 2 failures are the pre-existing fixed-count debts (preload API surface, 128-handler registration) addressed in F02/F05 — **no new failure** |
| typecheck changed packages | `tsc --noEmit` project-core + desktop                         | **exit 0**                                                                                                                                                                   |

## F01 Completion Flags

```
NEW_ERROR_CODE_COLLISION   = 0
UNREGISTERED_PROD_CODE     = 0
UNHANDLED_DOMAIN_ERROR     = 0   (reachable operational errors now typed; core invariants wrapped at service boundary)
SILENT_FAILURE             = 0   in production
DEBUG_RESIDUE              = 0   (stray registration log removed)
RAW_SQL_OR_PATH_LEAK       = 0   on renderer boundary (no stack/SQL/params; open errors pre-wrapped)
```

**Disposition:** F01 functional/security fixes complete. Deferred to M08-CLEAN (non-blocking): prune/annotate the 220 reserved-but-unused codes, review the 7 test-only codes for drift, optionally type internal-invariant throws, and consolidate the duplicated `serializeError` copies into one shared IPC error helper (see F07).
