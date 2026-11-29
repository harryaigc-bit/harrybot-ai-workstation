# M08-CLEAN FINAL REPORT

Stage: **M08-CLEAN — Zero-Functional-Change Final Cleanup**
Branch: `feature/m08-clean-final`
Role: Final Cleanup / Technical Debt Engineer
Governing rule: **ZERO FUNCTIONAL CHANGE** — no change to user-visible behaviour, business
contracts, database semantics, Global/Project one-time copy semantics, the IPC public
contract, or any sealed M08 behaviour.

---

## Baseline

- `integration/m08`: **918af129824a2e812577715b0c6e1a90713ea3bd**
- `M08-F-SEALED^{}`: **918af129824a2e812577715b0c6e1a90713ea3bd** (verified identical)
- CLEAN branch: `feature/m08-clean-final`, created from the above; `918af12` is an
  ancestor of HEAD.
- All 22 SEALED tags present and unmoved: A37, A38, B01–B18, B11-B18, M08-F.

## Commits

| Stage | Commit        | Subject                                                                         |
| ----- | ------------- | ------------------------------------------------------------------------------- |
| C01   | `bc9a39e`     | Clean inventory / authoritative lint baseline                                   |
| C02   | `5cae536`     | Workspace lint cleanup to zero (zero functional change)                         |
| C03   | `2dc3481`     | Consolidate 5 duplicate IPC `serializeError` into canonical `serializeIpcError` |
| C04   | `c789dd5`     | Reproducible dual-ABI native workflow + dependency pruning                      |
| C05   | `2c8ae5b`     | Dispose WorldMapAppService on project close + pre-validation audit              |
| C06   | `5f2cd1b`     | Classify error codes as reserved vocabulary; clarify synthetic test code        |
| C07   | `9da9c02`     | Architecture-sensitive audit; remove dead duplicate editor codec trio           |
| C08   | _this commit_ | Final validation + this report                                                  |

---

## Lint

Authoritative workspace lint across all 17 lintable packages (`turbo lint`, independent
`.tmp/turbo-cache`):

|                  |   Errors | Warnings |                                     Files |
| ---------------- | -------: | -------: | ----------------------------------------: |
| **Before (C01)** | **1079** | **1063** | 144 (production 92e/185w; test 987e/878w) |
| **After (C08)**  |    **0** |    **0** |                                         0 |

Per package after C08: every package `eslint src/` exits 0 with **0 errors / 0 warnings**
(asset-core, blocking-preview, character-core, database, database-entry-core, desktop,
error-codes, ipc-contracts, location-core, logger, project-core, screenplay-engine,
server, shared-types, story-engine, ui, world-map-core). Method: package→rule→small-batch,
human-reviewed diffs; no whole-repo blind `--fix`. Config changes were limited to the flat
`eslint.config.mjs` (Node-globals override for project-core; a test-file override that
relaxes type-verbosity rules but keeps `no-floating-promises`/`await-thenable`/
`prefer-const`; `leadingUnderscore` allowance; TS-aware unused-vars). Persisted snake_case
/wire fields were **not** renamed.

## Duplicate code

- **`serializeError`: before = 5 byte-identical copies, after = 1 canonical helper.**
  The five private copies in asset/character/database-entry/project/story handlers were
  proven equivalent (same three branches; never leak stack/SQL/internal paths) and
  replaced by `serializeIpcError(unknown)` + `SerializedIpcError` in
  `@hairuibo/ipc-contracts` (8 characterization tests; uses `instanceof HairuiboError`,
  not `.code` duck-typing, to avoid ENOENT misclassification). The distinct
  `toWorldMapIpcError` was intentionally **not** merged (different sanitization contract).
  The five handler wire shapes are unchanged.
- **Dead duplicate editor codec trio (C07):** three stale M07-08 files at
  `screenplay-engine/src/editor/{prosemirror-script-adapter,screenplay-document-codec,script-transaction-mapper}.ts`
  were an unreferenced island superseded by the evolved `editor/codec/*` (the only
  barrel/package exports). Deleted; public API unchanged (563 screenplay tests + 29
  typecheck green).
