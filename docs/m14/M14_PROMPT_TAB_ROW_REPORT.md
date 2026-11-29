# M14 — Prompt page tab row: copy as a fixed small square, version area with 清除

Branch `integration/m14`, worktree `hairuibo-m14-merge-batch-20261026`. Not pushed, not merged, not tagged. Builds on the
previous layout batch (middle row shortened, version circle in the tab row).

## What changed

1. **Copy** (`OutputPanel.tsx`, `prompt-design.css`). The 复制提示词 button is gone from the tab row. A 28 px square with a copy
   icon sits in the corner of the prompt box (8 px from the top, 20 px from the right edge). It is a sibling of the scrolling
   textarea inside a wrapper (`.final-wrap`), so it does not move when the text scrolls. It copies the text of the box.
2. **Version area** (tab row): the numbered circle, then a **清除** button. 手动组装 and 保存 stay as they were.
3. **清除** keeps the version(s) currently shown, deletes the platform's other versions, and renumbers the kept ones from 1.
   - New IPC operation `hairuibo:prompt:clear-versions` (contract, preload, request guard, handler, service).
   - The version logic is `keepOnlyWorkspacePromptVersions` (`packages/prompt-engine/src/variant-history.ts`). It rebuilds the history
     through the Core's own version/descriptor API and the result must pass the Core's history validation.
   - The kept version keeps its id, content and fingerprints. Its number becomes 1 and it loses a deleted parent. A hand edit that
     loses its parent stays a hand edit (`userEdited`) and becomes an `imported` version, because the Core's lineage contract does not
     allow a parentless manual edit. The next generation continues from 2.
   - **The persisted history is immutable by design** (`state-validation.ts`: "Immutable Version history cannot be deleted or
     overwritten"), so a plain save of a cleared history is refused. This is why a first version of this feature appeared to work
     but reverted after a restart. The Main process now writes the compaction itself with an explicit `compactHistory` option
     (`PromptWorkspaceRepository.save`). The page's autosave still cannot delete or renumber anything. Even in compaction mode a kept
     version's content may not change, only its number and lineage.
   - What stays even though it is not the shown version:
     - the **other platform's** versions (电影台 / 短剧台 are independent; they are only renumbered where both share a variant,
       because variants are per shot and model, not per platform);
     - versions a **Portfolio prompt binding** refers to;
     - versions an **execution package** of the workspace refers to.

     Everything else of the platform is deleted.

## Behavioral proof (real renderer and real data: a copy of the real profile, 1280 × 800)

| Condition                                   | Before                                    | After                                                           |
| ------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------- |
| 复制提示词 in the tab row                   | button in the row                         | none (the row: circle, 清除, 手动组装, 保存, 导出)              |
| Copy control position, text scrolled 0 px   | n/a                                       | square at x 1174–1202, y 480–508 (box right edge 1222, top 472) |
| Copy control position, text scrolled 400 px | n/a                                       | the same: y 480–508 (does not move)                             |
| Text copied                                 | row button copied the box                 | square copied 2076 characters, equal to the box text            |
| Versions of this platform                   | 15, numbers 1,3,3,3,3,4,4,4,4,4,5,5,5,5,6 | 5, numbers 1,1,1,1,1                                            |
| Versions in the project (both platforms)    | 43                                        | 33 (the other platform's 28 are untouched)                      |
| Circle                                      | 6                                         | 1                                                               |
| 清除 button                                 | enabled                                   | disabled ("没有其他版本可清除。")                               |
| After closing and reopening the app         | n/a                                       | still 33 versions / circle 1 (saved revision 55)                |

The 5 remaining versions are the 5 shots of the plan that the box shows (5 segments), so the box text did not change.

## Tests

- `prompt-engine/tests/variant-lifecycle.test.mjs` (+4, real Core): keeps one, renumbers to 1 and the next compile is 2; a kept hand edit
  stays valid and editable; the other platform and a referenced version stay; refuses nothing-to-keep, unknown and mixed-platform input.
- `prompt-workspace/tests/workspace-compaction.test.mjs` (3, real database): a normal save refuses the deletion, the Main compaction is
  accepted and read back; a compaction cannot change a kept version's content; a version an execution package refers to is kept and
  deleting it anyway is refused.
- `prompt-workspace-service.test.ts` (+2): through the service the compaction is persisted and a new session reads it; a Portfolio-bound
  version is not deleted. `prompt-referenced-versions.test.ts` (2). `prompt-boundary.test.ts` (+1) for the request guard.
- `PromptPage.test.tsx`: no copy button in the tab row; the square is in the prompt box wrapper beside the textarea; the version area
  (circle then 清除); 清除 keeps the shown version, deletes the others, circle 3 → 1, next generation 2; disabled with one version or
  read-only; the other platform's versions stay.

## In-app checks

1. Tab row: 组装结果 / 八维公式 / 情绪弧线, then a numbered circle and 清除, then 手动组装 / 保存 / 导出. No 复制提示词 there.
2. Prompt box: a small square copy control at its top-right corner. Scroll the box text: the square stays. Click it: the text is copied.
3. With more than one version the circle shows the newest number. Click 清除: the circle shows 1, 清除 is disabled. Close and reopen the app:
   still 1. Generate again: the circle shows 2.
4. 短剧台's own prompts are not touched by clearing 电影台.
