# C06 — Dead Code / Error Codes / Test Scaffold

Stage: **M08-CLEAN / C06**
Branch: `feature/m08-clean-final`
Principle: **ZERO FUNCTIONAL CHANGE**. Public error-code constants, IPC wire strings and
package exports are contract surface; they are removed only when proven fully private or
proven renamed/superseded duplicates.

---

## 1. Error codes (C06.1)

Authoritative input: F01 audit `.tmp/m08-f/f01/f01-audit.json` (563 files scanned, 392
production) re-read this stage.

- **682 registered error codes, 0 duplicate code values, 0 duplicate keys.**
- **220 registered-but-unreferenced outside the registry** (F01 "deadKeys").
- **7 referenced only by tests** (F01 "testOnlyKeys").
- **1 code string used in production tree but not registered** — a deliberately synthetic
  fixture in a test (see §1.4).

### 1.1 Classification (A production / B public-reserved / C test-only / D truly dead / E future)

| Class                                                                                                           |                              Count | Disposition                |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------: | -------------------------- |
| A — production used                                                                                             |                                455 | unchanged                  |
| B — public/reserved contract vocabulary (forward-allocated, may cross IPC / be used by docs & external tooling) |                    most of the 220 | **retained**               |
| C — test-only legitimate (error-path fixtures / guards)                                                         |                                  7 | **retained**               |
| E — future-milestone reserved (explicitly the AI Provider/Generation block)                                     | 12 AI + other forward domain codes | **retained, now labelled** |
| D — truly dead (renamed/superseded duplicate with zero source/test/docs/contract reference)                     |                              **0** | nothing to delete          |

The 220 unreferenced constants break down by module as: DB 20, AI 12, APP 2, SYS 3,
PROJECT 3, ASSET 14, CHARACTER 14, STORY 14, SCRIPT 33, LOCATION 24, WORLDMAP 44,
DBENTRY 37.

### 1.2 Why D = 0 (no error code is deleted)

These constants are not dead code:

1. The registry is explicitly **forward-allocated per domain** and is the single source of
   truth for code strings that cross the Electron IPC boundary; it is a public wire
   vocabulary, not an enum of currently-thrown cases.
2. The file already enforces a **"a shipped numeric code is never reused for different
   semantics"** discipline (the permanent WORLDMAP E_1103/E_1104 gaps are documented as
   such). Deleting an unused constant would free a number for accidental reuse, the exact
   collision hazard the registry exists to prevent.
3. None of the 220 is a renamed/superseded twin of a live constant (the genuinely retired
   `ROUTE_WORLD_MAP_MISMATCH` / `ROUTE_TYPE_INVALID` were already removed in B11–B18 and
   their numbers left intentionally unallocated). They are simply not-yet-thrown
   validation/security/lifecycle codes.
4. Removing an exported constant shrinks the public package surface — itself a contract
   change — for zero functional gain, which ZERO FUNCTIONAL CHANGE forbids.

The 7 test-only codes (`TRANSACTION_FAILED`,
`SCENE_ENVIRONMENT_SCENE_PROJECT_MISMATCH`, `DB_ENTRY_TAG_INVALID`,
`DIALOGUE_ANALYSIS_GATEWAY_UNAVAILABLE`, `DIALOGUE_ANALYSIS_VALIDATION_FAILED`,
`DIALOGUE_ANALYSIS_PARTICIPANT_CONFLICT`, `DIALOGUE_ANALYSIS_TURN_CONFLICT`) are legitimate
error-path fixtures and remain valid vocabulary; they are class C, not dead.

### 1.3 Ownership annotations added (comments only — no value/key change)

- File header now states the forward-allocation / reserved-not-dead / never-renumber
  policy so future audits do not mistake unused codes for removable dead code.
- `AI_ERROR_CODES` is explicitly labelled **reserved for the post-M08 AI Provider /
  Generation runtime** (which M08-CLEAN is forbidden to build), so it cannot masquerade as
  implemented M08 capability.

