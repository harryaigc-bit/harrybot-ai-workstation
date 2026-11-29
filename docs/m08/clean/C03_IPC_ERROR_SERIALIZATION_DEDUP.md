# C03 — IPC Error Serialization Dedup

Stage: M08-CLEAN · C03
Branch: `feature/m08-clean-final`
Principle: **ZERO FUNCTIONAL CHANGE** — identical renderer-facing wire shape.

## 1. Finding

Five main-process IPC handler modules each defined a byte-identical private
`serializeError(error: unknown)` helper:

| File                                                   | Original location | Call sites |
| ------------------------------------------------------ | ----------------- | ---------- |
| `apps/desktop/src/main/ipc/asset-handlers.ts`          | L82               | 27         |
| `apps/desktop/src/main/ipc/character-handlers.ts`      | L87               | 45         |
| `apps/desktop/src/main/ipc/database-entry-handlers.ts` | L389              | 251        |
| `apps/desktop/src/main/ipc/project-handlers.ts`        | L207              | 22         |
| `apps/desktop/src/main/ipc/story-handlers.ts`          | L81               | 33         |

All five copies were byte-for-byte the same, with three branches:

1. `HairuiboError` → `{ code, message, context }` (registered code, public message, public context).
2. Any other `Error` → `{ code: 'UNKNOWN_ERROR', message: error.message }`.
3. Non-`Error` throw → `{ code: 'UNKNOWN_ERROR', message: String(error) }`.

None emitted `stack`, raw SQL, or internal filesystem paths.

`world-map-handlers.ts` uses a **different**, World-Map-specific mapper
(`toWorldMapIpcError`, 2 references). Its semantics are not equivalent, so it was
**intentionally not merged** and remains untouched.

## 2. Canonical helper

Added a single canonical implementation in the `@hairuibo/ipc-contracts` package
(the natural IPC-boundary package, already a dependency of `apps/desktop`):

- `packages/ipc-contracts/src/ipc-error.ts`
  - `interface SerializedIpcError { code: string; message: string; context?: Record<string, unknown> }`
  - `serializeIpcError(error: unknown): SerializedIpcError`
  - Uses `error instanceof HairuiboError` (imported from `@hairuibo/error-codes`) so the
    domain branch matches **exactly**. A structural/duck-type check on a `code` property
    was rejected because Node system errors carry a string `code` (e.g. `ENOENT`); the
    original behavior maps those to `UNKNOWN_ERROR`, and `instanceof` preserves that.
  - Documented sanitization contract (no stack / SQL / internal paths).
- Exported from `packages/ipc-contracts/src/index.ts`:
  `serializeIpcError` (value) and `SerializedIpcError` (type).
- `packages/ipc-contracts/package.json`: added `"@hairuibo/error-codes": "workspace:*"`.
  `@hairuibo/error-codes` is a zero-dependency package, so this introduces **no dependency
  cycle** (it does not depend on ipc-contracts).

### Characterization tests

`packages/ipc-contracts/src/ipc-error.test.ts` — 8 tests pinning the exact behavior before
the consolidation:

- HairuiboError preserves code/message/context (`toEqual` exact object).
- Registered code is preserved verbatim (`HAIRUIBO_ASSET_E_0001`).
- No `stack` / `name` leak; keys are exactly `code,context,message`.
- HairuiboError without context → `context === undefined`.
- Plain `Error` → `UNKNOWN_ERROR` with message.
- **Node system error with `code: 'ENOENT'` is NOT mistaken for a HairuiboError** → `UNKNOWN_ERROR`.
- Non-Error throws (`string`, `number`, `null`, plain object) → `String(error)`.
- Every input is JSON-serializable and carries no `stack`.

## 3. Handler migration

For each of the five handlers:

- Removed the private `function serializeError(...) { ... }` block and its
  `// ---- Error Serialization ----` header / JSDoc.
- Renamed every call site `serializeError(` → `serializeIpcError(`
  (27 / 45 / 251 / 22 / 33).
- Added `serializeIpcError` to the existing single-line CHANNELS value import from
  `@hairuibo/ipc-contracts` (Prettier wrapped the now-longer database-entry import across
  multiple lines — formatting only).
- Removed the now-unused single-line `import { HairuiboError } from '@hairuibo/error-codes'`
  in **asset / character / project / story** (their only use was the removed `instanceof`).
- **database-entry keeps** its (multi-line) `HairuiboError` import — it still has three
  `throw new HairuiboError(...)` sites.

A codemod (`.tmp/m08-clean/c03/codemod-serialize.cjs`, plus a corrective
`codemod-fix.cjs`) performed the mechanical edit; the resulting diffs were reviewed to
confirm the only changes are the import edits, call-site renames, and deletion of the five
copies. No handler logic changed.

## 4. Behavior preservation

The renderer-facing IPC error wire shape is unchanged:

- Domain errors still arrive as `{ code, message, context? }` with the same registered codes.
- Other errors still arrive as `{ code: 'UNKNOWN_ERROR', message }`.
- `context` is still emitted (as `undefined` when absent — JSON over IPC drops the key, as before).
- No new fields; `stack`/SQL/paths remain undisclosed.

The new canonical helper is an **internal main-process helper**. It is exported from
ipc-contracts but is not added to the preload `window.hairuiboAPI` surface, does not change
any IPC channel, and does not change any shared response type; therefore the public IPC
contract is unchanged (validated again in C08 public-contract diff).

## 5. Verification

| Check                                                | Result                                               |
| ---------------------------------------------------- | ---------------------------------------------------- |
| New helper characterization tests                    | 8/8 pass                                             |
| `@hairuibo/ipc-contracts` full tests                 | 26/26 pass (world-map 7 + channels 11 + ipc-error 8) |
| `apps/desktop` tests                                 | 305/305 pass (14 files), exit 0                      |
| Workspace typecheck                                  | 29/29 pass, exit 0                                   |
| ESLint ipc-contracts + desktop                       | 0 errors / 0 warnings                                |
| Prettier (changed files)                             | pass                                                 |
| Remaining local `function serializeError` in desktop | 0                                                    |
| `toWorldMapIpcError` untouched                       | yes (2 refs intact)                                  |

## 6. Tooling note (handed to C04)

A normal `pnpm install` was run (not `--force`) to link the new workspace dependency; it
completed successfully (exit 0) and only updated `pnpm-lock.yaml` for the workspace link.
That install re-ran better-sqlite3's `prebuild-install`, which provisions the **Node** ABI
binary used by Vitest. The Electron (ABI 130) native binary used for the F06/C08 Electron
smoke must be re-provisioned before that smoke runs. A reproducible dual-ABI rebuild
workflow is the subject of **C04**; this stage did not alter any native binary manually.

## 7. Result

Five duplicate serializers → one canonical, typed, sanitized, fully characterized helper.
No functional, schema, IPC-channel, or public-API change.
