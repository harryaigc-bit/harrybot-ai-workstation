# F05 — Engineering Quality Gate

- Stage: M08 Final Integration Validation, F05
- Branch: `feature/m08-f01-f08-final-validation`
- Base: `integration/m08` @ `b00b1e4`
- Prior checkpoints: F01 @ `15a28c0`, F02 @ `1affb7c`, F03 @ `02b065d`, F04 @ `09f5c75`
- All turbo runs used the isolated worktree cache `TURBO_CACHE_DIR=.tmp/turbo-cache`,
  serial (`--concurrency=1`), `--force`.

## Final flags

| Flag                   | Result                                                                        |
| ---------------------- | ----------------------------------------------------------------------------- |
| TYPECHECK_PASS         | **YES** — `turbo typecheck` 29/29 tasks, exit 0                               |
| BUILD_PASS             | **YES** — `turbo build` 17/17 tasks, exit 0                                   |
| PRETTIER_PASS          | **YES** — `prettier --check .`: all files conform, exit 0                     |
| CHANGED_FILE_LINT_PASS | **YES** — **0 new** lint errors/warnings introduced by F01–F05 (proven below) |
| WORKSPACE_LINT_PASS    | **NO** — pre-existing historical debt (inventory below); not faked green      |
| PRE_EXISTING_LINT_DEBT | YES — 1080 errors / 1066 warnings across 7 packages, all historical           |
| NEW_LINT_REGRESSION    | **0**                                                                         |

## F05.1 Typecheck

`turbo typecheck --force --concurrency=1` → **29 successful, 29 total, exit 0** (matches the
historical 29/29 reference). No `error TS` in any package, including all F-stage new/changed
files (the F03 real-schema tests' `as unknown as` casts and private-runner access type-check
clean).

## F05.2 Build

`turbo build --force --concurrency=1` → **17 successful, 17 total, exit 0** (matches the
historical 17/17 reference).

## F05.3 Prettier / format

`prettier --check .` over the whole repository → **"All matched files use Prettier code
style!"**, exit 0. No drive-by reformatting was performed; only F-stage files were formatted
at their own checkpoints. The husky pre-commit `prettier --check .` hook also passed on every
F commit.

## F05.4 Changed-file lint (the F01–F05 delta)

All 18 TypeScript/TSX files changed since `b00b1e4` were linted individually and each finding
was traced to the base version:

| Changed file(s)                                                                                                                                                          | Lint result after F-stage | New problems?                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| database: `spatial-anchor-repository.ts`, `.test.ts`, `spatial-anchor-real-schema.test.ts`, `blocking-preset-service.test.ts`, `m08-location-domain-real-schema.test.ts` | **clean (exit 0)**        | 0                                                                                                                                                                                                                                                                                                                        |
| project-core: `project-lifecycle-contributor-atomicity.test.ts`                                                                                                          | **clean**                 | 0                                                                                                                                                                                                                                                                                                                        |
| project-core: `project-duplicate-service.ts`, `project-restore-service.ts`                                                                                               | 6 errors / 5 warnings     | **0 new** — identical set exists at `b00b1e4` (proven by linting pristine HEAD via stash; only line numbers shifted)                                                                                                                                                                                                     |
| project-core: `current-project-context.ts`, `.test.ts`                                                                                                                   | 22 errors                 | **0 new** — the 2 `naming-convention` errors (`_context`/`_dbClient`) and all 10 `as any` casts (20 rule hits) exist verbatim at base (base `as any` count = 10 = current); F01 only added typed-error assertions using safe `as HairuiboError`/`as Error` casts                                                         |
| desktop: `database-entry-handlers.ts`, `project-session-access.ts`, `project-session-ownership.test.ts`, `handlers.test.ts`, `preload/index.test.ts`                     | **clean**                 | 0                                                                                                                                                                                                                                                                                                                        |
| desktop: `asset/character/story-handlers.ts`                                                                                                                             | 1 error / 3 warnings      | **0 new** — the three `getProjectDb()` "missing return type" warnings are on method declarations present at base (F02 changed only the session-getter body); the single `no-unsafe-argument` error is `story-handlers.ts:608 JSON.parse`, which is outside every F diff hunk (base already has exactly one `JSON.parse`) |

**Conclusion: NEW_LINT_REGRESSION = 0.** Every problem on a touched file is demonstrably
pre-existing. None of the pre-existing findings is a live runtime/security/data bug (see
F05.5 risk triage), so per the gate they are catalogued for M08-CLEAN rather than fixed in a
large sweep.

## F05.5 Workspace lint debt (real, not faked green)

`eslint src/` was run independently in every package (turbo aborts the graph on the first
erroring package, so per-package runs give the accurate inventory). Eight units are fully
clean; seven carry historical debt:

