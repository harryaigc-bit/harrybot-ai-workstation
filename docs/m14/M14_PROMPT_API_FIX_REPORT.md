# M14 — Prompt API fix (JoyMaaS / 京东云)

Branch `integration/m14`. Not pushed, not merged to `main`, not tagged. Real user data untouched (isolated runtime only).
The API key the user supplied was used for verification only: it is in no file, commit, doc or log, was passed to the
temporary processes through an environment variable, and was removed from the isolated credential store afterwards
(checked: the credentials folder of the run is empty; a search of the whole tree finds no copy).

## The official address (found on the official site, not guessed)

JoyMaaS docs, <https://docs.jdcloud.com/cn/jdaip/chat> (the page is rendered by script, so it was read in the built-in
browser): `POST https://modelservice.jdcloud.com/v1/chat/completions`, header `Authorization: Bearer <key>`, body
`model` / `messages` / `max_tokens` / `stream`. The documented surface is chat completions (and messages); there is **no
model-list endpoint** (`GET /v1/models` really answers 404). Base URL: `https://modelservice.jdcloud.com/v1`.
Model: `DeepSeek-V4.1-Flash-1017` (no other model was substituted anywhere).

## What was wrong (all four symptoms had one chain)

1. The connection test only did `GET <base>/models`. On JoyMaaS that is 404, or 400 for the pasted full call address
   (`…/chat/completions/models`), which the test reported as 网络异常 / API 地址错误.
2. The key only became usable (VERIFIED) when that test succeeded, and the prompt page offered a planning model only for
   a VERIFIED key, so 生成提示词 stayed disabled ("还没有可用的提示词 API…") — the test could never pass, so it never enabled.
3. 保存 closed the dialog without saying anything.
4. Every service failure was collapsed (gateway → Director Core → bridge → store) into one generic sentence.

## What changed

- **Address.** `normalizePromptApiBaseUrl`: a pasted call address (`…/chat/completions`, `…/messages`, `…/models`) is stored
  as its Base URL, with every existing safety rule kept. Both spellings configure the same service; the dialog shows the
  stored Base URL after saving.
- **Connection test** (`provider-connection-tester.ts`). `GET /models` first; when the service has no model list (404 /
  405 / 400 / 403 / not a list) it falls back to one minimal `POST /chat/completions` with the configured model
  (`max_tokens: 1`). The reply is classified once for the test and for generation (`provider-refusal.ts`):
  key refused (HTTP 400 "异常apikey" or 401) → API Key 无效; model not open / key may not use it (HTTP 403 "预览状态，暂未开放",
  HTTP 400 "不允许访问该模型") → 模型不可用 (the key stays valid); balance / rate → 余额或配额异常; unknown path → API 地址错误;
  5xx / transport → 网络异常. A 200 that is not a chat reply is not "connected".
- **Use is decoupled from the test.** A saved key (PENDING) or a verified one is usable; only a rejected (INVALID) or
  EXPIRED key is not (`findUsableByProviderId`, the credential reader and the planning transport). A test that says
  模型不可用 does not mark the key invalid.
- **Save status** (`PromptApiDialog`). A separate 保存状态 row: 有未保存的修改 / 保存中… / 已保存 · 时间 / 已保存 (with whether a key is
  stored) / 尚未保存. 保存 keeps the dialog open (button becomes 关闭); reopening shows the same. The Prompt API row on 总设置 says
  "… · 已保存". The test text and the failure hints were rewritten.
- **Generation errors say why.** New codes `HAIRUIBO_PRM_E_0014…0019` (key refused, model unavailable, address, balance,
  unreachable, unusable reply) with Chinese messages; the gateway classifies, the Director bridge keeps the provider's
  reason through the Core's wrapping, and the prompt store shows it instead of one fixed sentence. Remote text is never
  forwarded.

## Verified against the real service (the user's key, the built app, isolated user data)

| Check                                                              | Result                                                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Full call address pasted into the dialog                           | stored and shown as `https://modelservice.jdcloud.com/v1`                                                          |
| 保存 only                                                          | 保存状态 已保存 · 21:16:13; key field cleared; 连接状态 未测试                                                     |
| 生成提示词 right after saving, never tested                        | enabled (was disabled before the fix)                                                                              |
| Reopen the dialog                                                  | 已保存, address, model, "已保存（留空则保持不变）"                                                                 |
| 测试连接                                                           | **模型不可用** — "接口已连通，但它当前不提供这个模型…" (key accepted; not "API Key 无效", not 网络异常 / 地址错误) |
| 生成提示词                                                         | reaches the service; red hint: "提示词服务当前不提供所选模型（…模型尚未开放），请在“调用 API”里检查"               |
| Wrong key / unknown model / wrong path (real service, real tester) | API Key 无效 / 模型不可用 / API 地址错误                                                                           |

## The one item that cannot be completed — and why

**A successful generation through `DeepSeek-V4.1-Flash-1017` could not be demonstrated.** For this key the service answers the
required model with HTTP 403 `PERMISSION_DENIED`, "模型服务为预览状态，暂未开放" (re-checked directly at the end of the run). The
key itself is valid (a wrong key gets a different answer, HTTP 400 "异常apikey"). That is a state of the JoyMaaS account / model, not
something this application can change, and no other model was substituted. The moment JoyMaaS opens the model for the key, the
same saved configuration generates — nothing in the app has to change; the app now says exactly this instead of "请稍后重试".
Success of the generation path itself is covered by the gateway tests against a real local HTTP server.

## Tests

Node ABI. `apps/desktop` 259 files / 2650 tests; `@hairuibo/database` 1729; `@hairuibo/prompt-engine` 77; `@hairuibo/ipc-contracts` 74;
`@hairuibo/error-codes` 10 — all pass. Typecheck of those five packages, ESLint and Prettier on every touched file: clean.
New / changed tests: the tester (JoyMaaS fallback, each classification, full call address, missing model, 200 that is not a
chat reply), the Base-URL normalization, `findUsableByProviderId`, the credential reader (PENDING readable, INVALID / EXPIRED
refused), the planning transport, the gateway (each refusal → its code, sanitized failures, a never-tested key), the Director
bridge (the Core's wrapping), the prompt store (each reason shown, the generic line kept for other failures), the settings
page (save status, kept open, reopened, test failure does not undo the save), the native G-03 test (a saved key is offered;
a rejected one is withdrawn), the message map. Old tests changed on purpose: the G-03 "offered only once verified" test,
"save closes the dialog", "the reader refuses PENDING", the old "reports no list as reachable".
Not run: the Electron smokes of older milestones and the multi-package regression outside the five packages above.
