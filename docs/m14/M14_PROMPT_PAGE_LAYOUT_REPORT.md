# M14 — Prompt page layout: shorter middle row, version circle, content between 组装结果 and the prompt box removed

Branch `integration/m14`, worktree `hairuibo-m14-merge-batch-20261026`. Not pushed, not merged, not tagged.

The second instruction corrected the first: **组装结果 and the prompt-generation box stay**. Only the content in between is removed.

## What changed

1. **Middle row** (`ControlBar.tsx`, `prompt-design.css`). The words "视频模型" and "专业程度" are gone. The two dropdowns keep their
   accessible names (`aria-label`). The dropdowns and the 设置 / 调用 API / 生成提示词 buttons are 32 px high instead of 40 px, and the row
   is no longer padded for a label line.
2. **Between 组装结果 and the prompt box** (`OutputPanel.tsx`). Removed: the stale-source notice ("来源或创作类型已变化，需要重新生成…"), the
   version chips with the 采用当前版本 control, and the segment strip (segment chips and the segment-boundary reason). Kept: error
   messages, the note about an older brief ("当前显示的是上一次有效生成的结果…"), the prompt box, the call log, 来源提示.
3. **Version circle.** A 24 px circle with the version number, directly left of 复制提示词. Its `aria-label` / `title` carry the state
   (`提示词版本 V2 · 已过期 · 人工编辑`). With several segments it shows the newest version number among the versions the prompt is made of.
   It is not shown when there is no version of the current plan to number. 复制提示词 still copies the text in the prompt box.

## Behavioral proof (real renderer, 1280 × 800, a copy of the real profile — the real app was running, so its profile was copied; nothing was generated)

| Measure                                    | Before                  | After                                   |
| ------------------------------------------ | ----------------------- | --------------------------------------- |
| Middle row height                          | 72 px                   | 44 px                                   |
| Dropdown / button height                   | 40 px                   | 32 px                                   |
| Label words in the row                     | 2                       | 0                                       |
| Tab bar → prompt box distance (copy → box) | 166 px                  | 44 px                                   |
| Segment strip between tab bar and box      | 50 px strip + adopt row | none                                    |
| Version circle                             | none                    | `5`, right edge 6 px left of 复制提示词 |

The copy button copied 7553 characters for the 7-segment plan: 7 segment headers, 10 shot headers, 0 shots not compiled.
Tabs are still 组装结果 / 八维公式 / 情绪弧线; the prompt box is the first thing under the tab bar.

## Consequences the user should know

- The version chips were the only way to switch between older versions of a single-segment prompt, and 采用当前版本 was the only
  place to adopt one. Both are gone with the removed block. The store methods (`selectVersion`, `adoptVersions`, `selectSegment`)
  are still there, unused by the page.
- With the segment strip gone, 保存 (to the 作品集) takes the first shot of the first segment of a multi-segment plan.
- The stale-source information is still carried by the circle (`已过期`).

## Tests

`PromptPage.test.tsx`: middle row has no labels but keeps the dropdowns and buttons working; the 组装结果 tab and the prompt box stay and
nothing sits between them; the circle shows the number and state and sits directly before 复制提示词; no chips, no adopt control, no
stale notice; copy still copies the prompt; the smart-segmentation test no longer expects the strip.

## In-app checks

1. 提示词 page: the middle row shows only the two dropdowns and 设置 / 调用 API / 生成提示词, visibly shorter.
2. Generate (or open a project with a result): directly under 组装结果 / 八维公式 / 情绪弧线 is the prompt box. No notice, no chips,
   no 采用当前版本, no segment row.
3. Left of 复制提示词 there is a small circle with the version number; hovering it shows the state.
4. 复制提示词 copies the text of the box.
