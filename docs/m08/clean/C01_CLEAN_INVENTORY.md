# C01 — M08-CLEAN Inventory / Baseline

Stage: **M08-CLEAN, C01 (inventory only — no production behavior changed in this commit).**
Principle: **ZERO FUNCTIONAL CHANGE.** Git + current source + current tests are the sole authority.

## Baseline

- Integration branch: `integration/m08`
- Base HEAD: `918af129824a2e812577715b0c6e1a90713ea3bd`
- `M08-F-SEALED^{commit}` = `918af129824a2e812577715b0c6e1a90713ea3bd` (verified equal)
- CLEAN branch: `feature/m08-clean-final` (created from the base; clean worktree)
- Regression baseline carried from M08-F seal: tests **4646 passed / 0 failed / 15 skipped**; desktop **305/305**; database-entry-core **1095/1095**; typecheck **29/29**; build **17/17**; Electron smoke **42/42**, page/console/fatal errors **0**.
- Historical lint estimate from F05 was 1080 errors / 1066 warnings. The authoritative re-run for CLEAN is below.

## 1. Workspace lint inventory (authoritative re-run)

Method: per-workspace-package `eslint src/ -f json` (17 packages with `src/`), parsed into per-package / per-rule / production-vs-test buckets. Raw evidence: `.tmp/m08-clean/c01/lint-*.json` (gitignored).

**Workspace total: 1079 errors / 1063 warnings across 144 files.**

### Per package

| Package                                                                                                | errors | warnings | files w/ issues |
| ------------------------------------------------------------------------------------------------------ | -----: | -------: | --------------: |
| story-engine                                                                                           |    480 |       33 |              20 |
| project-core                                                                                           |    279 |       85 |              23 |
| database-entry-core                                                                                    |    125 |      475 |              44 |
| database                                                                                               |    117 |       69 |               7 |
| character-core                                                                                         |     63 |       20 |               8 |
| desktop                                                                                                |     13 |        3 |               4 |
| asset-core                                                                                             |      2 |       79 |               4 |
| screenplay-engine                                                                                      |      0 |      297 |              33 |
| shared-types                                                                                           |      0 |        2 |               1 |
| server / ui / world-map-core / error-codes / blocking-preview / ipc-contracts / logger / location-core |      0 |        0 |               0 |

### Per rule (whole workspace)

| Rule                                             | errors | warnings |
| ------------------------------------------------ | -----: | -------: |
| @typescript-eslint/no-unsafe-member-access       |    284 |        0 |
| @typescript-eslint/no-unsafe-call                |    224 |        0 |
| @typescript-eslint/no-unsafe-argument            |    162 |        0 |
| @typescript-eslint/no-explicit-any               |     88 |        0 |
| no-empty                                         |     78 |        0 |
| @typescript-eslint/no-unnecessary-type-assertion |     57 |        0 |
| @typescript-eslint/no-unsafe-assignment          |     49 |        0 |
| @typescript-eslint/no-unnecessary-condition      |     43 |        0 |
| no-undef                                         |     25 |        0 |
| @typescript-eslint/naming-convention             |     25 |        0 |
| @typescript-eslint/no-unsafe-return              |     22 |        0 |
| no-unused-vars                                   |     16 |        0 |
| no-useless-assignment                            |      4 |        0 |
| @typescript-eslint/await-thenable                |      2 |        0 |
| @typescript-eslint/no-non-null-assertion         |      0 |     1011 |
| (unused eslint-disable directive)                |      0 |        9 |
| @typescript-eslint/explicit-function-return-type |      0 |       43 |

### Production vs test split (the decisive structural fact)

| Surface                                          |  errors | warnings |
| ------------------------------------------------ | ------: | -------: |
| **Production** (`src/**` non-test)               |  **92** |  **185** |
| **Test** (`*.test.ts` / `*.integration.test.ts`) | **987** |  **878** |

≈ 91% of errors and 83% of warnings live in **test files**, which are never shipped to users.

Production errors by rule: `no-undef` 16 (all `require`/`crypto` in main-side project-core — ESLint Node-global coverage gap, a false positive), `naming-convention` 14 (underscore-prefixed private fields, e.g. desktop `project-handlers.ts` 12 + project-core `current-project-context.ts` 2), `no-unnecessary-condition` 30, `no-unnecessary-type-assertion` 11, `no-unused-vars` 11, `no-useless-assignment` 4, `no-unsafe-*` 5, `await-thenable` 1.
Production warnings: `no-non-null-assertion` 168, `explicit-function-return-type` 17.

Test errors are dominated by `no-unsafe-*` (736) and `no-explicit-any` (88) on test doubles / mocks / untyped query rows, plus `no-empty` 78 (mostly intentional empty `catch {}`), `no-undef` 9 (`require`/`Buffer`/`setTimeout` Node globals), `no-unnecessary-type-assertion` 46, `no-unnecessary-condition` 13, `naming-convention` 11, `no-unused-vars` 5, `await-thenable` 1. Test warnings are `no-non-null-assertion` 843, `explicit-function-return-type` 26, and 9 stale `eslint-disable` directives.

