# M14 — work creation: one entry, one identity (cross-library name sync)

Branch `integration/m14`. Nothing was run against a real user database; the orphan check ran on a copy of an isolated
copy (`.tmp/m14/electron-runtime/real-copy`, itself a copy made earlier).

## What changed

| Requirement              | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Single creation entry | `hairuibo:work:create` → `WorkLinkService.create` is the only way a work is made. `WorkCreateRequest.category?` makes create + lock one transaction (`createWithCategory`) for the 作品集 and the 角色库. The 作品集 `create-work` command is removed from the command union, shape table, request guard, dispatcher and contract; the 作品集 sidebar now calls `work:create`. `ProductionService.createWork` stays only as a documented domain-level helper for fixtures. |
| 2. Adoption branch       | `setCategory` skips `adoptStoryAsWork` when the work is already in the 作品集 and creates the collection + `t_work_link` row in the same transaction. It reuses `requireCollectionNameFree` (`WORK_COLLECTION_NAME_TAKEN`, nothing written). A category different from the recorded one is still `WORK_CATEGORY_LOCKED`; an existing collection is never adopted.                                                                                                          |
| 3. Orphan check          | `WorkLinkService.listOrphans / listUnlocked / repairOrphans` and `scripts/m14/work-orphan-repair.mjs` (dry run by default, `--apply` repairs, backup first, refuses the app data folder). Never renames.                                                                                                                                                                                                                                                                   |
| 4. Read-back             | After `create` and after every lock the binding is read back (title = collection name, `inPortfolio`, category). A mismatch throws `WORK_BINDING_MISMATCH` (`HAIRUIBO_STORY_E_0924`, Chinese message) and the transaction rolls back.                                                                                                                                                                                                                                      |
| 5. Unlocked works        | View layer only, no placeholder rows: the 写作台 marks them `未选类别`; the 角色库 lists them under "尚无角色合集的作品" with a 创建合集 action; the 作品集 only lists works that are in its state.                                                                                                                                                                                                                                                                        |

Untouched: `trg_work_link_story_title`, `trg_work_link_collection_name`, the lock-once rule, never-adopt-existing-collection,
transaction atomicity.

## Reproduction before / after (same databases, `7ede926` service vs. new service)

Run with a temporary harness (removed afterwards) that loads the `7ede926` `work-link-service.ts` next to the new one.
"Portfolio-side creation" is what the removed `create-work` command did (`production.createWork`).

```
REPRO OLD (a) after portfolio create : stories 1, collections 0, links 0, portfolioWorks 1      ← orphan
REPRO OLD (a) work view              : category MOVIE, locked true, inPortfolio true, collectionId null
REPRO OLD (a) setCategory MOVIE      : REFUSED  HAIRUIBO_STORY_E_0904 (WORK_CATEGORY_LOCKED)   ← cannot be bound
REPRO OLD (a) after setCategory      : unchanged (still an orphan)
REPRO NEW (a) setCategory MOVIE      : OK, collectionId set; stories 1, collections 1, links 1, portfolioWorks 1; orphans left []
REPRO OLD/NEW (b) before lock        : stories 1, collections 0, links 0, portfolioWorks 0, category null   (unlocked, only a Story)
REPRO OLD/NEW (b) after lock         : stories 1, collections 1, links 1, portfolioWorks 1
REPRO OLD/NEW (c) rename             : Story→collection "同步作品·甲"; collection→Story "同步作品·乙"   (both directions work, unchanged)
```

**Deviation from the task text:** the spec expected `PORTFOLIO_INVALID_PARENT` for "portfolio-side creation then
`setCategory`". On this tree the error is `WORK_CATEGORY_LOCKED`: an orphan's view is already `locked` because its category
comes from the 作品集 work kind, so the lock refused before adoption was ever attempted. Same root cause, different code.

## Orphans found by the repair check

Only one project copy exists locally. Dry run on the copy (project `2abc3558-3d6b-470d-8e84-e5cbdae78e6c`):

| Story                                  | Title | Category | Resolution                                                                                                                                                                    |
| -------------------------------------- | ----- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `5f3cebbc-a79a-4326-a96c-b4677011d8a9` | `1`   | MOVIE    | BOUND by the adoption branch: collection `1` + link row created, 作品集 work untouched, story title = collection name, `inPortfolio` true. A second dry run lists no orphans. |

No unlocked (Story-only) works were found. No name collisions, nothing renamed. The real application data was not read or
changed; run the script against the real project yourself (after backing it up) with:

```
pnpm native:node
pnpm --filter @hairuibo/portfolio-production exec node --import tsx ../../scripts/m14/work-orphan-repair.mjs --project-dir <folder with project.db> --project-id <id>            # list only
pnpm --filter @hairuibo/portfolio-production exec node --import tsx ../../scripts/m14/work-orphan-repair.mjs --project-dir <folder with project.db> --project-id <id> --apply    # repair
```

## Tests

Green after the change (Node ABI):

- `@hairuibo/portfolio-production`: typecheck; `node --test` 95/95 (12 in `work-link.test.mjs`, 8 new: writing-desk create before/after lock, `createWithCategory` + name taken writes nothing, orphan adoption, orphan name taken, orphan category fixed, read-back rollback, `repairOrphans`, rename both ways).
- `@hairuibo/story-engine`: typecheck; 261/261. `@hairuibo/database`: typecheck; 1718/1718 incl. `pre-m14-work-link-migration.native.test.ts` (5/5). `@hairuibo/ipc-contracts` 73/73, `@hairuibo/error-codes` 10/10 (typecheck clean).
- Desktop: typecheck; full vitest 255 files / 2551 tests, including `pre-m14-g11-work-link.native.test.ts` (10/10, the work-handler suite; `create-work` is now refused), `portfolio-main-service.test.ts`, `portfolio-request-guard.test.ts`, `portfolio-store.test.ts`, `PortfolioShell.test.tsx`.

Existing tests changed because the command no longer exists (intent kept, none weakened): `portfolio-store.test.ts`
(uses `create-division`), `portfolio-main-service.test.ts` (works created through `WorkLinkService`; the final read-only check now compares the whole
production before/after instead of expecting `null`), `portfolio-request-guard.test.ts` (adds a case that `create-work` is rejected),
`work-link.test.mjs` (a work already in the 作品集 with the same category is now adopted; a different category is still locked).

Not run (not requested): Electron/Playwright smokes. `scripts/m10/runtime-security.mjs` and `scripts/pre-m14/complete-runtime-smoke.mjs`
were updated to stop using `create-work` but have not been executed.
