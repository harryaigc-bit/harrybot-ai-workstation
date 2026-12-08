export type ProviderRefusal =
  | 'AUTH_REJECTED'
  | 'MODEL_UNAVAILABLE'
  | 'QUOTA_EXCEEDED'
  | 'PERMISSION_DENIED'
  | 'ENDPOINT_INVALID'
  | 'UNREACHABLE';
const KEY_REJECTED =
  /api[\s_-]?key|apikey|unauthori[sz]ed|authentication|invalid[\s_-]?token|密钥|令牌/i;
const MODEL_NAMED =
  /模型|(?:unknown|invalid|unsupported|no such)[\s_-]*model|model[\s_-]*(?:not[\s_-]*found|does not exist|is not (?:open|available|supported)|not (?:open|available|supported))/i;
const MODEL_REFUSED = new RegExp(
  `${MODEL_NAMED.source}|预览|暂未开放|未开放|不允许访问|not[\\s_-]?found|does not exist|not (?:open|available|supported)`,
  'i',
);
const QUOTA_EXHAUSTED = /quota|balance|insufficient|arrear|余额|欠费|配额|限流|rate[\s_-]?limit/i;
export function classifyProviderRefusal(status: number, text: string | null): ProviderRefusal {
  if (status >= 500) return 'UNREACHABLE';
  if (status === 401) return 'AUTH_REJECTED';
  if (status === 402 || status === 429) return 'QUOTA_EXCEEDED';
  const said = text ?? '';
  const modelRefused = status === 404 ? MODEL_NAMED.test(said) : MODEL_REFUSED.test(said);
  if (QUOTA_EXHAUSTED.test(said) && !modelRefused) return 'QUOTA_EXCEEDED';
  if (KEY_REJECTED.test(said) && !modelRefused) return 'AUTH_REJECTED';
  if (modelRefused) return 'MODEL_UNAVAILABLE';
  if (status === 403) return 'PERMISSION_DENIED';
  return 'ENDPOINT_INVALID';
}
