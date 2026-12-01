import { randomUUID, randomInt, createHash } from 'node:crypto';
import { request } from 'node:http';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { normalizeComfyEndpoint } from '@hairuibo/workflow-domain';
import type { ComfyEndpoint } from '@hairuibo/workflow-domain';
import { AgentError } from '../agent/contracts';
import { deleteQueued, findTrackedVideoPrompt, postPrompt, readHistory, readOutputBytes } from './comfy-runtime-api';
import { uploadAndVerifyInput, type ComfyFetch } from './comfy-uploader';
import { createComfySheetUpscaler } from './character-sheet-upscaler';

interface LocalConnection {
  endpoint: ComfyEndpoint | null;
  tunnelUrl: string | null;
}
let connected: (() => LocalConnection) | undefined;
export function registerLocalComfyConnection(get: () => LocalConnection): () => void {
  connected = get;
  return () => { if (connected === get) connected = undefined; };
}

function endpoint(): ComfyEndpoint {
  const snapshot = connected?.();
  const url = snapshot?.endpoint ? new URL(snapshot.endpoint.baseUrl) : null;
  const target = url?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
    ? url : new URL('http://127.0.0.1:8188/');
  target.hostname = '127.0.0.1';
  if (snapshot?.tunnelUrl) {
    const tunnel = new URL(snapshot.tunnelUrl);
    if (tunnel.hostname === 'localhost' || tunnel.hostname === '[::1]') tunnel.hostname = '127.0.0.1';
    if (target.origin === tunnel.origin)
      throw new AgentError('LOCAL_COMFY_REQUIRED', '当前地址是 Colab 隧道。请连接本机 ComfyUI 再生图。');
  }
  return normalizeComfyEndpoint(target.href);
}

// Comfy endpoints in the rest of the application may use a proxy or a cloud mirror.
// For local generation, open an HTTP socket only to the numeric loopback address.
const localFetch: ComfyFetch = async (address, init) => {
  const url = new URL(address);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password)
    throw new AgentError('LOCAL_COMFY_REQUIRED', '本机生图只连接本机 ComfyUI。');
  const encoded = init?.body == null ? null : new Response(init.body);
  const outgoing = encoded ? Buffer.from(await encoded.arrayBuffer()) : undefined;
  const headers = new Headers(init?.headers);
  const contentType = encoded?.headers.get('content-type');
  if (contentType && !headers.has('content-type')) headers.set('content-type', contentType);
  if (outgoing) headers.set('content-length', String(outgoing.length));
  return new Promise((resolve, reject) => {
    const req = request(url, {
      agent: false, method: init?.method ?? 'GET', headers: Object.fromEntries(headers),
      ...(init?.signal ? { signal: init.signal } : {}),
    }, (res) => {
      const status = res.statusCode ?? 500;
      const stream = Readable.toWeb(res) as ReadableStream<Uint8Array>;
      resolve(new Response([204, 205, 304].includes(status) ? null : stream, {
        status,
        headers: Object.entries(res.headers).flatMap(([key, value]): [string, string][] =>
          typeof value === 'string' ? [[key, value]] : []),
      }));
    });
    req.on('error', reject);
    req.end(outgoing);
  });
};

export function localSheetUpscaler(signal: AbortSignal) {
  const target = endpoint();
  return createComfySheetUpscaler({
    endpoint: target,
    get revision() { return endpoint().baseUrl === target.baseUrl ? 0 : 1; },
  }, localFetch)(signal);
}

export function checkpointsFromNodeInfo(body: unknown): string[] {
  const raw = (body as {
    CheckpointLoaderSimple?: { input?: { required?: { ckpt_name?: unknown[] } } };
  } | null)?.CheckpointLoaderSimple?.input?.required?.ckpt_name;
  const list = Array.isArray(raw?.[0])
    ? raw[0] : raw?.[0] === 'COMBO' ? (raw[1] as { options?: unknown } | undefined)?.options : null;
  return Array.isArray(list)
    ? [...new Set(list.filter((name): name is string =>
        typeof name === 'string' && name.length <= 255 && !/[\0\r\n]/u.test(name)))].sort()
    : [];
}