- ProjectSession accessor duplication was already eliminated in F02 (single
  `project-session-access.ts`); per-repository row mappers are distinct-shape source
  repetition, not runtime duplication, and were left untouched.

## Dependencies

- **Removed (proven zero references across source, dynamic import, Electron `require`,
  build config, tests, scripts):** `@hairuibo/logger`, `sql.js`,
  `@types/better-sqlite3` from world-map-core; `@hairuibo/error-codes` from location-core.
- **Added (dev tooling only):** `prebuild-install@^7.1.3` at the root.
- **Moved:** none.
- **Native rebuild workflow (new):** `scripts/native/switch-native-abi.cjs` with
  `pnpm native:node` (ABI 127 for Vitest) and `pnpm native:electron` (ABI 130 for Electron
  33.4.11); documented in `docs/NATIVE_MODULES.md`; 5 guard tests
  (`native-rebuild-toolchain.test.ts`). Deliberately **no `postinstall`** so a normal
  install never clobbers the Node-ABI binary used by Vitest. better-sqlite3 stays
  externalized from the main Vite bundle.
- **React identity:** single `react`/`react-dom@18.3.1`; desktop Vitest dedupes React;
  renderer Vite does not alias React. No node_modules patching.
- **Deferred (not deleted):** the dormant Prisma scaffold in `@hairuibo/database`
  (`@prisma/client`+`prisma`, three `schema.prisma`, generate/validate scripts; zero
  runtime/test imports; live data layer is hand-written better-sqlite3) — removal is
  decision-bearing, recorded for a future task.
- pnpm shared-store modified status from F06 native provisioning is pre-existing
  environment state; CLEAN did not run `pnpm install --force` and did not touch the store.

## Resource lifecycle

- **WorldMapAppService dispose: fixed (C05).** Project close previously only closed the
  session and did not notify World Map, leaking the cached app service (edit registry,
  undo/redo, staging, listeners) between close and next open. A composition-root close-hook
  bus (`project-close-hooks.ts`, no global mutable singleton) now makes close dispose the
  cached service and unsubscribe; `before-quit` also disposes; reopen yields a clean
  instance. 4 RED→GREEN tests (`project-close-lifecycle.test.ts`), including a throwing
  hook that must not block close or other hooks. Persistence unaffected.
- **Pre-validation audited, no change needed:** World Map import stages size/parse/schema/
  integrity before any write and commits in one transaction; clone uses
  `<target>.staging` + atomic rename with cleanup; restore validates/migrates in staging
  before swap and keeps a pre-restore backup. No "write-half-then-fail-on-invalid-input"
  gap exists.

## Error codes

- Total registered: **682**, 0 duplicate values/keys.
- Production used (A): **455**.
- Public/reserved forward-allocated vocabulary (B) + future-stage (E): **220**
  unreferenced constants — **retained, none deleted** (public IPC wire vocabulary; shipped
  numbers must never be reused; the permanent WORLDMAP E_1103/E_1104 gaps are the
  precedent). The registry header now documents the forward-allocation/no-renumber policy
  and the 12-code AI block is labelled M09+ Provider/Generation reserved.
- Test-only legitimate (C): **7** retained.
- **Truly dead removed (D): 0.**
- The one unregistered literal (a test fixture) became the explicitly synthetic
  `HAIRUIBO_TEST_SYNTHETIC_UNKNOWN`. No error-code value/key changed.

## Architecture-sensitive debt (C07)

- **anchor_type compatibility — DEFERRED_SAFE.** A19 `anchor_type TEXT NOT NULL` + A22
  canonical `type TEXT` (backfilled) remain; repository create dual-writes, reads
  `type ?? anchor_type`, update writes canonical only. No DROP/table-rebuild/historical
  migration edit. A future append-only migration (new table → backfill → swap under
  upgrade/fresh/backup gates) is recorded, not executed.
