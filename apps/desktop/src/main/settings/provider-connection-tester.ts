/**
 * Provider connection test — Pre-M14 G-03, reworked for services without a model list.
 *
 * A user-initiated check of an OpenAI-compatible endpoint in two steps:
 *   1. `GET <base>/models` — free, and used when the service offers it;
 *   2. when the service does not offer a model list (404 / 405 / 400 / an HTML or non-list reply —
 *      JoyMaaS documents chat completions only), one minimal `POST <base>/chat/completions` with
 *      the configured model and `max_tokens: 1`. That is the endpoint the service really offers,
 *      so it proves the address, the key and the model together.
 * It never follows redirects, bounds the wait and the response size, and never forwards remote
 * text (error bodies are only matched against keywords). The key is sent only to the address the
 * user configured (https, or http on this machine for a LOCAL provider).
 *
 * Provider types without a documented probe are reported as UNSUPPORTED_PROTOCOL instead of
 * pretending to be connected.
 */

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

/** The ids of an OpenAI-style model list, or null when the reply is not a model list. */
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

/** Does a chat-completions reply look like one (so a 200 from some other page is not "connected")? */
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
    // Step 1 — the model list, when the service has one.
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
    // Anything else (404, 405, 400, 403, a page that is not a model list): the service does not
    // offer a model list. Do not fail on an endpoint it never promised — probe chat completions.

    // Step 2 — one minimal chat call with the configured model.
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
    // JoyMaaS reports a wrong key as HTTP 400 "异常apikey"; a key that may not use the model, or a
    // model that is not open yet (HTTP 403 "预览状态，暂未开放"), is the model's problem, not the key's.
    if (refusal === 'AUTH_REJECTED') return result('AUTH_INVALID');
    if (refusal === 'MODEL_UNAVAILABLE') return result('MODEL_UNAVAILABLE');
    if (refusal === 'QUOTA_EXCEEDED') return result('QUOTA_EXCEEDED');
    if (refusal === 'PERMISSION_DENIED') return result('PERMISSION_DENIED');
    if (refusal === 'UNREACHABLE') return result('NETWORK_ERROR');
    return result('URL_INVALID');
  } catch {
    // DNS, refused, timeout, redirect, TLS: one honest category, no raw text.
    return result('NETWORK_ERROR');
  }
}
