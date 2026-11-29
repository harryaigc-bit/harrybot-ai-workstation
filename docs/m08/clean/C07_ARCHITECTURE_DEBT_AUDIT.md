# C07 — Architecture-Sensitive Debt Audit

Stage: **M08-CLEAN / C07**
Branch: `feature/m08-clean-final`
Principle: **ZERO FUNCTIONAL CHANGE**. This stage is audit-first. Schema semantics,
startup ordering, public API, project lifecycle, Global/Project copy semantics and
persistence behaviour are **not** changed without a proven RED→GREEN bug. Each item is
classified **RESOLVED_IN_CLEAN / DEFERRED_SAFE / FUTURE_MILESTONE / NOT_A_BUG**.

---

## Summary table

| #   | Item                                                                    | Classification                           |
| --- | ----------------------------------------------------------------------- | ---------------------------------------- |
| 1   | `anchor_type` legacy NOT NULL compatibility column                      | **DEFERRED_SAFE**                        |
| 2   | App/global DB lazy bootstrap (`getAppScopedDatabase`)                   | **NOT_A_BUG (KEEP)**                     |
| 3   | Runtime module identity (React / constructors / ESM-CJS)                | **NOT_A_BUG** (guards in C04)            |
| 4   | Duplicate screenplay editor codec trio (`editor/*` vs `editor/codec/*`) | **RESOLVED_IN_CLEAN**                    |
| 5   | Cross-database foreign keys / `ATTACH DATABASE`                         | **NOT_A_BUG** (none exist)               |
| 6   | Global ↔ Project copy semantics                                         | **NOT_A_BUG** (explicit one-time copy)   |
| 7   | `ProjectSessionService` ownership                                       | **RESOLVED_IN_CLEAN** (F02 + C05)        |
| 8   | Migration discipline / historical migrations                            | **NOT_A_BUG** (0 added, defs unchanged)  |
| 9   | World Map resource lifecycle (dispose)                                  | **RESOLVED_IN_CLEAN** (C05)              |
| 10  | Scope leak into M09–M14                                                 | **NOT_A_BUG** (reserved vocabulary only) |
| 11  | Dormant Prisma scaffold in `@hairuibo/database`                         | **DEFERRED_SAFE**                        |
| 12  | B17 World Map performance/resource baseline                             | **NOT_A_BUG** (regression retained)      |

---

## 1. `anchor_type` compatibility column — DEFERRED_SAFE

**Facts (verified in source this stage):**

- Historical migration **M08-A19** created `t_spatial_anchor.anchor_type TEXT NOT NULL`
  (no default) plus `idx_anchor_type` (`builtin-migrations.ts:2088,2100`).
- Migration **M08-A22** added the canonical column `type TEXT`, backfilled
  `UPDATE t_spatial_anchor SET type = anchor_type WHERE type IS NULL …`, and added
  `idx_anchor_type_new` (`builtin-migrations.ts:2401,2422,2425`).
- `SpatialAnchorRepository` (M08-F03 fix, unchanged by CLEAN):
  - `create` writes **both** canonical `type` and legacy `anchor_type`
    (`spatial-anchor-repository.ts:172-179`) because a canonical-only INSERT violates the
    surviving NOT NULL constraint on real migrated databases (SQLite cannot retroactively
    relax NOT NULL in place).
  - `mapRow` reads `type ?? anchor_type ?? 'PROP'` — canonical `type` is the read
    authority (`:140-141`).
  - `update` writes canonical columns only; `anchor_type` keeps its create-time value as a
    historical read fallback (`:211`).

**Decision: DEFERRED_SAFE.** CLEAN must not DROP the column, rebuild the table, or edit
historical migrations. The dual-write is correct, tested on real migrated schemas
(`spatial-anchor-real-schema.test.ts`, public CRUD green), and changes no business
semantics.

