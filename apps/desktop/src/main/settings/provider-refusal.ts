/**
 * What an OpenAI-compatible service meant by a refusal to a chat-completions call.
 *
 * One classifier for the connection test and for prompt generation, so both tell the user the same
 * thing. The remote text is only matched against keywords; it is never stored, shown or logged.
 *
 * Real JoyMaaS (modelservice.jdcloud.com) behaviour this encodes:
 *   - wrong key            → HTTP 400 "异常apikey"
 *   - key may not use model → HTTP 400 "该key不允许访问该模型"
 *   - model not open yet   → HTTP 403 PERMISSION_DENIED "模型服务为预览状态，暂未开放"
 *   - unknown path / body  → HTTP 404, or HTTP 400 "参数解析失败"
 */

export type ProviderRefusal =
  | 'AUTH_REJECTED'
  | 'MODEL_UNAVAILABLE'
  | 'QUOTA_EXCEEDED'
  | 'PERMISSION_DENIED'
  | 'ENDPOINT_INVALID'
  | 'UNREACHABLE';

/** The service says the key is wrong. */
const KEY_REJECTED =
  /api[\s_-]?key|apikey|unauthori[sz]ed|authentication|invalid[\s_-]?token|密钥|令牌/i;
/** The service says this key may not use this model, or the model is not open / does not exist. */
const MODEL_NAMED =
  /模型|(?:unknown|invalid|unsupported|no such)[\s_-]*model|model[\s_-]*(?:not[\s_-]*found|does not exist|is not (?:open|available|supported)|not (?:open|available|supported))/i;
const MODEL_REFUSED = new RegExp(
  `${MODEL_NAMED.source}|预览|暂未开放|未开放|不允许访问|not[\\s_-]?found|does not exist|not (?:open|available|supported)`,
  'i',
);
/** The service says the balance / quota / rate is exhausted. */
const QUOTA_EXHAUSTED = /quota|balance|insufficient|arrear|余额|欠费|配额|限流|rate[\s_-]?limit/i;

/** Classify a non-2xx reply (`text` is its body, possibly empty). */
export function classifyProviderRefusal(status: number, text: string | null): ProviderRefusal {
  if (status >= 500) return 'UNREACHABLE';
  if (status === 401) return 'AUTH_REJECTED';
  if (status === 402 || status === 429) return 'QUOTA_EXCEEDED';
  const said = text ?? '';
  // A bare "not found" on a 404 is a wrong path, not a missing model; only name-the-model counts.
  const modelRefused = status === 404 ? MODEL_NAMED.test(said) : MODEL_REFUSED.test(said);
  if (QUOTA_EXHAUSTED.test(said) && !modelRefused) return 'QUOTA_EXCEEDED';
  if (KEY_REJECTED.test(said) && !modelRefused) return 'AUTH_REJECTED';
  if (modelRefused) return 'MODEL_UNAVAILABLE';
  if (status === 403) return 'PERMISSION_DENIED';
  return 'ENDPOINT_INVALID';
}