### 1.4 Synthetic unregistered literal clarified

`worldMapStore.test.ts` simulated a backend failure with the string
`HAIRUIBO_DATABASE_E_0001` — a non-existent code that looked like a typo of the real
`HAIRUIBO_DB_*` namespace and was the F01 audit's single "unregistered literal". It is now
the obviously-synthetic `HAIRUIBO_TEST_SYNTHETIC_UNKNOWN` with a comment stating it
deliberately exercises the renderer's generic autosave-FAILED fallback for an unknown
code. Test-only; the 66-test store suite still passes.

---

## 2. Test scaffold (C06.2)

- **No stray tracked artifacts:** `git ls-files` contains no `*.tmp/*.bak/*.orig/*.log`,
  no `*.sqlite/*.db/*.db-wal/*.db-shm`, no screenshots or captured output JSON, no
  `debug-*` files. All transient logs/databases live under the gitignored `.tmp/`.
- **No disabled-to-pass tests:** the only conditional tests are
  `describe.skipIf(!nativeAvailable)` / `it.skipIf(!nativeAvailable)` — 12 in
  `native-sqlite.integration.test.ts` and 3 in `backup-service.test.ts` = the documented
  **15 skips**, gated on the native better-sqlite3 ABI (they run under the Electron ABI).
  There is **no** `.only`, unconditional `.skip`, `.todo`, `fit/fdescribe/xit/xdescribe`,
  or `skip: true`.
- No expired debug harness, duplicate mock module, or leftover output-file reference was
  found; C03 already removed the duplicated error-serialization mocks' driver. Regression
  tests with contract value are untouched.

## 3. Dead exports / helpers (C06.3)

C02 already removed compiler/lint-proven unused imports and locals. Remaining exported but
currently-unreferenced functions/constants are **public package surface**; where internal
privacy cannot be proven they are retained and logged rather than deleted (per the C06
rule). No safe, provably-private dead export was identified this stage.

Cross-reference (from C04, unchanged here): the dormant **Prisma scaffold** in
`@hairuibo/database` (`@prisma/client` + `prisma` devDep + three `schema.prisma` +
generate/validate scripts, zero runtime/test imports) is a coherent early scaffolding
whose removal is a separate, decision-bearing task — logged as deferred, not deleted in a
zero-change cleanup.

## 4. TODO / FIXME / HACK (C06.4)

Exactly five genuine marker comments exist; **all already carry milestone ownership**, so
none is stale/completed and none is removed:

- `database-entry-asset-service.ts:489` — `TODO(M09+)` cross-DB binding check (count
  returns 0 until then).
- `database-entry-handlers.ts` ×4 — `TODO(A35-bridge)` adapter-shape notes (scene-template
  payload, fork input, name search, deprecated isDefault).

No `debugger`, no temporary logger, and no production `console.log` debug residue was
found (F01 logging review stands; the only `console.error` call sites are the sanctioned
security/close-hook boundary logs).

---

## 5. Files changed

| File                                                        | Change                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `packages/error-codes/src/error-codes.ts`                   | Header policy comment + AI block M09+ reservation comment (no code/value change) |
| `apps/desktop/src/renderer/world-map/worldMapStore.test.ts` | Synthetic unknown-code fixture renamed + commented (test-only)                   |

No production logic, error-code value, IPC channel, schema, or migration was changed.

## 6. Verification

- `@hairuibo/error-codes` tests: **6/6 pass** (`.tmp/m08-clean/c06/errorcodes.txt`).
- `worldMapStore.test.ts`: **66/66 pass** (`.tmp/m08-clean/c06/store.txt`).
- ESLint on both changed files: **0/0** (`lint-ec.txt`, `lint-store.txt`).
- Prettier: both files formatted.
- Error-code totals unchanged: 682 entries, 0 duplicates (comments only).
