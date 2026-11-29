# M14 — Prompt result page: result box size and call log

Branch `integration/m14`. Not pushed, not merged to `main`, not tagged. Prompt quality / wording is untouched.

## 1. The generated-prompt box was too small — root cause

Not the font size and not missing content. Two layout faults:

- `.panel { min-height: 0 }` is declared **after** `.out { min-height: 250px }` in `prompt-design.css` with the same specificity, so
  the 250 px floor of the output area **never applied** (in the original design too). On a normal window the output area could be
  squeezed until almost nothing was left.
- Inside it the result box (`textarea.final`) had `flex: 1; min-height: 0`, and below it came the "No source selected for this fact
  family…" notes (10–11 lines), so the box was squeezed to a sliver — less than one line (visible in the earlier isolated screenshot, where
  the box held the text but showed only a clipped line).

Fix: `.panel.out { min-height: 600px }` (the page scrolls instead of squeezing), the result box has a real minimum (`flex: 1 0 220px`,
~8 lines, scrolls inside when longer, still editable), the output area grows with its content (no nested scroll area), and the source
notes are folded into one collapsed line "来源提示（N 条）". Measured in the built app: result box 220 px high × 909–1573 px wide at
1280×720, 1600×1000 and 1920×1080 windows, full lines readable.

## 2. Call log

Generation takes 2–3 minutes and showed nothing. Now a **调用日志** box sits directly below the prompt box (it stays on the other tabs and
before any result exists) with a status (尚未生成 / 进行中 / 已完成 / 失败 / 已取消) and one timed line per step, updating while the task runs:

```
已提交：生成提示词 → 开始生成：读取创作来源并整理上下文 → 创作上下文已整理完成 → 开始导演规划…
第 1 次模型调用 · 理解创作需求：已发送（10 KB），等待 DeepSeek-V4-Pro-0813 返回…
第 1 次 · 理解创作需求已返回（用时 7 秒，输出 509 tokens）
第 2 次模型调用 · 生成提示词方案：已发送（8 KB），等待 …   → 第 2 次 · 已返回（用时 56 秒 …） / 连接被对方中断，自动重试 1 次 / 未成功（…原因）
开始编译提示词 → 全部完成：提示词已生成   (or 失败：<the reason shown in the red hint>, or 已取消)
```

How: the main process keeps an in-memory log per generation (`prompt-call-log.ts`, the latest 8 runs, bounded), filled by the service
(context, planning, Director) and by the planning gateway (each model call: sent, returned with seconds and tokens, retried, failed). A new
read channel `hairuibo:prompt:call-log` (validated like the others) returns it; the prompt store polls it every second only while a
generation runs and merges its own steps (compile, failure, cancel). Log text is fixed text and numbers: never the key, never what the
remote side said. If the reader is missing or fails, generation is unaffected.

Verified live (built app, real JoyMaaS, `DeepSeek-V4-Pro-0813`): the log filled step by step during the run (status 进行中 → 已完成 after
89 s); an earlier run showed a real transient failure (call 2 connection reset twice) line by line, with status 失败.

## Tests

Node ABI. `apps/desktop` 261 files / 2688 tests, `@hairuibo/prompt-engine` 88, `@hairuibo/ipc-contracts` 74, `@hairuibo/error-codes` 10 — pass;
typecheck, ESLint, Prettier clean. New: the log class, the service log (failed run, unknown run), the request guard for the new channel, the
gateway events (sent / returned with tokens / retry / failure, nothing remote in the log), the store (polling while running, ending state,
failure with reason, cancel, no polling after the end), the page (log box below the prompt box, kept on other tabs).
Not run: the older Electron smokes; `@hairuibo/database` (untouched).