### Categorization (per instruction C01.1)

- **A. mechanical-safe** — `no-unnecessary-type-assertion` (57; compiler-proven redundant, auto-fixable), `no-unused-vars` (16), `no-useless-assignment` (4), stale `eslint-disable` (9), `no-undef` (25; config Node-globals false positive), `no-empty` in tests (78; empty-catch policy), naming underscore fields (25; private-member rename or convention).
- **B. test-only** — the 987e/878w test surface. Handled by a **documented, test-scoped ESLint override** that relaxes only the rules categorically inappropriate for test doubles (`no-explicit-any`, the five `no-unsafe-*`, `no-non-null-assertion`, `no-unnecessary-condition`, `no-unnecessary-type-assertion`, `explicit-function-return-type`, naming for test doubles), while **keeping every correctness rule on** (`no-floating-promises`, `no-misused-promises`, `await-thenable`, `no-unused-vars`, `prefer-const`, `eqeqeq`, `curly`, `no-throw-literal`, `no-debugger`). Real async/empty-catch/unused issues in tests are fixed manually, not suppressed.
- **C. dead-code** — a subset of `no-unnecessary-condition` may expose genuinely unreachable branches; resolved in C02/C06 only where the type proves the branch dead, each diff reviewed.
- **D. type-safety** — production `no-unsafe-*` (5) and the 168 production non-null assertions: fixed for real with precise types / explicit `requireDb()`-style guards that preserve the same failure behavior.
- **E. promise/async** — `await-thenable` 2 (1 production, 1 test): fixed; no `no-floating-promises` / `no-misused-promises` violations currently reported.
- **F. import/dependency** — audited in C04.
- **G. architectural-sensitive** — WorldMapAppService dispose-on-close (C05); `anchor_type` compatibility column and lazy app-DB bootstrap (C07, audit-only, default DEFERRED/KEEP).
- **H. compatibility-sensitive** — snake_case persisted / IPC wire fields are never renamed for lint; local mappings, targeted disable comments, or proper types are used instead (C02.3).

Target end state: **workspace errors = 0**; warnings driven to 0 except any individually justified residual (none expected in production). No rule that guards correctness/security is globally weakened; the only scoped relaxation is for test files, documented and limited to test-double strictness.

## 2. Duplicate code inventory

### 2.1 `serializeError` — 5 copies, byte-for-byte identical logic

`apps/desktop/src/main/ipc/{asset,character,database-entry,project,story}-handlers.ts` each define a private `serializeError(error: unknown): { code: string; message: string; context?: Record<string, unknown> }` with the **same** three branches:

1. `HairuiboError` → `{ code: error.code, message: error.message, context: error.context }`
2. other `Error` → `{ code: 'UNKNOWN_ERROR', message: error.message }`
3. unknown throw → `{ code: 'UNKNOWN_ERROR', message: String(error) }`

It never leaks `stack`, raw SQL, internal paths, or sensitive metadata (`context` is the HairuiboError public context by contract). Semantics verified equivalent across all five (C03 will add characterization tests before consolidating).

**Distinct, NOT in scope:** `world-map-handlers.ts` uses `toWorldMapIpcError(error)` (a different mapper with World-Map-specific sanitization). It is intentionally separate and must not be merged blindly.

### 2.2 Other duplication (no action beyond note unless safe)

- ProjectSession accessor duplication was already eliminated in F02 (single `project-session-access.ts`); confirmed only one canonical accessor.
- JSON parse/stringify and repository row-mapping helpers repeat across repositories but are tied to distinct row shapes; these are **source repetition, not runtime module duplication**, and are not consolidated in CLEAN (would be a refactor with contract risk).
- No duplicate runtime React / constructor / module-identity problem found beyond the Vitest React harness already fixed in B18 (re-audited in C04/C07).

## 3. Dependencies inventory (detail in C04)

- **React identity:** lockfile resolves a single `react@18.3.1` and `react-dom@18.3.1` (one peer instance). No duplicate React. C04 will confirm `pnpm why` and Vite/Vitest dedupe and keep the existing guard; no React internals / node_modules patching.
- **Native tooling (real gap):** no `@electron/rebuild`, no `electron-builder`, no `install-app-deps`, no native `postinstall`. Electron is a devDependency (`^33.2.0`, resolved 33.4.11, ABI 130); `better-sqlite3@12.11.1` is a production dependency of `apps/desktop`, externalized from the main Vite bundle (guarded by `native-bundle-config.test.ts`). The Electron ABI130 binary currently exists only as a local, gitignored, manually-provisioned prebuild. C04 adds a **reproducible, opt-in rebuild workflow** that (a) does not clobber the Node-ABI binary used by Vitest on a normal install, and (b) documents the dual-ABI (Node test vs Electron runtime) story.
- **Unused / misplaced deps:** to be confirmed in C04 by checking source imports, dynamic imports, Electron `require`, Vite/build config, tests, and scripts **before** any removal. No dependency is removed on "looks unused" alone.
- Known environment state (record only, not touched): pnpm store reports modified third-party toolchain artifacts from the F06 native provisioning; CLEAN does not run `pnpm install --force` and does not modify the shared store.

