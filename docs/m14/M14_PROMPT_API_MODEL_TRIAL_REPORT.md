# M14 — Prompt API: trying another model (JoyMaaS)

Branch `integration/m14`. Not pushed, not merged to `main`, not tagged. Real user data untouched (isolated runtime only). The
user's API key was used for verification only (environment variable; in no file, commit or log; removed from the isolated
credential store afterwards).

## Result

**Generation works end to end with `DeepSeek-V3-0324`.** In the real built app, with the real key and the real JoyMaaS service,
"一个小孩和狗" + 生成提示词 returned a prompt (version V1 · 已采用; repeated runs gave V2 and V3), 生成提示词 stayed enabled,
and the result is shown in the output panel. The trial model is **not** presented as the permanent choice:
`DeepSeek-V4.1-Flash-1017` is still refused by the service (HTTP 403 "模型服务为预览状态，暂未开放", re-checked); switch back to it
by changing the model name in 调用 API once JoyMaaS opens it.

## Why this model, and the official source

Official source: JoyMaaS docs, 模型更新公告 (<https://docs.jdcloud.com/cn/jdaip/model%20update%20announcement>) lists
`DeepSeek-V3-0324` (深度求索, 文本生成, 对话(chat)API); the chat API page
(<https://docs.jdcloud.com/cn/jdaip/chat>) says the `model` value is the case-sensitive call value from that list. The docs
cannot say which models a given key may use, so availability was verified against the real service with a 1-token call per
official text-generation name. **Open for this key (HTTP 200):** DeepSeek-V3-0324, DeepSeek-R1-0528, GLM-5, GLM-4.7,
Kimi-K2.6, Kimi-K2.5, MiniMax-M3, MiniMax-M2.7, Qwen3-8B, Qwen3-235B-A22B. DeepSeek-V3-0324 is the DeepSeek-family model among
them (the family the user asked for), non-thinking, and answered fastest and most consistently.

Refused for this key (exact answers): `DeepSeek-V4.1-Flash-1017` 403 PERMISSION_DENIED "模型服务为预览状态，暂未开放";
`DeepSeek-V4-Flash`, `DeepSeek-V4-Flash-0731`, `DeepSeek-V4-Flash-Third`, `DeepSeek-V4-Pro`, `Deepseek-V4-Pro-Third`,
`Deepseek-V3.2-Third`, `DeepSeek-V3.2-Exp`, `DeepSeek-V3.1`, `GLM5.2`, `jd/glm-5.2`, `GLM5.1`, `GLM5`, `GLM4.7`, `GLM4.5`, `Kimi-2.6`,
`kimi-k2.7-code`, `Kimi-K2-turbo`, `JoyAI-LLM-1.3T`, `JoyAI-Flash`, `Qwen3.6-27B`, `Qwen3-coder`, `doubao-seed-2-1-pro-260628`,
`Ernie-4.5-turbo-128k` all HTTP 400 "该key不允许访问该模型"; `DeepSeek-V3.2` HTTP 500 "获取模型服务失败" (the docs schedule it offline on
2026-09-10).

## The real blocker was one layer deeper (found by running a real model)

Connection test alone passed for DeepSeek-V3-0324 ("已连接"), but 生成提示词 failed. A real model had never been run through the
prompt pipeline in the app (earlier smokes call no model). Cause, measured with the real service:

- The Director Core's first step asks the model to classify the request into a strict planning-request envelope that a pinned
  validator and a sealed structural rule (PK03) judge. With only the JSON schema, DeepSeek-V3-0324, GLM-5, MiniMax-M3,
  Qwen3-235B-A22B and R1-0528 returned envelopes that broke the vocabulary (empty `characterContexts` / `requestedOutputs`) or
  were refused by the structural rule (`SAFETY_BLOCK` / `PK03-STRUCTURAL`, also for "一只狗在草地上奔跑" — it is not about children).
- Fix (`semantic-envelope-guidance.ts`, wired in `planning-transport.ts`): for that step only, the host appends the field rules
  and one valid example envelope (the shape of the Core's own authored fixture). The model stays the classifier — it is told to
  deviate honestly when a request really asks for more (inferences about a person's inner state, personality, health) and never to
  hide one. The Core's validation and safety rules are untouched; nothing is filled in for the model.
- Result with the guidance: DeepSeek-V3-0324 accepted on every run, Qwen3-235B-A22B accepted; generation takes about 45–125 s
  (the Director makes several model calls).

Also fixed on the way: an empty `system` message is no longer sent (Kimi refuses it with HTTP 400, which the app had misread
as "model unavailable"); the refusal classifier no longer treats a bare word "model" in an unrelated 400 as a refusal of the model;
a leading `<think>…</think>` in a reply is removed.

## In-app evidence (final build)

Connection test with DeepSeek-V3-0324: 已连接. 生成提示词 with "一个小孩和狗": no red hint, V1/V2/V3 created, prompt text produced
(shot description, performance, composition, soundscape — see the screenshot `.tmp/m14/screenshots/prompt-api-gen-DeepSeek-V3-0324.png`).
Observation: the compiled prompt mixes Chinese labels with English shot text; that comes from the Director's compiler, not from this
change.

## Tests

Node ABI. `apps/desktop` 260 files / 2667 tests, `@hairuibo/prompt-engine` 80, `@hairuibo/ipc-contracts` 74, `@hairuibo/error-codes` 10,
`@hairuibo/database` 1729 — all pass. Typecheck of those packages, ESLint and Prettier: clean. New tests: the guidance (only the
PRIMARY step changes, valid example, honest-deviation wording), empty system message omitted, `<think>` removal, the classifier
table (including the Kimi empty-system case). Not run: the older Electron smokes.
