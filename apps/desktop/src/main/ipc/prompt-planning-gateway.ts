import type { AIProviderProfile, AIModelProfile, CredentialReference } from '@hairuibo/database';
import { setTimeout as wait } from 'node:timers/promises';
import { isCloudProviderHost, requiresPublicProviderHost, type AICapabilityGateway, type AIModelCapability } from '@hairuibo/shared-types';
import type { PromptModelRequest } from '@prompt-skills/h3-prompt-director';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { HairuiboErrorCode } from '@hairuibo/error-codes';
import { classifyProviderRefusal, type ProviderRefusal } from '../settings/provider-refusal';
import { PromptChatStreamError, readPromptChatStream } from './prompt-chat-stream';

export function supportsPromptProtocol(provider: AIProviderProfile): boolean {
  return ['OPENAI', 'OPENAI_COMPATIBLE', 'LM_STUDIO'].includes(provider.providerType.toUpperCase());
}
function failure(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE,
    'Planning provider could not complete the request.',
  );
}
/** Looked up at call time (the error-code registry is not needed until a provider refuses). */
function refusalCode(refusal: ProviderRefusal): HairuiboErrorCode {
  switch (refusal) {
    case 'AUTH_REJECTED':
      return PROMPT_ERROR_CODES.PROMPT_PROVIDER_AUTH_REJECTED;
    case 'MODEL_UNAVAILABLE':
    case 'PERMISSION_DENIED':
      return PROMPT_ERROR_CODES.PROMPT_PROVIDER_MODEL_UNAVAILABLE;
    case 'QUOTA_EXCEEDED':
      return PROMPT_ERROR_CODES.PROMPT_PROVIDER_QUOTA_EXCEEDED;
    case 'ENDPOINT_INVALID':
      return PROMPT_ERROR_CODES.PROMPT_PROVIDER_ENDPOINT_INVALID;
    case 'UNREACHABLE':
      return PROMPT_ERROR_CODES.PROMPT_PROVIDER_UNREACHABLE;
  }
}
/** The service refused or could not be reached: a specific, safe code (never the remote text). */
function refuse(refusal: ProviderRefusal): never {
  throw new HairuiboError(refusalCode(refusal), 'Planning provider refused the request.');
}
function badReply(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_BAD_REPLY,
    'Planning provider returned an unusable reply.',
  );
}
/** Reasoning models and large batches can be slow; allow up to 20 min while user can cancel any time. */
const CALL_TIMEOUT_MS = 1_200_000;
const JOYMAAS_HOSTS: ReadonlySet<string> = new Set(['modelservice.jdcloud.com']);
/** A reset may leave a partial generation: replay this text-only call at most once. */
const RESET_CAUSES: ReadonlySet<string> = new Set(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET']);
/** No HTTP answer exists yet: allow a fresh connection after a temporary connect/DNS failure. */
const PRECONNECT_CAUSES: ReadonlySet<string> = new Set(['UND_ERR_CONNECT_TIMEOUT', 'EAI_AGAIN']);
const MAX_NETWORK_RETRIES = 2;
const CHROMIUM_CAUSES: Readonly<Record<string, string>> = {
  ERR_CONNECTION_RESET: 'ECONNRESET',
  ERR_CONNECTION_CLOSED: 'UND_ERR_SOCKET',
  ERR_EMPTY_RESPONSE: 'UND_ERR_SOCKET',
  ERR_CONNECTION_TIMED_OUT: 'UND_ERR_CONNECT_TIMEOUT',
  ERR_NAME_NOT_RESOLVED: 'ENOTFOUND',
  ERR_CONNECTION_REFUSED: 'ECONNREFUSED',
  ERR_PROXY_CONNECTION_FAILED: 'ERR_PROXY_CONNECTION_FAILED',
};
/** What each network error code means, in words; only these fixed phrases are ever shown. */
const CAUSE_TEXT: Readonly<Record<string, string>> = {
  ECONNRESET: '连接被对方中断',
  EPIPE: '连接被对方中断',
  UND_ERR_SOCKET: '连接被对方中断',
  ECONNREFUSED: '连接被拒绝',
  ENOTFOUND: '域名解析失败',
  EAI_AGAIN: '域名解析失败',
  ETIMEDOUT: '连接超时',
  UND_ERR_CONNECT_TIMEOUT: '连接超时',
  ERR_PROXY_CONNECTION_FAILED: '代理连接失败',
  CERT_HAS_EXPIRED: '证书校验失败',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: '证书校验失败',
  DEPTH_ZERO_SELF_SIGNED_CERT: '证书校验失败',
};
interface CallSite {
  readonly host: string;
  readonly call: number;
  readonly step: string;
}
/** The network error code of a failed fetch (`error.cause.code`), only when it looks like one. */
function causeCodeOf(error: unknown): string {
  const cause = record(error) ? error['cause'] : undefined;
  const code = record(cause) ? cause['code'] : undefined;
  if (typeof code === 'string' && /^[A-Z0-9_]{3,40}$/.test(code)) return code;
  // Electron net.fetch reports fixed Chromium identifiers instead of Node's error.cause.code.
  const chromium =
    error instanceof Error ? /^net::(ERR_[A-Z_]+)$/.exec(error.message)?.[1] : undefined;
  return chromium ? (CHROMIUM_CAUSES[chromium] ?? '') : '';
}
/** Which Director step a call belongs to: the first one reads the request, the rest build the plan. */
function stepLabel(request: PromptModelRequest): string {
  const stage = request.metadata?.['stage'];
  return stage === 'semantic_envelope'
    ? '理解创作需求'
    : stage === 'segmentation'
      ? '规划总时长与分段'
      : '生成提示词方案';
}
function timedOut(where: CallSite, seconds: number): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_TIMEOUT,
    `提示词服务（${where.host}）在 ${seconds} 秒内没有返回结果，发生在第 ${where.call} 次模型调用（${where.step}）。` +
      '模型可能在深度思考、响应很慢；可以换一个模型，或稍后重试。',
  );
}
function serverFailed(where: CallSite, status: number): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_UNREACHABLE,
    `提示词服务（${where.host}）自己出错了（HTTP ${status}），发生在第 ${where.call} 次模型调用（${where.step}）。` +
      '这是服务端的问题，请稍后重试或换一个模型。',
  );
}
function transportFailed(
  where: CallSite,
  seconds: number,
  causeCode: string,
  retries: number,
): never {
  const cause = CAUSE_TEXT[causeCode] ?? '网络错误';
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_UNREACHABLE,
    `连不上提示词服务（${where.host}）：${cause}${causeCode ? `（${causeCode}）` : ''}。` +
      `发生在第 ${where.call} 次模型调用（${where.step}），已等待 ${seconds} 秒${retries ? `，已自动重试 ${retries} 次` : ''}。` +
      '请检查网络或代理后重试。',
  );
}
/** One short Chinese line for the call log: what the service or the network did (fixed text only). */
function shortCause(error: unknown): string {
  if (!(error instanceof HairuiboError)) return '没有完成';
  if (/[\u4e00-\u9fff]/.test(error.message)) return error.message;
  switch (error.code) {
    case PROMPT_ERROR_CODES.PROMPT_PROVIDER_AUTH_REJECTED:
      return '服务拒绝了 API Key';
    case PROMPT_ERROR_CODES.PROMPT_PROVIDER_MODEL_UNAVAILABLE:
      return '服务不提供所选模型';
    case PROMPT_ERROR_CODES.PROMPT_PROVIDER_ENDPOINT_INVALID:
      return '服务没有接受这次请求';
    case PROMPT_ERROR_CODES.PROMPT_PROVIDER_QUOTA_EXCEEDED:
      return '余额或配额不足';
    case PROMPT_ERROR_CODES.PROMPT_PROVIDER_BAD_REPLY:
      return '返回的内容无法使用';
    default:
      return '没有完成';
  }
}
/** Read at most `limit` bytes of a body; null when it is missing or larger. */
async function readBounded(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<string | null> {
  if (body === null) return null;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}
/**
 * What an OpenAI-compatible model put in `content`, ready for the Director. Thinking models may put
 * their reasoning inline as a leading `<think>…</think>` (the JoyMaaS docs show it): that is removed,
 * nothing else is touched. (Markdown code fences around JSON are handled by the Director Core.)
 */
export function normalizeModelText(content: string): string {
  const lead = content.trimStart();
  if (!lead.toLowerCase().startsWith('<think>')) return content;
  const end = lead.toLowerCase().indexOf('</think>');
  return end < 0 ? content : lead.slice(end + '</think>'.length).trimStart();
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function endpoint(provider: AIProviderProfile): URL {
  if (!provider.baseUrl || !supportsPromptProtocol(provider))
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'Planning provider protocol or endpoint is unavailable.',
    );
  let url: URL;
  try {
    url = new URL(provider.baseUrl);
  } catch {
    return failure();
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (requiresPublicProviderHost(provider.providerMode) && !isCloudProviderHost(url.hostname)) ||
    (provider.providerMode === 'LOCAL' && !loopback) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(provider.providerMode === 'LOCAL' && loopback && url.protocol === 'http:'))
  )
    return failure();
  const path = url.pathname.replace(/\/$/, '');
  url.pathname = path.endsWith('/chat/completions') ? path : `${path || '/v1'}/chat/completions`;
  return url;
}

