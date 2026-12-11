import { ExecutionFailureError, classifyOutputFile } from '@hairuibo/execution-domain';
import type { ExecutionFailureCode, RuntimeOutputDescriptor } from '@hairuibo/execution-domain';
import type { ComfyEndpoint } from '@hairuibo/workflow-domain';
import type { ComfyFetch } from './comfy-uploader';
export const REQUEST_TIMEOUT_MS = 15_000;
export const MAX_OUTPUT_BYTES = 1024 * 1024 * 1024;
const SAFE_NAME = /^[^/\\\0]{1,255}$/u;
const SAFE_SUBFOLDER = /^(?:[^/\\\0.][^/\\\0]{0,199}(?:\/[^/\\\0.][^/\\\0]{0,199})*)?$/u;
const MODEL_INPUTS = new Set([
  'ckpt_name',
  'unet_name',
  'vae_name',
  'lora_name',
  'clip_name',
  'clip_name1',
  'clip_name2',
  'model_name',
  'control_net_name',
  'upscale_model',
]);
type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export interface ComfyHistoryEntry {
  state: 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  detail: string | null;
  outputs: RuntimeOutputDescriptor[];
}
export interface ComfyQueueSnapshot {
  running: string[];
  pending: string[];
}
export function endpointUrl(baseUrl: string, relativePath: string): URL {
  if (/^https?:\/\//iu.test(relativePath)) return new URL(relativePath);
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return new URL(relativePath.replace(/^\/+/u, ''), base);
}
function timed(signal: AbortSignal, ms = REQUEST_TIMEOUT_MS): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(ms)]);
}
async function request(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  path: string,
  init: RequestInit,
  signal: AbortSignal,
  ms?: number,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetcher(endpointUrl(endpoint.baseUrl, path).toString(), {
      ...init,
      redirect: 'error',
      signal: timed(signal, ms),
    });
  } catch {
    if (signal.aborted) throw new ExecutionFailureError('INTERRUPTED', '请求已取消。');
    throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', `无法访问 ComfyUI：${path}`);
  }
  if (response.status === 401 || response.status === 403)
    throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', 'ComfyUI 拒绝访问。');
  return response;
}
class ComfyJsonLimitError extends Error {
  constructor() { super('ComfyUI JSON 响应超出 8 MiB 上限。'); }
}
async function readJson(response: Response, code: ExecutionFailureCode): Promise<unknown> {
  const limit = 8 * 1024 * 1024;
  const reader = response.body?.getReader();
  if (!reader) throw new ExecutionFailureError(code, 'ComfyUI 返回了无效数据。');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (Number(response.headers.get('content-length')) > limit) throw new ComfyJsonLimitError();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new ComfyJsonLimitError();
      chunks.push(value);
    }
    try { return JSON.parse(Buffer.concat(chunks, size).toString('utf8')) as unknown; }
    catch { throw new ExecutionFailureError(code, 'ComfyUI 返回了无效数据。'); }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally { reader.releaseLock(); }
}
export function classifyPromptRejection(body: unknown): {
  code: ExecutionFailureCode;
  detail: string;
} {
  const record = isRecord(body) ? body : {};
  const error = isRecord(record['error']) ? record['error'] : {};
  const message = typeof error['message'] === 'string' ? error['message'] : '';
  const type = typeof error['type'] === 'string' ? error['type'] : '';
  const nodeErrors = isRecord(record['node_errors']) ? record['node_errors'] : {};
  const details: string[] = [];
  let modelMissing = /does not exist/iu.test(message);
  for (const [nodeId, value] of Object.entries(nodeErrors)) {
    const node = isRecord(value) ? value : {};
    const errors = Array.isArray(node['errors']) ? node['errors'] : [];
    for (const item of errors) {
      if (!isRecord(item)) continue;
      const extra = isRecord(item['extra_info']) ? item['extra_info'] : {};
      const input = typeof extra['input_name'] === 'string' ? extra['input_name'] : '';
      if (item['type'] === 'value_not_in_list' && MODEL_INPUTS.has(input)) modelMissing = true;
      details.push(
        `#${nodeId} ${typeof node['class_type'] === 'string' ? node['class_type'] : ''} ${typeof item['message'] === 'string' ? item['message'] : ''} ${input}`.trim(),
      );
    }
  }
  const detail = [message, ...details].filter(Boolean).join('；').slice(0, 1000) || type;
  if (modelMissing) return { code: 'MODEL_MISSING', detail };
  if (type === 'prompt_no_outputs' || details.length) return { code: 'WORKFLOW_INVALID', detail };
  return { code: 'RUNTIME_REJECTED', detail: detail || 'ComfyUI 拒绝了提交。' };
}
export async function postPrompt(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  input: { output: Json; workflow: unknown; clientId: string; trackingId?: string },
  signal: AbortSignal,
): Promise<{ promptId: string }> {
  const response = await request(
    fetcher,
    endpoint,
    'api/prompt',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: input.output,
        client_id: input.clientId,
        extra_data: {
          extra_pnginfo: { workflow: input.workflow },
          ...(input.trackingId ? { hairuibo_video_job: input.trackingId } : {}),
        },
      }),
    },
    signal,
  );
  const body = await readJson(response, 'RUNTIME_REJECTED');
  if (!response.ok) {
    const rejection = classifyPromptRejection(body);
    throw new ExecutionFailureError(rejection.code, rejection.detail);
  }
  const promptId = isRecord(body) ? body['prompt_id'] : undefined;
  if (typeof promptId !== 'string' || !SAFE_NAME.test(promptId))
    throw new ExecutionFailureError('RUNTIME_REJECTED', 'ComfyUI 未返回执行编号。');
  return { promptId };
}
export async function findTrackedVideoPrompt(
  fetcher: ComfyFetch, endpoint: ComfyEndpoint, trackingId: string, signal: AbortSignal,
): Promise<string | null> {
  const read = async (path: string) => {
    const response = await request(fetcher, endpoint, path, { method: 'GET' }, signal);
    if (!response.ok) throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', 'ComfyUI 记录暂不可读。');
    return readJson(response, 'PROVIDER_UNAVAILABLE');
  };
  const matches = (row: unknown): string | null =>
    Array.isArray(row) && isRecord(row[3]) && row[3]['hairuibo_video_job'] === trackingId &&
    typeof row[1] === 'string' && SAFE_NAME.test(row[1]) ? row[1] : null;
  const queue = await read('api/queue').catch((error: unknown) => {
    if (error instanceof ComfyJsonLimitError) {
      throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', error.message);
    }
    throw error;
  });
  if (isRecord(queue)) {
    for (const key of ['queue_running', 'queue_pending']) {
      const rows = queue[key];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          const id = matches(row);
          if (id) return id;
        }
      }
    }
  }
  let history: unknown;
  try {
    history = await read('api/history?max_items=100');
  } catch (error) {
    if (!(error instanceof ComfyJsonLimitError)) throw error;
    try {
      history = await read('api/history?max_items=20');
    } catch (fallbackError) {
      if (fallbackError instanceof ComfyJsonLimitError) {
        throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', fallbackError.message);
      }
      throw fallbackError;
    }
  }
  for (const entry of isRecord(history) ? Object.values(history) : []) {
    const id = isRecord(entry) ? matches(entry['prompt']) : null;
    if (id) return id;
  }
  return null;
}
export async function readQueue(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  signal: AbortSignal,
): Promise<ComfyQueueSnapshot> {
  const response = await request(fetcher, endpoint, 'api/queue', { method: 'GET' }, signal);
  if (!response.ok) throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', 'ComfyUI 队列不可读。');
  const body = await readJson(response, 'PROVIDER_UNAVAILABLE');
  const ids = (key: string): string[] => {
    const rows = isRecord(body) && Array.isArray(body[key]) ? body[key] : [];
    return rows.flatMap((row) =>
      Array.isArray(row) && typeof row[1] === 'string' ? [row[1]] : [],
    );
  };
  return { running: ids('queue_running'), pending: ids('queue_pending') };
}
function outputsOf(entry: Json): RuntimeOutputDescriptor[] {
  const outputs = isRecord(entry['outputs']) ? entry['outputs'] : {};
  const found: RuntimeOutputDescriptor[] = [];
  for (const [nodeId, value] of Object.entries(outputs)) {
    if (!isRecord(value)) continue;
    for (const list of Object.values(value)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!isRecord(item) || item['type'] !== 'output') continue;
        const filename = item['filename'];
        const subfolder = item['subfolder'] ?? '';
        if (
          typeof filename !== 'string' ||
          typeof subfolder !== 'string' ||
          !SAFE_NAME.test(filename) ||
          filename === '.' ||
          filename === '..' ||
          !SAFE_SUBFOLDER.test(subfolder)
        )
          continue;
        const media = classifyOutputFile(filename);
        if (!media) continue;
        if (found.some((other) => other.filename === filename && other.subfolder === subfolder))
          continue;
        found.push({
          nodeId,
          filename,
          subfolder,
          storage: 'output',
          kind: media.kind,
          mimeType: media.mimeType,
        });
      }
    }
  }
  return found.slice(0, 64);
}
function failureDetail(messages: unknown[]): string | null {
  for (const message of messages) {
    if (!Array.isArray(message) || message[0] !== 'execution_error' || !isRecord(message[1]))
      continue;
    const data = message[1];
    const node = typeof data['node_type'] === 'string' ? data['node_type'] : '';
    const text = typeof data['exception_message'] === 'string' ? data['exception_message'] : '';
    return `${node} ${text}`.trim().slice(0, 1000) || null;
  }
  return null;
}
export async function readHistory(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  promptId: string,
  signal: AbortSignal,
): Promise<ComfyHistoryEntry | null> {
  const response = await request(
    fetcher,
    endpoint,
    `api/history/${encodeURIComponent(promptId)}`,
    { method: 'GET' },
    signal,
  );
  if (!response.ok)
    throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', 'ComfyUI 历史记录不可读。');
  const body = await readJson(response, 'PROVIDER_UNAVAILABLE');
  const entry = isRecord(body) ? body[promptId] : undefined;
  if (!isRecord(entry)) return null;
  const status = isRecord(entry['status']) ? entry['status'] : null;
  const messages = status && Array.isArray(status['messages']) ? status['messages'] : [];
  const interrupted = messages.some(
    (message) => Array.isArray(message) && message[0] === 'execution_interrupted',
  );
  if (interrupted) return { state: 'CANCELLED', detail: null, outputs: [] };
  if (status && status['status_str'] === 'error')
    return { state: 'FAILED', detail: failureDetail(messages), outputs: [] };
  if (status && status['completed'] !== true) return null;
  return { state: 'SUCCEEDED', detail: null, outputs: outputsOf(entry) };
}
export async function deleteQueued(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  promptId: string,
  signal: AbortSignal,
): Promise<void> {
  const response = await request(
    fetcher,
    endpoint,
    'api/queue',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delete: [promptId] }),
    },
    signal,
  );
  if (!response.ok)
    throw new ExecutionFailureError('RUNTIME_REJECTED', 'ComfyUI 未能移除排队任务。');
  await response.body?.cancel().catch(() => undefined);
}
export const TARGETED_INTERRUPT_MIN_VERSION = '0.33.0';
export function supportsTargetedInterrupt(version: string | null): boolean {
  const parse = (value: string): number[] | null => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:$|[-+.])/u.exec(value);
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
  };
  const actual = version ? parse(version) : null;
  const minimum = parse(TARGETED_INTERRUPT_MIN_VERSION) as number[];
  if (!actual) return false;
  for (let index = 0; index < 3; index += 1) {
    const a = actual[index] as number;
    const b = minimum[index] as number;
    if (a !== b) return a > b;
  }
  return true;
}
export async function interruptRunning(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  promptId: string,
  signal: AbortSignal,
): Promise<void> {
  const response = await request(
    fetcher,
    endpoint,
    'api/interrupt',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt_id: promptId }),
    },
    signal,
  );
  if (!response.ok) throw new ExecutionFailureError('RUNTIME_REJECTED', 'ComfyUI 未能中断任务。');
  await response.body?.cancel().catch(() => undefined);
}
export async function readOutputBytes(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  output: RuntimeOutputDescriptor,
  signal: AbortSignal,
  maxBytes = MAX_OUTPUT_BYTES,
): Promise<Uint8Array> {
  const view = endpointUrl(endpoint.baseUrl, 'api/view');
  view.search = new URLSearchParams({
    filename: output.filename,
    subfolder: output.subfolder,
    type: 'output',
  }).toString();
  const response = await request(
    fetcher,
    endpoint,
    view.toString(),
    { method: 'GET' },
    signal,
    10 * 60_000,
  );
  if (response.status === 404)
    throw new ExecutionFailureError('OUTPUT_MISSING', `ComfyUI 找不到输出文件：${output.filename}`);
  if (!response.ok) throw new ExecutionFailureError('OUTPUT_MISSING', 'ComfyUI 输出文件不可读。');
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new ExecutionFailureError('OUTPUT_INVALID', '输出文件过大。');
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  if (!reader) throw new ExecutionFailureError('OUTPUT_INVALID', '输出文件为空。');
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ExecutionFailureError('OUTPUT_INVALID', '输出文件过大。');
    }
    chunks.push(value);
  }
  if (size === 0) throw new ExecutionFailureError('OUTPUT_INVALID', '输出文件为空。');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
export async function readRuntimeVersion(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  signal: AbortSignal,
): Promise<string | null> {
  try {
    const response = await request(
      fetcher,
      endpoint,
      'api/system_stats',
      { method: 'GET' },
      signal,
    );
    if (!response.ok) return null;
    const body = await readJson(response, 'PROVIDER_UNAVAILABLE');
    const system = isRecord(body) && isRecord(body['system']) ? body['system'] : null;
    const version = system?.['comfyui_version'];
    return typeof version === 'string' && /^[\w.+-]{1,40}$/u.test(version) ? version : null;
  } catch (error) {
    if (error instanceof ComfyJsonLimitError) throw error;
    return null;
  }
}