| Package                                                                                              |   Errors | Warnings | Exit | Dominant rules                                                                                      |
| ---------------------------------------------------------------------------------------------------- | -------: | -------: | ---: | --------------------------------------------------------------------------------------------------- |
| story-engine                                                                                         |      480 |       33 |    1 | no-unsafe-member-access (223), no-unsafe-call (214), no-unnecessary-condition (17)                  |
| project-core                                                                                         |      279 |       85 |    1 | no-unsafe-argument (135), no-explicit-any (83), no-non-null-assertion (80), no-undef `require` (21) |
| database-entry-core                                                                                  |      125 |      475 |    1 | no-non-null-assertion (472), no-empty (78)                                                          |
| database                                                                                             |      117 |       69 |    1 | no-non-null-assertion (64), no-unsafe-member-access (40), no-unsafe-argument (26)                   |
| character-core                                                                                       |       63 |       20 |    1 | no-unnecessary-type-assertion (39), no-non-null-assertion (18), no-unsafe-member-access (11)        |
| desktop                                                                                              |       14 |        6 |    1 | naming-convention (11), explicit-function-return-type (4)                                           |
| asset-core                                                                                           |        2 |       79 |    1 | no-non-null-assertion (79), no-undef `require` (2)                                                  |
| screenplay-engine                                                                                    |        0 |      297 |    0 | no-non-null-assertion (283), return-type (14) — warnings only                                       |
| shared-types                                                                                         |        0 |        2 |    0 | no-non-null-assertion (2) — warnings only                                                           |
| blocking-preview, error-codes, ipc-contracts, location-core, logger, ui, world-map-core, apps/server |        0 |        0 |    0 | clean                                                                                               |
| **Total**                                                                                            | **1080** | **1066** |    — | 2146 problems, all historical                                                                       |

Risk triage (why none is a must-fix-now under §12):

- The dominant categories are **type-hygiene strictness** from a strict typed ESLint config
  (`no-non-null-assertion`, `no-unsafe-*`, `no-explicit-any`, `no-unnecessary-condition`,
  `naming-convention`, return-type). They are **not** type errors: `tsc` is green (29/29) and
  4641 tests pass. They pre-date M08-F and are concentrated in legacy M02–M07 packages.
- The `no-undef` / `require` findings (project-core 21, asset-core 2) are a **lint-env
  false positive** on CommonJS `require('node:…')` calls; the code builds and runs
  correctly under Electron/main CJS.
- The single `no-unsafe-argument` on a touched desktop file (`story-handlers.ts:608`,
  `JSON.parse(request.context)`) parses optional renderer-supplied metadata inside an
  existing `try/catch → serializeError`; it never reaches fs/path/SQL/exec and is bound to
  the caller's own project, so it is LOW/MEDIUM type-safety debt, not a security or data
  boundary hole. World-map IPC already has explicit per-request shape validation
  (`world-map-ipc-guard`, F02).
- No finding indicates a runtime crash, data-corruption path, or security bypass; fixing
  them is a broad annotation/cleanup effort explicitly scoped to **M08-CLEAN**, and was not
  undertaken to avoid a large non-functional diff during a validation gate.

## F05.6 Dependencies

- **Single React runtime:** every React specifier is `^18.3.0`; the lockfile resolves
  exactly one `react@18.3.1` and one `react-dom@18.3.1`. Libraries (`ui`, `blocking-preview`)
  declare React as peer + dev (correct library pattern); only `apps/desktop` ships React in
  `dependencies`. No duplicate React version / ESM-CJS identity split at the package level
  (runtime module-identity is re-examined in F07.7).
- **Native driver:** `better-sqlite3@12.11.1` is declared exactly once (`packages/database`
  `dependencies`).
- **Test tooling placement:** `vitest` is a `devDependency` everywhere; no
  vitest/testing-library/jsdom/eslint/prettier/build tooling appears in any production
  `dependencies`.
- **`pnpm store status`:** reports `ERR_PNPM_MODIFIED_DEPENDENCY` (exit 1) with **94 mutated
  third-party packages** (angular-devkit, babel, vite/vitest, webpack, testing-library,
  etc.). This is the **known pre-existing environment state**; none is a `@hairuibo`
  workspace package, React core, or `better-sqlite3`. This task ran no `pnpm install --force`
  and did not touch the shared store or `node_modules`; recorded only, as instructed.
- A full unused-dependency sweep (knip-style) is cleanup-class work and is handed to
  M08-CLEAN; no misplaced test-only production dependency was found in this review.

## F05.7 Desktop fixed-count test debt

Resolved in F02 (documented there): the two brittle fixed-count tests (`expected === 128`)
were **not** patched to `403`. They were replaced by self-maintaining security contracts —
explicit channel allowlist, required/forbidden method assertions, duplicate-free checks, and
handler↔preload parity (8 wired groups union to 403 channels; preload exposes exactly 403
methods; SCREENPLAY group explicitly asserted unreachable). No fixed-count security test
remains; nothing is carried as M08-CLEAN debt on this item.

## F05.8 Completion

| Gate                   | Status                                   |
| ---------------------- | ---------------------------------------- |
| TYPECHECK_PASS         | YES                                      |
| BUILD_PASS             | YES                                      |
| PRETTIER_PASS          | YES                                      |
| CHANGED_FILE_LINT_PASS | YES (0 new)                              |
| WORKSPACE_LINT_PASS    | NO (historical; precise inventory above) |
| PRE_EXISTING_LINT_DEBT | YES (1080 err / 1066 warn, 7 packages)   |
| NEW_LINT_REGRESSION    | 0                                        |

F05 is a verification-only stage (no product code changed); this report is the F05
documentation checkpoint. Proceeding to F06 (Electron native runtime smoke).