- **App/global DB lazy bootstrap — NOT_A_BUG / KEEP.** F06 proved real boot/migration/
  open/close/restart all pass; C05 added deterministic disposal. Eager composition-root
  bootstrap would change startup ordering for no demonstrated defect; recorded as optional
  future work.
- **Cross-DB boundary — NOT_A_BUG:** no `ATTACH DATABASE`, no cross-database FK; linkage is
  stable IDs + copy provenance + adapters.
- **Global↔Project — NOT_A_BUG:** explicit one-time copy; no auto/two-way sync
  (asserted in shared-types and the B18 `global-copy-no-auto-sync` matrix case).
- **Session ownership — RESOLVED** (F02 single canonical session + C05 close hooks).
- **Module identity — NOT_A_BUG:** single React; canonical IPC helper; no duplicate
  constructor/ESM-CJS instances.
- **Scope leak — NOT_A_BUG:** no Shot/Segment/Provider/Generation/ComfyUI runtime or final
  UI; only forward-allocated error codes and the sealed M02 registry schema.
- **Migrations — NOT_A_BUG:** CLEAN added 0 migrations; historical **definitions** diff vs
  seal = 0 (only 14 migration **test** files changed, each solely removing redundant
  eslint-disable directives; verified per-hunk).

## Tests

Full run: `turbo test --force --concurrency=1`, independent `.tmp/turbo-cache`, 34 turbo
tasks, exit 0.

| Package             |   Passed | Skipped |
| ------------------- | -------: | ------: |
| error-codes         |        6 |       0 |
| server              |        5 |       0 |
| shared-types        |       39 |       0 |
| ui                  |        1 |       0 |
| logger              |        9 |       0 |
| blocking-preview    |       43 |       0 |
| world-map-core      |      349 |       0 |
| ipc-contracts       |       26 |       0 |
| database            |     1288 |      12 |
| project-core        |      204 |       0 |
| database-entry-core |     1095 |       0 |
| screenplay-engine   |      563 |       0 |
| asset-core          |      231 |       0 |
| character-core      |      133 |       0 |
| location-core       |      103 |       0 |
| story-engine        |      261 |       0 |
| desktop             |      314 |       0 |
| **Total**           | **4670** |  **12** |

- **0 failed.** Baseline at F seal was 4646 passed / 15 skipped; net **+24 tests**, all
  additive (new files: shared-types `assert-defined` +4, ipc `ipc-error` +8, desktop
  native-toolchain +5, desktop close-lifecycle +4 = +21; the remaining +3 are additive
  guard cases from the two C02 RED→GREEN behaviour corrections).
- Skipped moved 15→12 with **no test removed/deleted**: the 3 backup-service online tests
  now execute and pass because the workspace binding currently present is the Node ABI127
  build (at F seal the Electron ABI130 build was active right after F06 smoke, so they
  skipped under Node). The 12 `native-sqlite.integration` tests remain environment-gated
  in the Node/Vitest harness and are exercised via the Electron runtime/native path.
  No `.only`/unconditional skip/`.todo`; no forceExit/timeout/GC workaround.
- **database-entry-core stability:** 3 consecutive runs, each **1095/1095, exit 0, no
  timeout** (`dbentry-1/2/3.txt`).
- **desktop:** 314/314 (16 files); no fixed-count failure, no React WorldMap TypeError.

## Quality

- **Typecheck:** `turbo typecheck --force` → **29/29 tasks, exit 0**.
- **Build:** `turbo build --force` → **17/17 tasks, exit 0**.
- **Prettier:** `prettier --check .` → **all files pass**.
- **Workspace lint:** **0 errors / 0 warnings** (see Lint).
- Changed-file lint at every checkpoint: 0/0.

## Runtime (real Electron, production build)

Provisioned Electron ABI130 via `pnpm native:electron`, cleared `.tmp/m08-f/runtime/`,
ran the Playwright-core `_electron` smoke (drives the real app through
`window.hairuiboAPI`: renderer→preload→IPC→main→services→native better-sqlite3):