**Future plan (not executed — requires a dedicated schema stage with backup/upgrade
safety):** an **append-only** migration may (a) create a new table with `type TEXT NOT
NULL` and no `anchor_type`, (b) copy/backfill, (c) drop indexes, (d) rename tables,
(e) re-create indexes/FKs, gated on old-project upgrade + fresh-install + backup/restore
suites all green. Only after every shipped project can be upgraded should the legacy
column and dual-write be retired.

## 2. App/global DB lazy bootstrap — NOT_A_BUG (KEEP)

Registry/global database creation and migration run lazily through
`getAppScopedDatabase()` (`project-session-access.ts:17-43`): on first access it opens the
better-sqlite3 handle, runs the `MigrationRunner` (with a per-scope advisory lock), caches
it, and `closeAppScopedDatabase()` closes and clears it.

This is **not a defect**: F06 Electron runtime smoke proved real boot, migration, project
open/close and restart persistence all pass (42/42, zero fatal/page/console errors), and
C05 added deterministic close-hook disposal. Converting to an eager composition-root
bootstrap would alter startup ordering and failure timing — a behavioural change outside
ZERO FUNCTIONAL CHANGE with no demonstrated runtime bug. **Kept as-is.** A future
composition-root eager-bootstrap refactor is recorded as an optional improvement
(FUTURE_MILESTONE), not debt that blocks final seal.

## 3. Runtime module identity — NOT_A_BUG

- **React:** C04 confirmed a single `react@18.3.1` / `react-dom@18.3.1` instance across
  the workspace; desktop Vitest config dedupes React and the renderer Vite config does not
  alias it. The B18 WorldMapView React module-identity harness regression remains green.
- **IPC error helper:** the five byte-identical `serializeError` copies were consolidated
  to one canonical `@hairuibo/ipc-contracts` helper in C03 (a source/identity fix).
- Remaining repetition (per-repository row mappers, JSON parse/stringify) is **source
  repetition over distinct row shapes**, not duplicated runtime instances; merging them
  would be a contract-risk refactor with no identity benefit. No duplicate constructors or
  ESM/CJS split-identity instances found.

## 4. Duplicate screenplay editor codec trio — RESOLVED_IN_CLEAN

Found a genuine dead duplicate (not a second live system):

- Canonical, evolved implementations live in `src/editor/codec/`
  (`prosemirror-script-adapter.ts` 15.3 KB, `screenplay-document-codec.ts`,
  `script-transaction-mapper.ts`), exported by `editor/codec/index.ts`, the editor barrel
  `editor/index.ts:55-79`, and the package root `src/index.ts:70-71`, and covered by
  `codec/codec.test.ts`.
- Three stale M07-08 originals sat directly under `src/editor/` with the same names
  (adapter 9.5 KB). Repo-wide search proved they formed a **closed unreferenced island**:
  the two root siblings imported the root adapter, and nothing anywhere (barrels,
  packages, apps, tests, dynamic imports) imported any of the three. They were the
  pre-`codec/` versions left behind when the codec layer was introduced.

**Action:** deleted the three unreferenced root files (`git rm`). The public barrel and
package entry were already pointing exclusively at `codec/*`, so the public API is
unchanged. Verification: screenplay-engine **563/563 tests pass**, workspace
**typecheck 29/29**, editor ESLint **0/0**.

## 5. Cross-database boundary — NOT_A_BUG

No `ATTACH DATABASE` and no cross-database foreign key exist. Global and project databases
reference each other only through stable IDs, copy provenance and adapters (the existing
formal mechanisms). The only "bidirectional" code is the **old→new ID remap** used during
clone/import/restore in lifecycle contributors, which is correct and unrelated to
cross-DB linkage.

## 6. Global ↔ Project copy — NOT_A_BUG

The relationship is an explicit, one-time copy, never a sync. The codebase asserts this
directly: `shared-types` documents "No automatic bidirectional sync between Place and
Location" (`index.ts:4731`) and the World Map B18 matrix includes a
`global-copy-no-auto-sync` case. No two-way/auto-sync implementation exists. Global
templates carry reusable architecture/scale/anchors/environment/visual traits but not
project ownership, scene/character/shot/segment IDs or project-only editor state.