async function checkpoints(target: ComfyEndpoint, signal: AbortSignal): Promise<string[]> {
  try {
    const reply = await localFetch(new URL('api/object_info/CheckpointLoaderSimple', target.baseUrl).href, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (reply.ok) return checkpointsFromNodeInfo(await reply.json());
  } catch (error) {
    signal.throwIfAborted();
  }
  throw new AgentError('LOCAL_COMFY_UNAVAILABLE', '请启动本机 ComfyUI，并安装可用的图像 checkpoint。');
}

export function listLocalImageModels(signal: AbortSignal): Promise<string[]> {
  return checkpoints(endpoint(), signal);
}

export interface LocalImageOptions {
  checkpoint: string;
  prompt: string;
  negative?: string;
  width: number;
  height: number;
  seed?: number;
  reference?: Buffer;
}

export function localImageGraph(input: LocalImageOptions, id: string, reference?: string) {
  const { width, height } = input;
  return {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: input.checkpoint } },
    '2': { class_type: 'CLIPTextEncode', inputs: { clip: ['1', 1], text: input.prompt } },
    '3': { class_type: 'CLIPTextEncode', inputs: { clip: ['1', 1], text: input.negative ?? '' } },
    ...(reference
      ? {
          '10': { class_type: 'LoadImage', inputs: { image: reference } },
          '11': { class_type: 'ImageScale', inputs: { image: ['10', 0], upscale_method: 'lanczos', width, height, crop: 'center' } },
          '4': { class_type: 'VAEEncode', inputs: { pixels: ['11', 0], vae: ['1', 2] } },
        }
      : { '4': { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } } }),
    '5': { class_type: 'KSampler', inputs: {
      model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
      seed: input.seed ?? randomInt(0, 2 ** 32), steps: 28, cfg: 7,
      sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: reference ? 0.58 : 1,
    } },
    '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    '7': { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'hairuibo-local-images/' + id } },
  };
}

export async function generateLocalImage(
  options: LocalImageOptions,
  signal: AbortSignal,
): Promise<{ promptId: string; bytes: Buffer }> {
  const target = endpoint();
  const models = await checkpoints(target, signal);
  if (!models.includes(options.checkpoint))
    throw new AgentError('LOCAL_IMAGE_MODEL_MISSING', '所选 checkpoint 未安装在本机 ComfyUI。');
  const id = randomUUID();
  const task = AbortSignal.any([signal, AbortSignal.timeout(12 * 60 * 1000)]);
  let reference: string | undefined;
  if (options.reference) {
    const uploaded = await uploadAndVerifyInput(localFetch, target, {
      subfolder: 'hairuibo-local-images',
      filename: id + '.png',
      bytes: options.reference,
      hashSha256: createHash('sha256').update(options.reference).digest('hex'),
    }, task);
    reference = uploaded.reference;
  }
  const graph = localImageGraph(options, id, reference);
  let promptId: string | null = null;
  try {
    try {
      const response = await postPrompt(localFetch, target, { output: graph, workflow: {}, clientId: id, trackingId: id }, task);
      promptId = response.promptId;
    } catch (error) {
      task.throwIfAborted();
      promptId = await findTrackedVideoPrompt(localFetch, target, id, task).catch(() => null);
      if (!promptId) throw error;
    }
    while (!task.aborted) {
      const history = await readHistory(localFetch, target, promptId, task);
      if (history?.state === 'SUCCEEDED') {
        const output = history.outputs.find((item) => item.nodeId === '7' && item.mimeType === 'image/png');
        if (!output) throw new AgentError('LOCAL_IMAGE_OUTPUT_MISSING', '本机任务未返回 PNG 成片。');
        const bytes = Buffer.from(await readOutputBytes(localFetch, target, output, task, 32 * 1024 * 1024));
        if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
          throw new AgentError('LOCAL_IMAGE_OUTPUT_INVALID', '本机返回的成片格式无效。');
        return { promptId, bytes };
      }
      if (history) throw new AgentError('LOCAL_IMAGE_GENERATION_FAILED', '本机 ComfyUI 生图未完成。请查看 ComfyUI 的任务记录。');
      await delay(1000, undefined, { signal: task });
    }
    task.throwIfAborted();
    throw new AgentError('LOCAL_IMAGE_GENERATION_FAILED', '本机 ComfyUI 生图未完成。');
  } catch (error) {
    if (promptId && task.aborted)
      await deleteQueued(localFetch, target, promptId, AbortSignal.timeout(5000)).catch(() => undefined);
    if (error instanceof AgentError) throw error;
    throw new AgentError('LOCAL_IMAGE_GENERATION_FAILED',
      task.aborted ? '已停止等待本机生图，请在 ComfyUI 查看任务状态。' : '本机 ComfyUI 生图未完成，请检查本机模型与任务记录。');
  }
}
