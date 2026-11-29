# M14 — 智能分段 and the unified right-click of a 作品

Branch `integration/m14`. Not pushed, not merged to `main`, not tagged. Real user data untouched (isolated runtime only).

## 1. 智能分段

**What failed.** The switch in 设置 was hard-coded `disabled` ("还没有接入生成流程"), and nothing in the generation path knew about it. Behind it
the skill (the Director Core) plans `targetDuration ?? 10` seconds and asks the model for Story-Beat-aligned `segmentProposal`s; the app never
gave it a long duration, so a long brief was squeezed into 10 s.

**How it works with the skill now** (`prompt-engine/smart-segmentation.ts`, using only inputs the Core defines — its contract: the skill MAY PROPOSE
Story-Beat-aligned boundaries, the rule engine owns duration and totals):

- The switch is a persisted generation control (`controls.smartSegmentation`, boolean; absent when off; part of the source fingerprint only when on).
- ON: the plan gets a total duration that fits the content (4 characters per second, 10–90 s; the user's own `targetDuration` always wins), and the
  planning stages that own boundaries (`story_analyze`, `storyboard_plan`, `quick_generate`, `director_plan`) get host guidance: put every boundary at the
  natural end of a Story Beat, not at equal time slices; each segment ≤ 15 s; continuity of end/start states. The Core's validation is untouched; nothing is
  split by the app. 精准 (precision) is program-owned by the Core (fixed capacity layout), so the dialog says it does not follow narrative rhythm there.
- The workspace compiled only the first Core Shot, so a multi-segment plan was invisible. The result now shows the planned segments
  ("分段 · 共 N 段，计划 T 秒", chip per segment with its boundary reason); a segment's prompt is compiled once from its first Shot (`shotId` on COMPILE),
  coming back selects the version already made, and only the versions of the segment on screen are listed.
- The call log says it ("智能分段已开启：规划总时长 46 秒…", "导演规划完成：共 N 个片段，计划总时长 T 秒").

**Behavioural proof** (built app, real JoyMaaS, `DeepSeek-V4-Pro-0813`, the same 182-character story, switch operated in the real dialog):

|                                                | planned total                     | segments                                                                                                                               | what the service did                |
| ---------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| OFF (what ran before; the switch was disabled) | 10 s                              | 6 segments of 1–2 s squeezed into 10 s (1 / 2 / 1 / 1 / 2 / 2)                                                                         | one 10 s window for the whole story |
| ON                                             | 46 s (estimated from the content) | 5 segments of 14 / 10 / 8 / 8 / 6 s, each with a narrative reason ("…构成完整的情感揭示与物件传承节拍，信交到阿远手上后…即为段落收束") | boundaries at Story Beat endings    |

Segment 2's and segment 5's prompts are different scenes (涨潮 / 夕阳), and going back to segment 1 gives its original prompt with the version count unchanged
(16 → 16): nothing is compiled twice. A brief of 20 characters stays at 10 s (one segment), so short content is never split.

## 2. Right-click, unified

**What was inconsistent.** 写作台 work rows: nothing. 角色库 collection: 进入合集 / 重命名 / 删除合集 (deleted only an empty collection and kept the work). 作品集 work:
only 删除作品….

**Now** (`renderer/work-menu/work-menu.tsx`, one hook and one set of dialogs): the same menu in all three — **打开 · 重命名 · 删除作品…**.

- 打开: select the work (写作台) / enter its 合集 (角色库) / show it (作品集).
- 重命名: one dialog; the 角色库合集 and the 作品集 work follow (bound rename).
- 删除作品…: the standing rule — deletion via the binding (Story + 作品集 entry + 角色库合集 in one transaction), always a warning that lists what goes
  together, deleted only after the confirmation; a work with production content or characters is refused with the reasons. Works without a category (only the
  写作台 knows them) go the same way. A 合集 that belongs to no work (通用角色库) keeps 打开 · 重命名 · 删除合集; a work without a 合集 yet (角色库 "尚无角色合集的作品") has
  重命名 · 删除作品…. Read-only projects: 重命名 / 删除 disabled, 打开 works.

**Behavioural proof** (real Electron, `scripts/m14/work-menu-smoke.mjs`): the three menus are exactly `["打开","重命名","删除作品…"]`; in 写作台 the delete
warning contains "一起删除 / 无法恢复" while the stored work count is still 3; Cancel keeps 3; confirm → 2 and the work is gone from the 写作台, 角色库 and 作品集
lists; a work without a category → 1; a work whose collection has a character → refused ("暂时不能删除…1 个角色"), count unchanged; rename → the 写作台 row and
the 角色库合集 carry the new name; 0 page / console / fatal errors.

## Tests

Node ABI: `apps/desktop` 261 files / 2702 tests, `@hairuibo/prompt-engine` 95, `@hairuibo/prompt-domain` 14, `@hairuibo/ipc-contracts` 74, `@hairuibo/error-codes` 10 — pass;
typecheck of those packages, ESLint and Prettier clean. New / changed: estimate + guidance per stage, controls validation and fingerprint, duration in the context
adapter (on / short / explicit / off), the bridge applying the guidance, the settings switch (enabled, request, off = absent, precision note, read-only), the
segment strip (one prompt per segment, compiled once, versions per segment), and for each of the three modules the menu labels, warning-then-confirm, cancel,
blockers, rename, read-only, structure events. Old tests changed on purpose: "智能分段 is disabled", 角色库 "删除合集 on a bound collection" (now 删除作品…).
Not run: the older Electron smokes.
