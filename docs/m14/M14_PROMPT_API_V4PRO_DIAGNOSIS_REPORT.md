# M14 — Prompt API with DeepSeek-V4-Pro-0813: API channel or code?

Branch `integration/m14`. Not pushed, not merged to `main`, not tagged. Real user data untouched (isolated runtime only). The
user's API key was used for verification only (environment variable; in no file, commit or log; the isolated credential store is
empty again).

## Verdict

**The fault was in the app's code, not in JoyMaaS, the key or the model's entitlement.** Two app-side faults, one hidden behind the
other, plus a wrong error message that hid both. All fixed; `DeepSeek-V4-Pro-0813` now generates end to end with the user's exact
request ("一个小男孩和狗在沙滩上玩耍，720p，16：9") — three consecutive real runs in the built app (114 s, 162 s, 145 s), no red hint,
a new prompt each time.

## 1. What the passing connection test proves

Real tester code, real service (logging wrapper, scratch test): `GET /v1/models` → **404** (1.6 s); then the fallback 1-token
`POST /v1/chat/completions` → **200** (2.6 s), backend model `deepseek-v4-pro-ga-260813` → 已连接. So the key, the address and the
model name are good. The reported discrepancy does not exist: the earlier probe never tested `DeepSeek-V4-Pro-0813`. It tested
`DeepSeek-V4-Pro` (HTTP 400 "该key不允许访问该模型", re-checked now) and the other names from the docs' announcement page; the `-0813`
name is not in that page. The service also accepts the lower-case spelling.

## 2. Failing generation call vs the probe vs a working call

|                                                      | what is sent                                                                       | result on `DeepSeek-V4-Pro-0813`                                                                      |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| connection probe                                     | `model`, one user message, `max_tokens: 1`                                         | 200 in 2.6 s                                                                                          |
| Joy Agent style (handoff)                            | `model`, short message, `max_tokens: 32`, `thinking: disabled`                     | 200, "OK", 1.4 s, no reasoning                                                                        |
| app generation, call 1 (read the request)            | `model`, one 9.6 KB user message, `stream: false` (no `max_tokens`, no `thinking`) | 200 in 67–71 s, ~4.2k hidden reasoning tokens                                                         |
| app generation, call 2 (build the plan), as captured | `model`, one 8.4 KB user message, `stream: false`                                  | **162 s** (7,497 reasoning tokens, 11.4k completion tokens) on a plain Node replay with no time limit |
| the same call 2 with `thinking: disabled`            | + `thinking: {type: "disabled"}`                                                   | **65 s**, 0 reasoning tokens                                                                          |

`DeepSeek-V4-Pro-0813` reasons by default. The Director makes several sequential model calls; the app gave each call a fixed
120 s. Call 2 needs about 160 s with reasoning on, so the app gave up: `TimeoutError` at exactly 120.007 s (gateway timing log).
In another run call 2 died after 13 s with `fetch failed: ECONNRESET` (a transient reset of the connection by the other side; the
app had no retry). Joy Agent does not hit this because its requests are short and it can disable thinking.

## 3. The faults and the fixes

1. **App code — gateway** (`prompt-planning-gateway.ts`): a hard 120 s limit for a reasoning model. Now: a 600 s ceiling (the user
   can cancel at any time), JoyMaaS's documented `thinking: {type: "disabled"}` sent to `modelservice.jdcloud.com` only (accepted by
   all 11 models open for this key, checked on the real service; 162 s → 65 s per call), and one automatic retry when the other
   side resets the connection before answering.
2. **App code — Director envelope step** (`semantic-envelope-guidance.ts`): once the network was fixed, the Director's sealed rule
   PK03 blocked the result. The validator's rule CM-15 requires every `ambiguity.fields` entry to be a real envelope field name;
   V4-Pro wrote free text there ("age_of_boy", "dog_breed"). The host guidance now says so (V3-0324 had happened to leave the list
   empty).
3. **Error mapping:** every network error used to read "连不上提示词服务，请检查网络或代理后重试". Now the page says what happened,
   with fixed text and whitelisted tokens only (never the remote text):
   - timeout (`PRM_E_0020`): "提示词服务（host）在 N 秒内没有返回结果，发生在第 n 次模型调用（理解创作需求 / 生成提示词方案）。模型可能在深度思考……";
   - network (`PRM_E_0018`): host, cause ("连接被对方中断（ECONNRESET）", "域名解析失败", "证书校验失败" …), which call and step, seconds waited, whether the
     one retry was used; an HTTP 5xx is reported as "提示词服务自己出错了（HTTP 502）", not as a network problem;
   - Director rejection (`PRM_E_0021`, new): which check failed — "安全检查没有通过（SAFETY_BLOCK，规则 PK03-STRUCTURAL）", "不符合导演引擎要求的格式（SCHEMA_FAILURE）",
     "没有返回导演引擎能解析的内容（PARSE_REQUIRED）".
     Also: a response cut off by the time limit or a reset is no longer reported as an "unusable reply".

## Observed side effects

- Generation takes about 2–3 minutes for this model (several model calls, ~60 s each even with thinking off). Cancel works throughout.
- With the same fixes `Kimi-K2.6` (open for this key) generates too (185 s); earlier it failed in the Director.
- Thinking is switched off for JoyMaaS planning calls (one constant, `JOYMAAS_HOSTS`, in the gateway). If deep thinking is wanted for
  planning, remove it and expect ~3× longer calls.

## Tests

Node ABI. `apps/desktop` 260 files / 2676 tests, `@hairuibo/prompt-engine` 88, `@hairuibo/ipc-contracts` 74, `@hairuibo/error-codes` 10 — all
pass; typecheck of those packages, ESLint, Prettier clean. New: gateway (timeout names host / step / seconds, one retry on reset,
persistent reset reported with cause and retry, 5xx not shown as a network problem and no remote text, call counter, `thinking` only to
JoyMaaS), bridge (each Director rejection in words, only whitelisted tokens, other errors keep the generic code), IPC transport (own
Chinese description passes for 0018 / 0020 / 0021, nothing else does), the guidance (`ambiguity.fields`), the store and message map.
Not run: the older Electron smokes; `@hairuibo/database` (not touched in this change).
