# M14 — Still One Segment: fixed against the real run

Branch `integration/m14`, worktree `hairuibo-m14-merge-batch-20261026`, on top of `f271a04`. Not pushed, not merged, not tagged.

## What was checked, on the user's real profile

The real profile is `%APPDATA%\@hairuibo\desktop` (the app launched as `electron apps/desktop`, the way the user starts it), with the
real saved draft, the real project, the real stored credential and the real JoyMaaS service. A backup of the real registry and
project database was taken first (`.tmp/m14/real-backup-20261101`, git-ignored). The brief is the user's own:
`一个小男孩和狗在沙滩上玩耍，720p，16：9，1分钟`.

| Question                           | Answer, with evidence                                                                                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Was HEAD / the build stale?        | No. HEAD `f271a04` contained the segmentation code and the build was current.                                                                       |
| Was the 智能分段 switch off?       | No. The real saved draft has `controls.smartSegmentation: true`.                                                                                    |
| Did the plan really have one part? | No. The saved plan was 60 s, 4 × 15 s segments (7 shots). The model segmented correctly.                                                            |
| So what showed one segment?        | Display, plus a restart bug (below). The workspace stores **one compiled version per Core Shot**, and the box showed the first shot's version only. |

## Root causes

1. **Display.** The prompt box showed one version, i.e. one shot of one segment. The other segments were planned but never compiled,
   so nothing else was available to show. Now every shot of every segment is compiled (from the plan, no model call) and the box
   shows the complete prompt: `===== 片段 k / N · a–b 秒 =====` and `--- 镜头 i / m ---` marker lines, in order.
2. **A restart made the saved plan "out of date".** The project's `lastOpenedAt` was part of the source fingerprint. It changes at
   every app open, so after a restart compiling a shot of the saved plan was refused with `PRM_E_0007`
   ("提示词已过期，请刷新后重试"). Reproduced on the real profile, fixed: `lastOpenedAt` is now treated like `updatedAt` (not an
   authored fact), and a workspace saved by an older build is re-stated once in the current form, but only when nothing but the
   open time changed (`rebaseLegacyFingerprint`).
3. **Positional shot ids are reused across plans** (`segment-2-shot-1` exists in every plan). The box and the "missing shots"
   check treated any version with the same shot id as compiled, so after a second generation they could show an earlier plan's
   text. Found on the real data: four shots of the new plan only had stale versions of an older plan. Now a version only counts
   for the current plan when its source Director IR carries the plan's content fingerprint (`plan-versions.ts`).

## Behavioral proof on the real case

Fresh real generation, same worktree, same brief, same switch, real service (call log, in order):

- `第 1 次模型调用 · 规划总时长与分段` is the **first** model call (6 s, 183 tokens), then `API 规划完成：总时长 60 秒，共 6 段（8 / 10 / 10 / 10 / 12 / 10 秒），采用了简介里写明的时长`.
- Total **60 s**, **6 segments** (8 / 10 / 10 / 10 / 12 / 10 s), chips `片段 1 · 8 秒` … `片段 6 · 10 秒`.
- The prompt box: 6 segment headers, **11 shot headers**, **0 shots not compiled**, 6995 characters.
- Real project database afterwards: all **11 of 11** shots of the plan have a non-stale version compiled from this plan.
- The saved draft that was open before the generation (6 segments, 60 s): after the fix its 9 shots all show current-plan
  prompts (four shots that only had old-plan versions were recompiled; 9 of 9 current).

The real data was modified by these runs (new prompt versions and workspace state saved in the real project). The backup is the
path above.

## Tests

- `plan-versions.test.ts` (new, 3), `prompt-combined.test.ts` (new, 7), `PromptPage.test.tsx` (smart segmentation: complete prompt,
  edit routed to one version, marker-removal refusal, second plan never shows the previous plan's versions, single segment has no strip).
- `source-fingerprint.test.ts` (new, 3): open time ignored, authored facts still count, legacy form still counts the open time.
- `prompt-workspace-service.test.ts` (+3): reopening does not make the workspace stale; legacy fingerprint re-stated when only the
  open time changed; **not** re-stated when an authored fact changed too.

## Files

Changed: `prompt-workspace/OutputPanel.tsx`, `promptWorkspaceStore.ts`, `testing/fake-prompt-api.ts`, `PromptPage.test.tsx`,
`main/ipc/prompt-workspace-service.ts` (+ test), `packages/prompt-engine/src/source-fingerprint.ts`, `index.ts`.
New: `prompt-combined.ts`, `plan-versions.ts` (+ tests), `source-fingerprint.test.ts`, this report.

## In-app checks

1. Open the project, open 提示词. The saved plan shows all segments (chips) and all shots in the box, none marked "还没有编译".
2. 智能分段 on, brief `一个小男孩和狗在沙滩上玩耍，720p，16：9，1分钟`, click 生成提示词. The call log's first model call is
   `第 1 次模型调用 · 规划总时长与分段`; the plan is about 60 s in several segments; the box ends up with every segment.
3. Click a segment chip: the box jumps to that segment. Edit text keeping the marker lines and 保存: only that shot's version
   changes. Remove a marker line: saving is refused with a message.
4. 复制 copies the whole prompt.
