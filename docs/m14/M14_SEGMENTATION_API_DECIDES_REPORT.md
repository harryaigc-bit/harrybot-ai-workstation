# M14 — 智能分段: the API model decides, the brief's duration is honored

Branch `integration/m14`. Not pushed, not merged to `main`, not tagged. Real user data untouched (isolated runtime only).

## Previous behavior replaced

My earlier 智能分段 estimated the total in the app (4 characters per second, 10–90 s) and only then asked the model to split. For
"一个小男孩和狗在沙滩上玩耍，720p，16：9，1分钟" (20 characters) that estimate was 10 s — the stated "1分钟" was never read by anything, so the result was one 10 s plan.
Nothing in the path understood the brief's own duration.

## Now

With the switch ON, **one model call** (`planSegmentation`, stage "规划总时长与分段") reads the creation request and returns the total duration and the segments:

- a duration stated in the brief ("1分钟", "90秒", "2 minutes") is the total and must be honored exactly (1分钟 = 60); otherwise the model chooses the total that the story needs;
- every boundary is the natural end of a Story Beat; each segment ≤ 15 s (the fixed rule is given to the model); the segments add up to the total; the model is told to
  DEVELOP the content to fill the duration (progression, new beats), never to stretch one moment;
- the user's own target duration, when set, still wins (the model is told the total is fixed and must return exactly it).
  The app uses the answer as it is: the total becomes the plan's `targetDuration` (the Core plans `targetDuration ?? 10`, so a duration must exist before planning — here it is the
  model's), and the plan is handed to the Core's boundary-owning stages as the segmentation to follow. **Removed:** the characters-per-second estimate, and anything that
  split or rebalanced durations. The app only checks that the answer obeys the rules (positive total, segments ≤ 15 s, sum = total, a fixed total returned exactly); a violating
  answer is sent back to the model once with the reason, and a second violation is reported (not patched). A 600 s ceiling only guards against a runaway answer.
  OFF is unchanged (the Core's default). The call log shows the step ("第 1 次模型调用 · 规划总时长与分段 … API 规划完成：总时长 60 秒，共 7 段（8 / 10 / 8 / 10 / 8 / 8 / 8 秒），采用了简介里写明的时长").

## Behavioral proof (built app, real JoyMaaS, `DeepSeek-V4-Pro-0813`, switch ON through the real dialog)

Exact brief: **"一个小男孩和狗在沙滩上玩耍，720p，16：9，1分钟"**

|                              | planned total                                                  | segments                                                                |
| ---------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| before (estimate in the app) | **10 s**                                                       | one prompt group                                                        |
| now                          | **60 s** (the model's, from "1分钟"; one 6 s call, 225 tokens) | **7 segments: 8 / 10 / 8 / 10 / 8 / 8 / 8 s** (sum 60, longest 10 ≤ 15) |

The Director then planned exactly that ("导演规划完成：共 7 个片段，计划总时长 60 秒"); the result page shows "分段 · 共 7 段，计划 60 秒" with seven chips; segment 1 and segment 2
are different scenes (bright beach / foamy waterline). The whole run took 251 s (one automatic retry after a connection reset at call 3, visible in the log).

## Tests

Node ABI: `apps/desktop` 261 files / 2704 tests, `@hairuibo/prompt-engine` 105, `@hairuibo/prompt-domain` 14, `@hairuibo/ipc-contracts` 74 — pass; typecheck of those packages, ESLint, Prettier clean.
New: the model call (the stated duration and the 15 s rule reach the model; its plan returned unchanged; fenced answers; a fixed total returned exactly; a 30 s segment sent back once and
corrected; a sum that does not match reported after the second refusal; garbage, empty, runaway; cancelled without calling), the guidance carrying the model's plan, the service (the segmentation
call comes first, the plan is logged; OFF makes no such call), the context adapter (no app-side duration). Removed: the estimate and its tests.
Not run: the older Electron smokes.
