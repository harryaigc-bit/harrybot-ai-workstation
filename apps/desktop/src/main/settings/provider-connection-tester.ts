import {
  PROMPT_PROTOCOL_PROVIDER_TYPES,
  normalizeCompatibleApiBaseUrl,
  type ConnectionTestContext,
  type ConnectionTestResult,
} from '@hairuibo/database';
import { classifyProviderRefusal } from './provider-refusal';
export type FetchLike = (
  input: string,
  init: {
    method: 'GET' | 'POST';
    redirect: 'error';
    signal: AbortSignal;
    headers: Record<string, string>;
    body?: string;
  },
) => Promise<{
  status: number;
  ok: boolean;
  body: ReadableStream<Uint8Array> | null;
}>;
const MAX_BODY_BYTES = 1_000_000;
const MAX_REPORTED_MODELS = 1000;
async function readBounded(body: ReadableStream<Uint8Array> | null): Promise<string | null> {
  if (body === null) return null;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
function modelIdsOf(text: string | null): string[] | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const data = (parsed as { data?: unknown }).data;
    if (!Array.isArray(data)) return null;
    return data
      .map((item) =>
        typeof item === 'object' && item !== null ? (item as { id?: unknown }).id : null,
      )
      .filter((id): id is string => typeof id === 'string')
      .slice(0, MAX_REPORTED_MODELS);
  } catch {
    return null;
  }
}
function isChatReply(text: string | null): boolean {
  if (text === null) return false;
  try {
    const parsed: unknown = JSON.parse(text);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray((parsed as { choices?: unknown }).choices)
    );
  } catch {
    return false;
  }
}
export async function testProviderConnection(
  context: ConnectionTestContext,
  options: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<ConnectionTestResult> {
  const result = (
    status: ConnectionTestResult['status'],
    count: number | null = null,
  ): ConnectionTestResult => ({ status, reportedModelCount: count });
  if (!(PROMPT_PROTOCOL_PROVIDER_TYPES as readonly string[]).includes(context.providerType)) {
    return result('UNSUPPORTED_PROTOCOL');
  }
  let base: string;
  try {
    base = normalizeCompatibleApiBaseUrl(context.baseUrl, context.providerMode, context.purpose);
  } catch {
    return result('URL_INVALID');
  }
  if (context.credentialRequired && (context.secret === null || context.secret.length === 0)) {
    return result('NO_CREDENTIAL');
  }
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 15_000;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (context.secret !== null) headers['Authorization'] = `Bearer ${context.secret}`;
  try {
    const listing = await fetchImpl(`${base}/models`, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers,
    });
    if (listing.status === 401) return result('AUTH_INVALID');
    if (listing.status === 402 || listing.status === 429) return result('QUOTA_EXCEEDED');
    if (listing.status >= 500) return result('NETWORK_ERROR');
    if (listing.ok) {
      const ids = modelIdsOf(await readBounded(listing.body));
      if (ids !== null) {
        if (
          context.testedModelId !== null &&
          ids.length > 0 &&
          !ids.includes(context.testedModelId)
        ) {
          return result('MODEL_UNAVAILABLE', ids.length);
        }
        return result('CONNECTED', ids.length);
      }
    }
    if (context.testedModelId === null) return result('MODEL_UNAVAILABLE');
    const probe = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: context.testedModelId,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
        stream: false,
      }),
    });
    const text = await readBounded(probe.body);
    if (probe.ok) return isChatReply(text) ? result('CONNECTED') : result('URL_INVALID');
    const refusal = classifyProviderRefusal(probe.status, text);
    if (refusal === 'AUTH_REJECTED') return result('AUTH_INVALID');
    if (refusal === 'MODEL_UNAVAILABLE') return result('MODEL_UNAVAILABLE');
    if (refusal === 'QUOTA_EXCEEDED') return result('QUOTA_EXCEEDED');
    if (refusal === 'PERMISSION_DENIED') return result('PERMISSION_DENIED');
    if (refusal === 'UNREACHABLE') return result('NETWORK_ERROR');
    return result('URL_INVALID');
  } catch {
    return result('NETWORK_ERROR');
  }
}