/** One implementation of the existing canonical gateway, with an explicit supported protocol. */
export function createPromptPlanningGateway(source: {
  provider: AIProviderProfile;
  model: AIModelProfile;
  credential: CredentialReference | null;
  secret: () => Promise<string | null>;
  signal: AbortSignal;
  /** Total time one model call may take (tests shorten it). */
  timeoutMs?: number;
  /** Desktop injects Electron's system-proxy-aware transport; Node fixtures use their local HTTP server. */
  fetchImpl?: (url: URL, init: RequestInit) => Promise<Response>;
  /** Progress of each model call, for the call log of the result page. */
  onEvent?: (event: { level: 'info' | 'ok' | 'error'; text: string }) => void;
}): AICapabilityGateway {
  const { provider, model, signal } = source;
  const emit = (level: 'info' | 'ok' | 'error', text: string): void =>
    source.onEvent?.({ level, text });
  const url = endpoint(provider);
  let calls = 0;
  const capabilities: AIModelCapability[] = [
    'TEXT_GENERATION',
    'STRUCTURED_OUTPUT',
    'VISION_IMAGE',
  ];
  const run: AICapabilityGateway['executeTask'] = async (taskType, task) => {
    if (
      taskType !== 'PROMPT_GENERATION' ||
      task.data['modelProfileId'] !== model.id ||
      task.data['providerProfileId'] !== provider.id
    )
      failure();
    const raw = task.data['request'];
    if (
      !record(raw) ||
      typeof raw['systemPrompt'] !== 'string' ||
      typeof raw['prompt'] !== 'string' ||
      !['text', 'json'].includes(String(raw['responseFormat']))
    )
      failure();
    const request = raw as unknown as PromptModelRequest;
    const content: Record<string, unknown>[] = [{ type: 'text', text: request.prompt }];
    for (const attachment of request.attachments ?? []) {
      if (attachment.kind !== 'image' || !attachment.mimeType.startsWith('image/'))
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
          'This planning protocol does not support the selected media kind.',
        );
      const image =
        attachment.url ??
        (attachment.data?.startsWith('data:')
          ? attachment.data
          : `data:${attachment.mimeType};base64,${attachment.data ?? ''}`);
      if (!(
        image.startsWith('https://') || image.startsWith(`data:${attachment.mimeType};base64,`)
      ))
        failure();
      content.push({ type: 'image_url', image_url: { url: image } });
    }
    const body: Record<string, unknown> = {
      model: model.modelId,
      messages: [
        // Some services (Kimi on JoyMaaS) refuse an empty system message; omit it instead.
        ...(request.systemPrompt.trim() === ''
          ? []
          : [{ role: 'system', content: request.systemPrompt }]),
        { role: 'user', content: request.attachments?.length ? content : request.prompt },
      ],
      stream: JOYMAAS_HOSTS.has(url.hostname),
    };
    if (request.responseFormat === 'json') body['response_format'] = { type: 'json_object' };
    // JoyMaaS documents `thinking` (enabled | disabled). Some of its models (DeepSeek-V4-Pro-0813)
    // reason by default: measured on the real service the Director's plan call took 162 s with
    // 7.5k hidden reasoning tokens and 65 s without. Planning JSON does not need the hidden reasoning.
    if (JOYMAAS_HOSTS.has(url.hostname)) body['thinking'] = { type: 'disabled' };
    const max = request.generation?.maxOutputTokens;
    if (max !== undefined && max !== null)
      body[
        provider.providerType.toUpperCase() === 'OPENAI' ? 'max_completion_tokens' : 'max_tokens'
      ] = max;
    if (request.generation?.temperature?.mode === 'fixed')
      body['temperature'] = request.generation.temperature.value;
    if (request.generation?.reasoning)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
        'This planning protocol has no declared reasoning control mapping.',
      );
    const json = JSON.stringify(body);
    if (Buffer.byteLength(json) > 64 * 1024 * 1024) failure();
    const secret = await source.secret();
    if (provider.providerMode !== 'LOCAL' && !secret)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_CREDENTIAL_UNAVAILABLE,
        'Planning credentials are unavailable.',
      );
    calls += 1;
    const where = { host: url.hostname, call: calls, step: stepLabel(request) };
    const started = Date.now();
    emit(
      'info',
      `第 ${where.call} 次模型调用 · ${where.step}：已发送（${Math.max(1, Math.round(json.length / 1024))} KB），等待 ${model.modelId} 返回…`,
    );
    const limit = AbortSignal.timeout(source.timeoutMs ?? CALL_TIMEOUT_MS);
    const combined = AbortSignal.any([signal, limit]);
    let retries = 0;
    let resetRetried = false;
    /** A user cancel is not a service fault; the time limit and the network each have their own report. */
    const failed = (error: unknown): never => {
      if (signal.aborted) return failure();
      const seconds = Math.round((Date.now() - started) / 1000);
      if (limit.aborted) return timedOut(where, seconds);
      return transportFailed(where, seconds, causeCodeOf(error), retries);
    };
    const recover = async (error: unknown, partial = false): Promise<boolean> => {
      const cause = causeCodeOf(error);
      // Text generation can be replayed once after a reset. Keep the SAME limit for headers and body.
      const retryable = PRECONNECT_CAUSES.has(cause) || (!resetRetried && RESET_CAUSES.has(cause));
      if (combined.aborted || retries >= MAX_NETWORK_RETRIES || !retryable) return false;
      retries += 1;
      if (RESET_CAUSES.has(cause)) resetRetried = true;
      const delayMs = 500 * 2 ** (retries - 1);
      emit(
        'info',
        `第 ${where.call} 次 · ${partial ? '接收中断，丢弃未完成内容；' : ''}${CAUSE_TEXT[cause]}，等待 ${delayMs / 1000} 秒后自动重试 ${retries} 次`,
      );
      try {
        await wait(delayMs, undefined, { signal: combined });
      } catch (error) {
        return failed(error);
      }
      return true;
    };
    for (;;) {
      let response: Response;
      try {
        response = await (source.fetchImpl ?? fetch)(url, {
          method: 'POST',
          redirect: 'error',
          signal: combined,
          headers: {
            'Content-Type': 'application/json',
            ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
          },
          body: json,
        });
      } catch (error) {
        if (await recover(error)) continue;
        return failed(error);
      }
      if (!response.ok) {
        // The body is only matched against keywords; it is never kept, shown or logged.
        const said = await readBounded(response.body, 64 * 1024).catch(() => null);
        const refusal = classifyProviderRefusal(response.status, said);
        if (refusal === 'UNREACHABLE') return serverFailed(where, response.status);
        return refuse(refusal);
      }
      try {
        let content: string, usage: unknown;
        if (response.headers.get('content-type')?.includes('text/event-stream')) {
          emit('info', `第 ${where.call} 次 · 已开始接收${where.step}数据，等待完整结果…`);
          const result = await readPromptChatStream(response.body);
          content = result.text;
          usage = result.tokens;
        } else {
          const text = await readBounded(response.body, 4 * 1024 * 1024);
          if (text === null) return badReply();
          if (secret && text.includes(secret)) failure();
          const value: unknown = JSON.parse(text);
          if (
            !record(value) ||
            !Array.isArray(value['choices']) ||
            !record(value['choices'][0]) ||
            !record(value['choices'][0]['message']) ||
            typeof value['choices'][0]['message']['content'] !== 'string'
          )
            return badReply();
          content = value['choices'][0]['message']['content'];
          usage = record(value['usage']) ? value['usage']['completion_tokens'] : undefined;
        }
        if (secret && content.includes(secret)) failure();
        emit(
          'ok',
          `第 ${where.call} 次 · ${where.step}已返回（用时 ${Math.round((Date.now() - started) / 1000)} 秒${typeof usage === 'number' ? `，输出 ${usage} tokens` : ''}）`,
        );
        return {
          warnings: [],
          providerTraceId: null,
          modelProfileId: model.id,
          providerMetadata: null,
          data: {
            response: { text: normalizeModelText(content) },
          },
        };
      } catch (error) {
        if (error instanceof HairuiboError) throw error;
        if (error instanceof PromptChatStreamError) {
          const reason = {
            FORMAT: '流式数据格式不符合要求',
            INCOMPLETE: '流式结果缺少完整结束标记或正文',
            WIRE_LIMIT: '流式传输数据超过 64 MiB 上限',
            CONTENT_LIMIT: '模型正文超过 4 MiB 上限',
            FRAME_LIMIT: '单条流式数据超过 1 MiB 上限',
          }[error.rule];
          throw new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_PROVIDER_BAD_REPLY,
            `第 ${where.call} 次模型调用（${where.step}）接收结果失败：${reason}（SSE_${error.rule}）。请重试。`,
          );
        }
        // The answer started but was cut off (time limit, reset): that is not an "unusable reply".
        if (combined.aborted || causeCodeOf(error)) {
          if (await recover(error, true)) continue;
          return failed(error);
        }
        return badReply();
      }
    }
  };
  return {
    name: 'workstation-openai-compatible-planning',
    capabilities,
    async executeTask(taskType, task) {
      const before = calls;
      const started = Date.now();
      try {
        return await run(taskType, task);
      } catch (error) {
        if (calls > before)
          emit(
            'error',
            `第 ${calls} 次 · 未成功（用时 ${Math.round((Date.now() - started) / 1000)} 秒）：${shortCause(error)}`,
          );
        throw error;
      }
    },
  };
}