## 7. ProjectSession ownership — RESOLVED_IN_CLEAN

F02 established a single canonical `ProjectSessionService` (one accessor, shared by
project/asset/character/story/db-entry/world-map handlers). C05 closed the remaining
lifecycle gap by adding a composition-root close-hook bus: project close now disposes the
cached World Map app service, and reopen constructs a clean instance
(`project-close-hooks.ts`, 4 RED→GREEN tests). There is no per-handler private session and
no global mutable service singleton.

## 8. Migration discipline — NOT_A_BUG

- CLEAN added **0** migrations and changed **0 historical migration definitions**.
- `git diff 918af12..HEAD -- packages/database/src/migrations` touches only 14 migration
  **test** files (60 lines), and every hunk is the removal of redundant
  `eslint-disable` directives made unnecessary by the C02 test override (verified
  e.g. `m08-a19-location-migration.test.ts` removes only six disable comments). No SQL,
  assertion or migration ordering changed.
- The sealed set remains append-only, per-scope ids from `001`, fresh-install and upgrade
  safe (full migration suites green in C08).

## 9. World Map resource lifecycle — RESOLVED_IN_CLEAN

C05 proved and fixed the leak where project close did not dispose the cached
`WorldMapAppService` (edit registry, undo/redo, staging, listeners). Close now releases
the service and unsubscribes the hook (idempotent); before-quit also disposes. Reopen
yields a fresh instance with persistence unaffected. ObjectURLs/handles/statements are
owned by the disposed service.

## 10. Scope leak (M09–M14) — NOT_A_BUG

No Shot / Generation Segment / Provider Runtime / Generation Engine / ComfyUI runtime or
final UI redesign exists. The only forward-looking surface is (a) the **forward-allocated
AI error-code block**, now explicitly labelled M09+ reserved (C06), and (b) the sealed
M02 AI-provider **registry schema/repositories** (historical, data-only, no runtime).
Both are reserved contracts, not implemented next-stage systems.

## 11. Dormant Prisma scaffold — DEFERRED_SAFE

`@hairuibo/database` still packages `@prisma/client` + `prisma` devDeps, three
`prisma/{registry,global,project}/schema.prisma`, and generate/validate scripts, while the
running data layer is hand-written better-sqlite3 with zero runtime/test imports of Prisma
(cross-referenced from C04). Removing it is coherent but decision-bearing (tooling and
possible future intent); it is not a zero-risk mechanical delete, so it is deferred to a
dedicated decision and explicitly handed off — not silently left.

## 12. B17 performance / resource baseline — NOT_A_BUG

The B17 World Map performance regression suite (`world-map-performance-b17.test.ts`) is
retained and green; C05's dispose work only improves resource release and introduces no
hot-path change. No new benchmark is warranted because CLEAN made no performance-relevant
algorithmic change beyond lifecycle disposal.

---

## C07 conclusion

- **RESOLVED_IN_CLEAN:** #4 dead codec trio removed; #7 session ownership; #9 resource
  disposal (the latter two landed in C05 and are re-affirmed here).
- **DEFERRED_SAFE:** #1 `anchor_type` retirement (needs append-only migration stage);
  #11 Prisma scaffold removal (decision-bearing).
- **NOT_A_BUG / KEEP:** #2 lazy bootstrap, #3 module identity, #5 cross-DB boundary,
  #6 one-time Global copy, #8 migration discipline, #10 scope, #12 performance.
- **FUTURE_MILESTONE:** optional eager composition-root bootstrap; canonical-only spatial
  anchor schema after a safe migration window.

No BLOCKER or HIGH architecture issue remains that affects data correctness, security,
runtime or public API. Nothing in C07 required a schema, public-contract or user-behaviour
change.