## 4. Dead code / error codes / test scaffold inventory (detail in C06)

- F01 audit: **682 registered error codes, 0 duplicates**; **220 registered-but-unreferenced (reserved)** codes and **7 referenced only by tests**. C06 classifies each as A production-used / B public-or-reserved contract / C test-only legitimate / D truly dead / E future-stage reserved, and removes only **D**, after searching source, tests, docs, IPC contracts, and public exports. M09+-reserved codes stay but get ownership comments so they cannot masquerade as implemented M08 capability.
- 9 stale `eslint-disable` directives (story-engine tests) — safe removal in C02.
- Obsolete debug harnesses / temp fixtures / duplicate mocks / leftover output-file references: audited in C06; regression tests with real contract value are never deleted.
- Public exports are removed only when proven internal-private; otherwise retained and logged.

## 5. Resource lifecycle inventory (C05)

- **Confirmed gap (LOW, bounded, real):** `registerWorldMapHandlers()` returns a cleanup that disposes the cached per-session `WorldMapAppService` (`world-map-handlers.ts:169-172`) and already disposes on **session switch** (`appFor`, lines 65-70). But `handlers.ts:51` calls `registerWorldMapHandlers()` **without capturing the cleanup**, and the bare `project:close` handler (`project-handlers.ts:301-307`, `ctx.sessionService.close()`) does not dispose the cached service. The service therefore lingers (one bounded instance) after close until the next open. C05 adds a RED test then wires dispose to project close (behavior-equivalent robustness; persistence path untouched).
- Renderer `WorldMapPage.tsx` unmount already calls `store.dispose()` (removes listeners + releases the edit session); `fileTransfer.ts` revokes Object URLs; these are correct and only re-verified.
- `WorldMapAppService.dispose()` clears its `MapEditSessionRegistry` (edit sessions / statements). C05 confirms no leaked listeners / ObjectURLs / file handles / staging after close and after reopen (fresh instance).
- clone/restore/import: F03 already enforced contributor atomicity (any contributor failure aborts the staging transaction). C05 may add only **lightweight pre-transaction validation** (unreadable source, missing required metadata, malformed package, obvious conflict); it never replaces the transaction and never turns currently-valid input into invalid input.

## 6. Architecture-sensitive inputs (C07, audit-only defaults)

1. **`anchor_type` compatibility column** — canonical `type` + legacy `anchor_type NOT NULL` are dual-written (F03 fix), reads prefer `type ?? anchor_type`. CLEAN does **not** DROP the column, edit historical migrations, or rebuild the table. Default: **DEFERRED_SAFE**, with a documented future append-only migration plan (old-project upgrade / fresh install / backup-restore safety).
2. **App-level DB lazy bootstrap** — registry/global DBs are created+migrated on first accessor via `hasClient()` gate (`project-session-access.ts`); proven correct by F06 runtime smoke and unit tests. CLEAN does not flip to eager composition-root startup without a demonstrated runtime defect. Default: **NOT_A_BUG / keep**, with eager bootstrap recorded as a future improvement.
3. **Module identity** — single React, single physical native better-sqlite3, single canonical `ProjectSessionService` and `DatabaseClientFactory`; no cross-DB FK / `ATTACH`. C07 distinguishes runtime duplicate instances from source repetition and deletes nothing on appearance alone.

## 7. Stage plan & exit criteria

| Stage | Scope                                                                                                                                                           | Functional change                   |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| C02   | Workspace lint → errors 0; production warnings fixed for real; documented test-scoped policy                                                                    | none                                |
| C03   | Collapse 5 identical `serializeError` into one typed/sanitized canonical IPC helper + characterization tests                                                    | none (same wire shape)              |
| C04   | Deps audit/removal (proven unused only); reproducible dual-ABI Electron native rebuild workflow; keep native-bundle guard                                       | none (tooling only)                 |
| C05   | Dispose WorldMapAppService on project close (RED→GREEN); optional light pre-validation                                                                          | behavior-equivalent robustness only |
| C06   | Remove only truly-dead error codes / test scaffold; annotate future-reserved codes                                                                              | none                                |
| C07   | Architecture-sensitive audit report; anchor_type DEFERRED, lazy bootstrap KEEP                                                                                  | none                                |
| C08   | Full serial regression, dbentry ×3, typecheck/build, lint errors=0, prettier, Electron smoke ≥42/42, migration diff = 0, public-contract diff = 0; final report | —                                   |

Hard-blocker conditions (schema/public-contract/user-behavior/migration/SEALED/M09+/large-refactor) are not present in the inventory; if encountered later, the stage stops and emits `M08_CLEAN_HARD_BLOCKER`.

## C01 exit

- Inventory collected from the live tree at `918af12`; no source/migration/contract modified.
- Next: C02 lint cleanup in package→rule small batches with per-batch `git diff` review.