- **Electron smoke: 42/42 passed, 0 failed** (`f06-runtime-report.json`, regenerated this
  stage).
- phase1 pageErrors **0**, consoleErrors **0**; phase2 (restart) pageErrors **0**,
  consoleErrors **0**; top-level fatalErrors **0**.
- Covers create/open/current-id, cross-domain shared session (asset/character/story/
  location/world-map all see the active project), Location + SpatialAnchor CRUD, World Map
  places/search/route/waypoint/transport/ETA/undo/redo/export-import/global copy, and
  restart persistence (location, map+import, places, route+waypoints, transport speed,
  anchor delete, close) — all green. This re-confirms the C05 dispose path and the C04
  dual-ABI toolchain in the real runtime.
- Native binding restored to Node ABI127 afterward (`pnpm native:node`).

## Migrations

- CLEAN-added migrations: **0**.
- Historical migration **definition** diff vs `918af12`: **0** (only 14 migration test
  files changed, eslint-disable removals only).
- Sealed per-scope migration set unchanged; fresh-install and upgrade suites green within
  the full test run.

## Git

- Base: `918af129824a2e812577715b0c6e1a90713ea3bd`; branch `feature/m08-clean-final`.
- Seven checkpoint commits C01–C07 listed above plus this C08 report commit; all additive,
  no rebase/squash/reset of sealed history, no force push.
- `M08-F-SEALED^{}` still peels to `918af12…`; all 22 SEALED tags unchanged.
- Working tree: **clean** after the C08 commit (all scratch/logs/runtime data under
  gitignored `.tmp/`; nothing written to the Desktop checkout).
- Not merged back to `integration/m08`; no `M08-CLEAN-SEALED`; no `m08-final`.

## Public contract

- Public IPC behaviour changed: **NO** (C03 only added an internal canonical serializer;
  the five handlers return the same `{code,message,context?}` shape; preload surface
  unchanged — only a preload **test** file was lint-cleaned).
- Package exports: purely **additive** new internal helpers (`serializeIpcError`,
  `assertDefined`); no existing export removed except three unreachable internal
  screenplay files that no barrel exported.
- Shared-types / IPC channel maps / preload API / DB schema: **no change**.
- DB schema behaviour changed: **NO**.
- Historical migrations changed: **NO**.
- SEALED tags changed: **NO**.

## Remaining handoff (non-blocking, for a future milestone)

- `anchor_type` legacy column retirement via a safe append-only migration.
- Optional eager composition-root DB bootstrap.
- Dormant Prisma scaffold removal decision.
- pnpm shared-store modified-toolchain state (environment; re-provision on demand with the
  C04 scripts).

---

## FINAL FLAGS

```
C01_INVENTORY_PASS=YES
C02_LINT_CLEAN_PASS=YES
C03_DUPLICATE_IPC_HELPER_CLEAN_PASS=YES
C04_DEPENDENCY_NATIVE_TOOLCHAIN_PASS=YES
C05_RESOURCE_LIFECYCLE_PASS=YES
C06_DEAD_CODE_TEST_SCAFFOLD_PASS=YES
C07_ARCHITECTURE_DEBT_AUDIT_PASS=YES
C08_FINAL_REGRESSION_PASS=YES
WORKSPACE_LINT_ERRORS=0
WORKSPACE_LINT_WARNINGS=0
NEW_FUNCTIONAL_REGRESSION=0
PUBLIC_API_BEHAVIOR_CHANGED=NO
DB_SCHEMA_BEHAVIOR_CHANGED=NO
HISTORICAL_MIGRATIONS_CHANGED=NO
SEALED_TAGS_CHANGED=NO
TYPECHECK_PASS=YES
BUILD_PASS=YES
PRETTIER_PASS=YES
ELECTRON_RUNTIME_PASS=YES
GIT_CLEAN=YES
M08_CLEAN_COMPLETE=YES
M08_READY_FOR_FINAL_SEAL=YES
```
