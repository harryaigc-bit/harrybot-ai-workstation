/**
 * Native MiniMax H3 video generation job runner over the connected ComfyUI HTTP API.
 *
 * Kept inside `main/colab/` (rather than `main/comfyui/`) so M12 import-boundary tests continue
 * to enforce that only dedicated import/asset-staging modules touch `node:fs`.
 */
import { videoHasAudio } from './video-audio-track';
import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AssetRepository,
  AssetVersionContentService,
  AssetVersionReadBudget,
  AssetVersionRepository,
} from '@hairuibo/asset-core';
import { COMFYUI_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { classifyOutputFile, ExecutionFailureError } from '@hairuibo/execution-domain';
import type {
  ColabVideoPresetId,
  ComfyVideoGenerateRequest,
  ComfyVideoJobResult,
  ComfyVideoJobView,
} from '@hairuibo/ipc-contracts';
import type { ComfyEndpoint, JsonValue } from '@hairuibo/workflow-domain';
import type { ComfyConnection } from '../comfyui/comfy-connection';
import {
  deleteQueued,
  findTrackedVideoPrompt,
  interruptRunning,
  postPrompt,
  readHistory,
  readOutputBytes,
  readQueue,
  readRuntimeVersion,
  supportsTargetedInterrupt,
} from '../comfyui/comfy-runtime-api';
import { uploadAndVerifyInput } from '../comfyui/comfy-uploader';
import type { ComfyFetch } from '../comfyui/comfy-uploader';
import { getPresetModelSpecs, isH3HdPreset } from './colab-models';

export interface ComfyVideoProjectRef {
  readonly projectId: string;
  readonly sessionId: string;
  readonly projectRoot: string;
  readonly readOnly: boolean;
}

export interface ComfyVideoRunnerDeps {
  readonly connection: ComfyConnection;
  readonly fetcher: ComfyFetch;
  readonly submitFetcher?: ComfyFetch;
  readonly getActiveProject: () => ComfyVideoProjectRef | null;
  readonly getDb: () => Database.Database;
  readonly getRuntimeIdentity?: () => string | null;
  readonly presentWorkflow?: (request: {
    endpoint: ComfyEndpoint;
    name: string;
    prompt: JsonValue;
  }) => Promise<{ workflow: unknown; clientId?: string }>;
  readonly ensureColabModelsReady?: () => Promise<ColabVideoPresetId | false>;
  readonly pollIntervalMs?: number;
  readonly executionTimeoutMs?: number;
  readonly now?: () => string;
  readonly newId?: () => string;
}

export interface SelectedH3Models {
  readonly unet: string;
  readonly clip: string;
  readonly videoVae: string;
  readonly audioVae: string | null;
  readonly turboLora: string | null;
  readonly latentUpscaler?: string;
  readonly frameUpscaler?: string;
}

interface InternalJobState {
  readonly jobId: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly projectRoot: string;
  readonly endpoint: ComfyEndpoint;
  readonly controller: AbortController;
  readonly runtimeIdentity: string;
  plan: VideoOutputPlan | null;
  status: ComfyVideoJobView['status'];
  stageLabel: string;
  promptId: string | null;
  errorMessage: string | null;
  result: ComfyVideoJobResult | null;
}

interface VideoOutputPlan {
  readonly label: string;
  readonly metadata: Record<string, unknown>;
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  readonly runningLabel: string;
}

interface SavedVideoJob extends ComfyVideoJobView {
  runtimeIdentity: string;
  plan: VideoOutputPlan | null;
}

class ConfirmedVideoFailure extends Error {}

function readSavedVideoJob(db: Database.Database, projectId: string, jobId: string): SavedVideoJob | null {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 't_comfy_video_job'").get())
    return null;
  const row = db.prepare('SELECT snapshot FROM t_comfy_video_job WHERE project_id = ? AND id = ?')
    .get(projectId, jobId) as { snapshot: string } | undefined;
  return row ? JSON.parse(row.snapshot) as SavedVideoJob : null;
}

const DEFAULT_POLL_MS = 1200;
const REQUEST_TIMEOUT_MS = 20_000;
const RUNTIME_RECONNECT_GRACE_MS = 5 * 60_000;
const MAX_JOBS_RETAINED = 64;

const ASPECT_DIMENSIONS: Record<
  NonNullable<ComfyVideoGenerateRequest['aspectRatio']>,
  { readonly width: number; readonly height: number }
> = {
  '16:9': { width: 864, height: 480 },
  '9:16': { width: 480, height: 864 },
  '21:9': { width: 960, height: 416 },
  '4:3': { width: 736, height: 544 },
  '3:4': { width: 544, height: 736 },
  '1:1': { width: 640, height: 640 },
};

const HD_DIMENSIONS: Record<
  NonNullable<ComfyVideoGenerateRequest['aspectRatio']>,
  readonly [number, number, number, number]
> = {
  '16:9': [1344, 768, 1920, 1088],
  '9:16': [768, 1344, 1088, 1920],
  '21:9': [1536, 672, 2240, 960],
  '4:3': [1152, 864, 1440, 1088],
  '3:4': [864, 1152, 1088, 1440],
  '1:1': [1024, 1024, 1088, 1088],
};

const UNET_CANDIDATES = [
  'minimax_h3_fl2va_pruned_int8_convrot.safetensors',
  'minimax_h3_fl2va_pruned_w6a8.safetensors',
  'minimax_h3_fl2va_pruned_fp8_scaled.safetensors',
];
const CLIP_CANDIDATES = ['qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'];
const VIDEO_VAE_CANDIDATES = [
  'minimax_h3_video_vae_fp16.safetensors',
  'minimax_h3_video_vae_int8_convrot.safetensors',
];
const AUDIO_VAE_CANDIDATES = ['minimax_h3_audio_vae_fp32.safetensors'];
const TURBO_LORA_CANDIDATES = ['minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors'];

function videoError(message: string): HairuiboError {
  return new HairuiboError(COMFYUI_ERROR_CODES.COMFYUI_OPERATION_FAILED, message);
}

/**
 * MiniMax H3 frame counts snap onto a `17k + 5` grid at 24fps (minimum 22 ≈ 0.9s, maximum 362 ≈ 15s).
 */
export function snapMiniMaxH3Length(durationSeconds: number): number {
  const clampedSec = Math.min(
    15,
    Math.max(1, Number.isFinite(durationSeconds) ? durationSeconds : 3),
  );
  const rawFrames = Math.round(clampedSec * 24);
  const k = Math.max(1, Math.min(21, Math.round((rawFrames - 5) / 17)));
  return k * 17 + 5;
}

export function resolveVideoDimensions(aspectRatio?: ComfyVideoGenerateRequest['aspectRatio']): {
  readonly width: number;
  readonly height: number;
} {
  if (aspectRatio && Object.prototype.hasOwnProperty.call(ASPECT_DIMENSIONS, aspectRatio)) {
    return ASPECT_DIMENSIONS[aspectRatio];
  }
  return ASPECT_DIMENSIONS['16:9'];
}

export function isValidVideoContainerBytes(bytes: Uint8Array, extension: string): boolean {
  if (extension === 'mp4' || extension === 'mov') {
    return (
      bytes.byteLength >= 12 &&
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70
    );
  }
  if (extension === 'webm' || extension === 'mkv') {
    return (
      bytes.byteLength >= 4 &&
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3
    );
  }
  return false;
}

function extractComboList(nodeInfo: unknown, nodeName: string, inputName: string): string[] {
  if (!nodeInfo || typeof nodeInfo !== 'object' || Array.isArray(nodeInfo)) return [];
  const root = (nodeInfo as Record<string, unknown>)[nodeName];
  if (!root || typeof root !== 'object' || Array.isArray(root)) return [];
  const input = (root as Record<string, unknown>)['input'];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return [];
  const required = (input as Record<string, unknown>)['required'];
  if (!required || typeof required !== 'object' || Array.isArray(required)) return [];
  const spec = (required as Record<string, unknown>)[inputName];
  if (!Array.isArray(spec) || spec.length === 0) return [];
  const first: unknown = spec[0];
  if (Array.isArray(first)) {
    return first.filter((item): item is string => typeof item === 'string');
  }
  if (first === 'COMBO' && spec[1] && typeof spec[1] === 'object' && !Array.isArray(spec[1])) {
    const opts = (spec[1] as Record<string, unknown>)['options'];
    if (Array.isArray(opts)) {
      return opts.filter((item): item is string => typeof item === 'string');
    }
  }
  return [];
}

function pickModelOption(
  available: readonly string[],
  preferred: readonly string[],
  fallbackPattern: RegExp,
): string | null {
  for (const name of preferred) {
    if (available.includes(name)) return name;
  }
  return available.find((item) => fallbackPattern.test(item)) ?? null;
}

type VideoGraph = Record<string, { class_type: string; inputs: Record<string, JsonValue> }>;
type MediaKind = 'IMAGE' | 'VIDEO' | 'AUDIO';
interface StagedVideoReference {
  readonly kind: MediaKind;
  readonly reference: string;
  readonly label: string;
  readonly hasAudio?: boolean;
}

function addH3References(
  graph: VideoGraph,
  references: readonly StagedVideoReference[],
  frames: readonly [string | undefined, string | undefined],
  hasAudioVae: boolean,
): void {
  const inputs = graph['7']!.inputs;
  graph['7']!.class_type = 'MiniMaxH3ReferenceToVideo';
  inputs['ref_image_size'] = 'match';
  if (hasAudioVae) inputs['audio_vae'] = ['4', 0];
  const counts = { IMAGE: 0, VIDEO: 0, AUDIO: 0 };
  const tags = { IMAGE: 'Picture', VIDEO: 'Video', AUDIO: 'Audio' };
  const captions: string[] = [];
  references.forEach((ref, i) => {
    const index = counts[ref.kind]++;
    const id = String(100 + i * 2);
    captions.push(`<${tags[ref.kind]} ${index + 1}> = ${ref.label}`);
    if (ref.kind === 'IMAGE') {
      graph[id] = { class_type: 'LoadImage', inputs: { image: ref.reference } };
      inputs[`ref_images.ref_image_${index}`] = [id, 0];
    } else if (ref.kind === 'AUDIO') {
      graph[id] = { class_type: 'LoadAudio', inputs: { audio: ref.reference } };
      inputs[`ref_audios.ref_audio_${index}`] = [id, 0];
    } else {
      const components = String(101 + i * 2);
      graph[id] = { class_type: 'LoadVideo', inputs: { file: ref.reference } };
      graph[components] = { class_type: 'GetVideoComponents', inputs: { video: [id, 0] } };
      inputs[`ref_videos.ref_video_${index}`] = [components, 0];
      if (hasAudioVae && ref.hasAudio) inputs[`ref_video_audios.ref_video_audio_${index}`] = [components, 1];
    }
  });
  if (captions.length)
    inputs['prompt'] =
      `${inputs['prompt']}\n\nReference assets in upload order:\n${captions.join('\n')}`;

  let conditioningId = '7';
  for (const [i, frame] of frames.entries()) {
    if (!frame) continue;
    const imageId = String(180 + 2 * i);
    const guideId = String(181 + 2 * i);
    graph[imageId] = { class_type: 'LoadImage', inputs: { image: frame } };
    graph[guideId] = {
      class_type: 'MiniMaxH3AddGuide',
      inputs: {
        positive: [conditioningId, 0],
        latent: ['7', 1],
        vae: ['3', 0],
        image: [imageId, 0],
        frame_idx: i === 0 ? 0 : -1,
      },
    };
    conditioningId = guideId;
  }
  graph['9']!.inputs['conditioning'] = [conditioningId, 0];
  graph['11']!.inputs['scheduler'] = 'beta';
}

export function buildMiniMaxH3ApiPrompt(options: {
  readonly models: SelectedH3Models;
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  readonly length: number;
  readonly seed: number;
  readonly preferTurbo: boolean;
  readonly turboSteps?: 4 | 8;
  readonly outputSize?: { readonly width: number; readonly height: number };
  readonly firstFrameRef?: string;
  readonly lastFrameRef?: string;
  readonly referenceInputs?: readonly StagedVideoReference[];
}): VideoGraph {
  const useTurbo = options.preferTurbo && options.models.turboLora !== null;
  const modelSource: [string, number] = useTurbo ? ['5', 0] : ['1', 0];
  const promptNodes: VideoGraph = {
    '1': {
      class_type: 'UNETLoader',
      inputs: {
        unet_name: options.models.unet,
        weight_dtype: 'default',
      },
    },
    '2': {
      class_type: 'CLIPLoader',
      inputs: {
        clip_name: options.models.clip,
        type: 'minimax',
        device: 'default',
      },
    },
    '3': {
      class_type: 'VAELoader',
      inputs: {
        vae_name: options.models.videoVae,
      },
    },
  };

  if (options.models.audioVae) {
    promptNodes['4'] = {
      class_type: 'VAELoader',
      inputs: {
        vae_name: options.models.audioVae,
      },
    };
  }

  if (useTurbo && options.models.turboLora) {
    promptNodes['5'] = {
      class_type: 'LoraLoaderModelOnly',
      inputs: {
        model: ['1', 0],
        lora_name: options.models.turboLora,
        strength_model: 1.0,
      },
    };
  }

  const h3Inputs: Record<string, JsonValue> = {
    clip: ['2', 0],
    vae: ['3', 0],
    prompt: options.prompt,
    width: options.width,
    height: options.height,
    length: options.length,
  };

  if (options.firstFrameRef && !options.referenceInputs) {
    promptNodes['17'] = {
      class_type: 'LoadImage',
      inputs: { image: options.firstFrameRef },
    };
    h3Inputs['first_frame'] = ['17', 0];
  }
  if (options.lastFrameRef && !options.referenceInputs) {
    promptNodes['18'] = {
      class_type: 'LoadImage',
      inputs: { image: options.lastFrameRef },
    };
    h3Inputs['last_frame'] = ['18', 0];
  }

  promptNodes['7'] = {
    class_type: 'MiniMaxH3ImageToVideo',
    inputs: h3Inputs,
  };
  promptNodes['8'] = {
    class_type: 'RandomNoise',
    inputs: { noise_seed: options.seed },
  };
  promptNodes['9'] = {
    class_type: 'BasicGuider',
    inputs: {
      model: modelSource,
      conditioning: ['7', 0],
    },
  };
  promptNodes['10'] = {
    class_type: 'KSamplerSelect',
    inputs: { sampler_name: 'euler' },
  };
  promptNodes['11'] = {
    class_type: 'BasicScheduler',
    inputs: {
      model: modelSource,
      scheduler: 'simple',
      steps: useTurbo ? (options.turboSteps ?? 4) : 20,
      denoise: 1.0,
    },
  };
  promptNodes['12'] = {
    class_type: 'SamplerCustomAdvanced',
    inputs: {
      noise: ['8', 0],
      guider: ['9', 0],
      sampler: ['10', 0],
      sigmas: ['11', 0],
      latent_image: ['7', 1],
    },
  };
  promptNodes['13'] = {
    class_type: 'VAEDecode',
    inputs: {
      samples: ['12', 0],
      vae: ['3', 0],
    },
  };

  if (options.outputSize) {
    if (!options.models.latentUpscaler) throw videoError('缺少 MiniMax H3 潜空间超分模型。');
    promptNodes['19'] = {
      class_type: 'LatentUpscaleModelLoader',
      inputs: { model_name: options.models.latentUpscaler },
    };
    promptNodes['20'] = {
      class_type: 'MiniMaxH3LatentUpscaleWithModel',
      inputs: {
        model: ['19', 0],
        samples: ['12', 0],
        width: options.outputSize.width,
        height: options.outputSize.height,
      },
    };
    promptNodes['13'] = {
      class_type: 'VAEDecodeTiled',
      inputs: {
        samples: ['20', 0],
        vae: ['3', 0],
        tile_size: 512,
        overlap: 64,
        temporal_size: 64,
        temporal_overlap: 8,
      },
    };
  }

  const createVideoInputs: Record<string, JsonValue> = {
    images: ['13', 0],
    fps: 24,
  };
  if (options.models.audioVae) {
    promptNodes['14'] = {
      class_type: 'VAEDecodeAudio',
      inputs: {
        samples: ['12', 0],
        vae: ['4', 0],
      },
    };
    createVideoInputs['audio'] = ['14', 0];
  }

  promptNodes['15'] = {
    class_type: 'CreateVideo',
    inputs: createVideoInputs,
  };
  promptNodes['16'] = {
    class_type: 'SaveVideo',
    inputs: {
      video: ['15', 0],
      filename_prefix: 'video/hairuibo_gen',
      format: 'auto',
      'format.codec': 'auto',
      codec: 'auto',
    },
  };

  if (options.referenceInputs) {
    addH3References(
      promptNodes,
      options.referenceInputs,
      [options.firstFrameRef, options.lastFrameRef],
      !!options.models.audioVae,
    );
  }
  return promptNodes;
}

export function buildWan22ApiPrompt(input: {
  models: SelectedH3Models;
  prompt: string;
  width: number;
  height: number;
  length: number;
  seed: number;
  outputSize: { width: number; height: number };
  firstFrameRef?: string;
}): VideoGraph {
  const { models, width, height, length, outputSize } = input;
  if (!models.frameUpscaler) throw videoError('缺少 Wan 2.2 套餐的 Real-ESRGAN 超分模型。');
  const graph: VideoGraph = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: models.unet, weight_dtype: 'default' } },
    '2': {
      class_type: 'CLIPLoader',
      inputs: { clip_name: models.clip, type: 'wan', device: 'default' },
    },
    '3': { class_type: 'VAELoader', inputs: { vae_name: models.videoVae } },
    '4': { class_type: 'ModelSamplingSD3', inputs: { model: ['1', 0], shift: 8 } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: input.prompt, clip: ['2', 0] } },
    '6': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: 'blurry, compression artifacts, distorted objects, flicker, watermark',
        clip: ['2', 0],
      },
    },
    '7': {
      class_type: 'Wan22ImageToVideoLatent',
      inputs: {
        vae: ['3', 0],
        width,
        height,
        length,
        batch_size: 1,
        ...(input.firstFrameRef ? { start_image: ['17', 0] } : {}),
      },
    },
    '8': {
      class_type: 'KSampler',
      inputs: {
        model: ['4', 0],
        positive: ['5', 0],
        negative: ['6', 0],
        latent_image: ['7', 0],
        seed: input.seed,
        steps: 20,
        cfg: 5,
        sampler_name: 'uni_pc',
        scheduler: 'simple',
        denoise: 1,
      },
    },
    '9': {
      class_type: 'VAEDecodeTiled',
      inputs: {
        samples: ['8', 0],
        vae: ['3', 0],
        tile_size: 512,
        overlap: 64,
        temporal_size: 64,
        temporal_overlap: 8,
      },
    },
    '10': { class_type: 'UpscaleModelLoader', inputs: { model_name: models.frameUpscaler } },
    '11': {
      class_type: 'ImageUpscaleWithModel',
      inputs: { upscale_model: ['10', 0], image: ['9', 0] },
    },
    '12': {
      class_type: 'ImageScale',
      inputs: {
        image: ['11', 0],
        width: outputSize.width,
        height: outputSize.height,
        crop: 'center',
        upscale_method: 'lanczos',
      },
    },
    '15': { class_type: 'CreateVideo', inputs: { images: ['12', 0], fps: 24 } },
    '16': {
      class_type: 'SaveVideo',
      inputs: {
        video: ['15', 0],
        filename_prefix: 'video/hairuibo_wan22_hd',
        format: 'auto',
        'format.codec': 'auto',
        codec: 'auto',
      },
    },
  };
  if (input.firstFrameRef) {
    graph['17'] = { class_type: 'LoadImage', inputs: { image: input.firstFrameRef } };
  }
  return graph;
}

function toView(job: ComfyVideoJobView): ComfyVideoJobView {
  return {
    jobId: job.jobId,
    status: job.status,
    stageLabel: job.stageLabel,
    promptId: job.promptId,
    errorMessage: job.errorMessage,
    result: job.result ? { ...job.result } : null,
  };
}

export class ComfyVideoRunner {
  private readonly jobs = new Map<string, InternalJobState>();
  private readonly workers = new Set<InternalJobState>();
  private readonly pollMs: number;
  private readonly newId: () => string;
  private disposed = false;

  constructor(private readonly deps: ComfyVideoRunnerDeps) {
    this.pollMs = deps.pollIntervalMs ?? DEFAULT_POLL_MS;
    this.newId = deps.newId ?? randomUUID;
  }

  async startJob(request: ComfyVideoGenerateRequest, localOnly = false): Promise<ComfyVideoJobView> {
    if (this.disposed) throw videoError('视频生成服务已关闭。');
    const endpoint = this.deps.connection.endpoint;
    if (!endpoint) throw videoError('尚未连接 ComfyUI 服务，请先启动或连接 Colab 算力。');

    const project = this.deps.getActiveProject();
    if (!project) throw videoError('尚未打开项目，无法保存生成的视频素材。');
    if (project.readOnly) throw videoError('当前项目为只读模式，无法写入生成的视频素材。');
    if (project.projectId !== request.projectId) {
      throw videoError('当前活动项目与视频生成请求不匹配。');
    }
    if (request.jobId && readSavedVideoJob(this.deps.getDb(), project.projectId, request.jobId)) {
      return this.getJob(request.jobId, localOnly);
    }

    const promptText = request.prompt.trim();
    if (!promptText) {
      throw videoError('该镜头尚未填写视觉或音频提示词，无法生成视频。');
    }

    if (this.jobs.size >= MAX_JOBS_RETAINED) {
      for (const [key, item] of this.jobs.entries()) {
        if (
          item.status === 'SUCCEEDED' ||
          item.status === 'FAILED' ||
          item.status === 'CANCELLED'
        ) {
          this.jobs.delete(key);
          if (this.jobs.size < MAX_JOBS_RETAINED) break;
        }
      }
    }

    const jobId = request.jobId ?? this.newId();
    const job: InternalJobState = {
      jobId,
      projectId: project.projectId,
      sessionId: project.sessionId,
      projectRoot: project.projectRoot,
      endpoint,
      controller: new AbortController(),
      runtimeIdentity: this.runtimeIdentity(endpoint),
      plan: null,
      status: 'QUEUED',
      stageLabel: localOnly ? '已加入本机视频生成队列，准备检查模型…' : '已加入云端视频生成队列，准备检查模型…',
      promptId: null,
      errorMessage: null,
      result: null,
    };
    this.saveJob(job);
    this.jobs.set(jobId, job);
    this.launch(job, () => this.runJob(job, request, localOnly));
    return toView(job);
  }

  private runtimeIdentity(endpoint: ComfyEndpoint): string {
    return this.deps.getRuntimeIdentity?.() ?? `direct:${endpoint.baseUrl}`;
  }

  private saveJob(job: InternalJobState): void {
    const db = this.deps.getDb();
    db.exec(`CREATE TABLE IF NOT EXISTS t_comfy_video_job (
      project_id TEXT NOT NULL, id TEXT NOT NULL, snapshot TEXT NOT NULL,
      PRIMARY KEY (project_id, id)
    )`);
    const saved: SavedVideoJob = { ...toView(job), runtimeIdentity: job.runtimeIdentity, plan: job.plan };
    db.prepare(`INSERT INTO t_comfy_video_job (project_id, id, snapshot) VALUES (?, ?, ?)
      ON CONFLICT(project_id, id) DO UPDATE SET snapshot = excluded.snapshot`)
      .run(job.projectId, job.jobId, JSON.stringify(saved));
  }

  private launch(job: InternalJobState, run: () => Promise<void>): void {
    this.workers.add(job);
    void run().catch((error: unknown) => {
      if (job.controller.signal.aborted || this.disposed || this.deps.getActiveProject()?.sessionId !== job.sessionId) return;
      job.errorMessage = error instanceof Error && error.message.trim()
        ? error.message.trim().slice(0, 500) : '云端 ComfyUI 生成视频失败。';
      if (!job.plan || error instanceof ConfirmedVideoFailure) {
        job.status = 'FAILED';
        job.stageLabel = '视频生成失败';
      } else {
        job.status = 'EXECUTING';
        job.stageLabel = '等待核对原云端任务，可重连后继续查询';
      }
    }).finally(() => {
      this.workers.delete(job);
      if (!job.controller.signal.aborted && this.deps.getActiveProject()?.sessionId === job.sessionId)
        this.saveJob(job);
    }).catch(() => undefined);
  }

  getJob(jobId: string, localOnly = false): ComfyVideoJobView {
    const project = this.deps.getActiveProject();
    if (!project) throw videoError('请先打开原作品项目。');
    const localEndpoint = localOnly ? this.deps.connection.endpoint : null;
    const localIdentity = localEndpoint ? `direct:${localEndpoint.baseUrl}` : null;
    const current = this.jobs.get(jobId);
    if (localOnly && current?.sessionId === project.sessionId && current.runtimeIdentity !== localIdentity)
      throw videoError('该任务不属于已连接的本机 ComfyUI。');
    if (current?.sessionId === project.sessionId && this.workers.has(current)) return toView(current);
    const saved = readSavedVideoJob(this.deps.getDb(), project.projectId, jobId);
    if (!saved) {
      return { jobId, status: 'FAILED', stageLabel: '本机没有此提交记录',
        promptId: null, result: null, errorMessage: '本机没有此提交记录，可以重新预览后提交。' };
    }
    if (localOnly && saved.runtimeIdentity !== localIdentity)
      throw videoError('该任务不属于已连接的本机 ComfyUI。');
    if (saved.status === 'FAILED' || saved.status === 'SUCCEEDED' || saved.status === 'CANCELLED') return toView(saved);
    if (!saved.plan) {
      const failed: SavedVideoJob = { ...saved, status: 'FAILED',
        stageLabel: '提交前已中断', errorMessage: '此任务在提交云端前中断，可以重新预览后提交。' };
      if (!project.readOnly)
        this.deps.getDb().prepare('UPDATE t_comfy_video_job SET snapshot = ? WHERE project_id = ? AND id = ?')
          .run(JSON.stringify(failed), project.projectId, jobId);
      return toView(failed);
    }
    const endpoint = this.deps.connection.endpoint;
    if (!endpoint || project.readOnly || this.runtimeIdentity(endpoint) !== saved.runtimeIdentity) {
      return { ...toView(saved), stageLabel: '请连接原 ComfyUI 实例，以便查回此任务' };
    }
    const job: InternalJobState = { ...saved, ...project, endpoint, controller: new AbortController(),
      status: 'EXECUTING', errorMessage: null, stageLabel: '正在查回原云端任务…' };
    this.jobs.set(jobId, job);
    this.launch(job, () => this.resumeJob(job, saved.plan!));
    return toView(job);
  }

  async cancelJob(jobId: string, localOnly = false): Promise<ComfyVideoJobView> {
    const observed = this.getJob(jobId, localOnly);
    if (observed.status === 'SUCCEEDED' || observed.status === 'FAILED' || observed.status === 'CANCELLED')
      return observed;
    const job = this.jobs.get(jobId);
    if (!job) throw videoError('请连接原 ComfyUI 实例再取消此任务。');
    this.assertNotCancelled(job);
    if (job.plan && job.status !== 'COLLECTING') {
      const promptId = job.promptId;
      if (!promptId) throw videoError('正在确认提交是否成功，请稍后再取消。');
      const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(5000)]);
      const queue = await readQueue(this.deps.fetcher, job.endpoint, signal);
      if (queue.pending.includes(promptId)) {
        await deleteQueued(this.deps.fetcher, job.endpoint, promptId, signal);
        const after = await readQueue(this.deps.fetcher, job.endpoint, signal);
        const history = await readHistory(this.deps.fetcher, job.endpoint, promptId, signal);
        if (history || after.pending.includes(promptId) || after.running.includes(promptId)) return toView(job);
      } else {
        const version = await readRuntimeVersion(this.deps.fetcher, job.endpoint, signal);
        if (!supportsTargetedInterrupt(version))
          throw videoError('此版本的 ComfyUI 不支持定向取消，请在原队列中操作。');
        if (queue.running.includes(promptId)) {
          await interruptRunning(this.deps.fetcher, job.endpoint, promptId, signal);
          job.stageLabel = '已请求取消，等待云端确认…';
        }
        return toView(job);
      }
    }
    this.assertNotCancelled(job);
    job.controller.abort();
    job.status = 'CANCELLED';
    job.stageLabel = '已取消生成任务';
    this.saveJob(job);
    return toView(job);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.suspend();
  }

  suspend(): void {
    for (const job of this.jobs.values()) job.controller.abort();
    this.jobs.clear();
  }

  private assertNotCancelled(job: InternalJobState): void {
    if (this.disposed || job.controller.signal.aborted) {
      throw videoError('已取消视频生成任务。');
    }
    const active = this.deps.getActiveProject();
    if (!active || active.sessionId !== job.sessionId) {
      throw videoError('项目已切换或关闭，视频生成任务已中止。');
    }
  }

  private async readWithReconnectGrace<T>(
    job: InternalJobState,
    deadline: number,
    read: () => Promise<T>,
  ): Promise<T> {
    const reconnectDeadline = Math.min(deadline, Date.now() + RUNTIME_RECONNECT_GRACE_MS);
    for (;;) {
      this.assertNotCancelled(job);
      try {
        return await read();
      } catch (error) {
        this.assertNotCancelled(job);
        if (
          !(error instanceof ExecutionFailureError && error.code === 'PROVIDER_UNAVAILABLE') ||
          Date.now() >= reconnectDeadline
        ) {
          throw error;
        }
        job.stageLabel = '连接已中断，等待重新映射后继续原任务…';
        await new Promise((resolve) => setTimeout(resolve, this.pollMs));
      }
    }
  }

  private async queryAvailableModels(
    endpoint: ComfyEndpoint,
    signal: AbortSignal,
    preset: ColabVideoPresetId | false,
  ): Promise<SelectedH3Models | null> {
    const fetchNode = async (node: string): Promise<unknown> => {
      const res = await this.deps.fetcher(
        new URL(`api/object_info/${node}`, endpoint.baseUrl).toString(),
        {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        },
      );
      if (!res.ok) return null;
      return res.json().catch(() => null);
    };

    const [unetInfo, clipInfo, vaeInfo, loraInfo, upscaleInfo] = await Promise.all([
      fetchNode('UNETLoader'),
      fetchNode('CLIPLoader'),
      fetchNode('VAELoader'),
      fetchNode('LoraLoaderModelOnly'),
      preset === 'wan22_5b_hd'
        ? fetchNode('UpscaleModelLoader')
        : isH3HdPreset(preset)
          ? fetchNode('LatentUpscaleModelLoader')
          : null,
    ]);

    const unets = extractComboList(unetInfo, 'UNETLoader', 'unet_name');
    const clips = extractComboList(clipInfo, 'CLIPLoader', 'clip_name');
    const vaes = extractComboList(vaeInfo, 'VAELoader', 'vae_name');
    const loras = extractComboList(loraInfo, 'LoraLoaderModelOnly', 'lora_name');

    if (preset && preset !== 'none') {
      const specs = getPresetModelSpecs(preset);
      const select = (
        choices: readonly string[],
        category: (typeof specs)[number]['category'],
        part?: string,
      ) => {
        const spec = specs.find(
          (item) => item.category === category && (!part || item.filename.includes(part)),
        );
        return spec
          ? (choices.find(
              (name) => name.replaceAll('\\', '/').split('/').at(-1) === spec.filename,
            ) ?? null)
          : null;
      };
      const unet = select(unets, 'diffusion_models');
      const clip = select(clips, 'text_encoders');
      if (preset === 'wan22_5b_hd') {
        const videoVae = select(vaes, 'vae');
        const frameUpscaler = select(
          extractComboList(upscaleInfo, 'UpscaleModelLoader', 'model_name'),
          'upscale_models',
        );
        return unet && clip && videoVae && frameUpscaler
          ? { unet, clip, videoVae, audioVae: null, turboLora: null, frameUpscaler }
          : null;
      }
      const videoVae = select(vaes, 'vae', 'video');
      const audioVae = select(vaes, 'vae', 'audio');
      const turboLora = select(loras, 'loras');
      const latentUpscaler = select(
        extractComboList(upscaleInfo, 'LatentUpscaleModelLoader', 'model_name'),
        'latent_upscale_models',
      );
      if (
        !unet ||
        !clip ||
        !videoVae ||
        !audioVae ||
        (isH3HdPreset(preset) && !latentUpscaler) ||
        (specs.some((item) => item.category === 'loras') && !turboLora)
      )
        return null;
      return {
        unet,
        clip,
        videoVae,
        audioVae,
        turboLora,
        ...(latentUpscaler ? { latentUpscaler } : {}),
      };
    }

    const unet = pickModelOption(unets, UNET_CANDIDATES, /minimax.*h3/iu);
    const clip = pickModelOption(clips, CLIP_CANDIDATES, /qwen3.*minimax|minimax.*h3/iu);
    const videoVae = pickModelOption(vaes, VIDEO_VAE_CANDIDATES, /minimax.*video.*vae/iu);
    if (!unet || !clip || !videoVae) return null;

    const audioVae = pickModelOption(vaes, AUDIO_VAE_CANDIDATES, /minimax.*audio.*vae/iu);
    const turboLora = pickModelOption(loras, TURBO_LORA_CANDIDATES, /minimax.*turbo/iu);
    return { unet, clip, videoVae, audioVae, turboLora };
  }

  private async uploadAssetIfPresent(
    job: InternalJobState,
    assetId: string | undefined,
    assetVersionId: string | undefined,
    kind: MediaKind = 'IMAGE',
    budget = new AssetVersionReadBudget(),
  ): Promise<{ reference: string; hasAudio: boolean } | undefined> {
    if (!assetId) return undefined;
    const db = this.deps.getDb();
    let versionId = assetVersionId;
    if (!versionId) {
      const asset = new AssetRepository(db).findByIdAndProject(assetId, job.projectId);
      versionId = asset?.currentVersionId ?? undefined;
    }
    if (!versionId) {
      throw videoError(`找不到参考素材（${assetId}）的当前版本，请重新绑定素材。`);
    }
    const contentService = new AssetVersionContentService(db, {
      projectRoot: job.projectRoot,
      budget,
    });
    const payload = await contentService.readExactVersion(
      {
        projectId: job.projectId,
        assetId,
        assetVersionId: versionId,
      },
      { signal: job.controller.signal },
    );
    const mimeType = payload.mimeType.split(';', 1)[0]!.toLowerCase();
    const extensions: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
      'video/mp4': '.mp4',
      'video/webm': '.webm',
      'video/quicktime': '.mov',
      'audio/wav': '.wav',
      'audio/x-wav': '.wav',
      'audio/mpeg': '.mp3',
      'audio/mp4': '.m4a',
      'audio/flac': '.flac',
      'audio/ogg': '.ogg',
    };
    const ext = extensions[mimeType];
    if (!ext || !mimeType.startsWith(kind.toLowerCase() + '/')) {
      throw videoError(`参考素材格式不受支持：${mimeType}。`);
    }
    const cleanAssetPrefix = assetId.replace(/[^A-Za-z0-9_-]/gu, '').slice(0, 12) || 'frame';
    const cleanVerPrefix = versionId.replace(/[^A-Za-z0-9_-]/gu, '').slice(0, 8) || 'v1';
    const staged = await uploadAndVerifyInput(
      this.deps.fetcher,
      job.endpoint,
      {
        subfolder: 'hairuibo_video',
        filename: `${cleanAssetPrefix}_${cleanVerPrefix}${ext}`,
        bytes: Buffer.from(payload.bytes),
        hashSha256: payload.hashSha256,
      },
      job.controller.signal,
    );
    return { reference: staged.reference, hasAudio: kind === 'VIDEO' && videoHasAudio(payload.bytes, mimeType) };
  }

  private async runJob(job: InternalJobState, request: ComfyVideoGenerateRequest, localOnly: boolean): Promise<void> {
    this.assertNotCancelled(job);
    job.status = 'PREPARING';
    job.stageLabel = localOnly ? '正在检查本机 ComfyUI 生视频模型…' : '正在检查远端 ComfyUI 生视频模型…';

    const preset = localOnly ? false : (await this.deps.ensureColabModelsReady?.()) ?? false;
    this.assertNotCancelled(job);
    const models = await this.queryAvailableModels(job.endpoint, job.controller.signal, preset);
    this.assertNotCancelled(job);

    if (!models) {
      throw videoError(
        localOnly ? '本机 ComfyUI 缺少现有视频工作流所需模型。请检查本机模型目录。'
          : '远端 ComfyUI 尚未检测到当前套餐所需模型，请在悬浮球「Colab 云端」面板检查 Google Drive 与本地高速盘模型后再试。',
      );
    }

    const wan = preset === 'wan22_5b_hd';
    const multiReference = preset === 'minimax_h3_reference_hd';
    const references = request.referenceAssets ?? [];
    const assets = new AssetRepository(this.deps.getDb());
    const requestedReferences = references.map((ref) => {
      const asset = assets.findByIdAndProject(ref.assetId, job.projectId);
      if (!asset || (asset.type !== 'IMAGE' && asset.type !== 'VIDEO' && asset.type !== 'AUDIO')) {
        throw videoError(`找不到可用的参考素材「${ref.label}」。请检查作品集的素材绑定。`);
      }
      const kind: MediaKind = asset.type;
      return { ...ref, kind };
    });
    if (
      wan &&
      (request.lastFrameAssetId ||
        requestedReferences.some(({ kind }) => kind !== 'IMAGE') ||
        new Set(
          [request.firstFrameAssetId, ...references.map(({ assetId }) => assetId)].filter(Boolean),
        ).size > 1)
    ) {
      throw videoError('Wan 2.2 5B 支持文生或单张首帧图。多参考素材请选择 H3 多参考套餐。');
    }
    if (!wan && !multiReference && references.length) {
      throw videoError(
        '当前套餐仅支持文本及显式首尾帧。要使用左侧参考素材，请选择 H3 多参考套餐。',
      );
    }
    const limits = { IMAGE: 9, VIDEO: 3, AUDIO: 3 };
    for (const kind of ['IMAGE', 'VIDEO', 'AUDIO'] as const) {
      if (requestedReferences.filter((item) => item.kind === kind).length > limits[kind]) {
        throw videoError('H3 多参考最多支持 9 张图片、3 段视频和 3 段音频。');
      }
    }

    const budget = new AssetVersionReadBudget();
    job.stageLabel = '正在核对并上传作品集参考素材…';
    const wanImage = wan ? requestedReferences[0] : undefined;
    const firstFrameRef = await this.uploadAssetIfPresent(
      job,
      request.firstFrameAssetId ?? wanImage?.assetId,
      request.firstFrameAssetVersionId ??
        (request.firstFrameAssetId ? undefined : wanImage?.assetVersionId),
      'IMAGE',
      budget,
    );
    this.assertNotCancelled(job);
    const lastFrameRef = await this.uploadAssetIfPresent(
      job,
      request.lastFrameAssetId,
      request.lastFrameAssetVersionId,
      'IMAGE',
      budget,
    );
    this.assertNotCancelled(job);
    const referenceInputs: StagedVideoReference[] = [];
    if (multiReference) {
      for (const ref of requestedReferences) {
        const reference = await this.uploadAssetIfPresent(
          job,
          ref.assetId,
          ref.assetVersionId,
          ref.kind,
          budget,
        );
        if (!reference) throw videoError(`未能上传参考素材「${ref.label}」。`);
        this.assertNotCancelled(job);
        referenceInputs.push({ kind: ref.kind, ...reference, label: ref.label });
      }
    }

    const hdSizes =
      isH3HdPreset(preset) || wan ? HD_DIMENSIONS[request.aspectRatio ?? '16:9'] : null;
    const baseSize = hdSizes
      ? {
          width: wan ? Math.floor(hdSizes[0] / 64) * 64 : hdSizes[0],
          height: wan ? Math.floor(hdSizes[1] / 64) * 64 : hdSizes[1],
        }
      : resolveVideoDimensions(request.aspectRatio);
    const { width, height } = hdSizes ? { width: hdSizes[2], height: hdSizes[3] } : baseSize;
    const length = wan
      ? 1 + 4 * Math.round(Math.min(240, Math.max(24, request.durationSeconds * 24)) / 4)
      : snapMiniMaxH3Length(request.durationSeconds);
    const seed =
      typeof request.seed === 'number' && Number.isFinite(request.seed)
        ? Math.max(0, Math.floor(request.seed))
        : Math.floor(Math.random() * 2_000_000_000);
    const preferTurbo = preset
      ? preset === 'minimax_h3_turbo' || preset === 'minimax_h3_balanced_hd'
      : request.preferTurbo !== false;
    const turboSteps = preset === 'minimax_h3_balanced_hd' ? 8 : 4;

    const common = {
      models,
      prompt: request.prompt.trim(),
      ...baseSize,
      length,
      seed,
      ...(firstFrameRef ? { firstFrameRef: firstFrameRef.reference } : {}),
    };
    const apiPrompt = wan
      ? buildWan22ApiPrompt({ ...common, outputSize: { width, height } })
      : buildMiniMaxH3ApiPrompt({
          ...common,
          preferTurbo,
          turboSteps,
          ...(hdSizes ? { outputSize: { width, height } } : {}),
          ...(lastFrameRef ? { lastFrameRef: lastFrameRef.reference } : {}),
          ...(multiReference ? { referenceInputs } : {}),
        });

    job.stageLabel = '正在 ComfyUI 镜像打开本次工作流…';
    const presented = await this.deps.presentWorkflow?.({
      endpoint: job.endpoint,
      name:
        request.label.replace(/[<>:"/\\|?*]/gu, '_').slice(0, 72) + ' · ' + job.jobId.slice(0, 8),
      prompt: apiPrompt as JsonValue,
    });
    this.assertNotCancelled(job);
    job.stageLabel = '正在向 ComfyUI 提交视频生成工作流…';
    const runningLabel = preferTurbo && models.turboLora
      ? `正在云端 GPU 推理生成视频（${turboSteps} 步${hdSizes ? '，含超分' : ''}）…`
      : hdSizes ? '正在云端 GPU 生成与超分…' : '正在云端 GPU 生成视频…';
    const plan: VideoOutputPlan = {
      label: request.label,
      width, height, frames: length, runningLabel,
      metadata: {
        generator: wan ? 'colab-comfyui-wan22' : 'colab-comfyui-minimax-h3',
        model: models.unet,
        turbo: preferTurbo && models.turboLora !== null,
        preset: preset || null,
        upscaleModel: models.latentUpscaler ?? models.frameUpscaler ?? null,
        referenceAssets: references.map(({ assetId, assetVersionId }) => ({ assetId, assetVersionId })),
        generationWidth: baseSize.width, generationHeight: baseSize.height, width, height, frames: length,
        prompt: request.prompt.trim().slice(0, 400),
      },
    };
    job.plan = plan;
    this.saveJob(job);
    const { promptId } = await postPrompt(
      this.deps.submitFetcher ?? this.deps.fetcher,
      job.endpoint,
      {
        output: apiPrompt,
        workflow: presented?.workflow ?? {
          id: job.jobId,
          label: request.label,
          generator: 'hairuibo-colab-video',
        },
        clientId: presented?.clientId ?? `hairuibo-video-${job.jobId}`,
        trackingId: job.jobId,
      },
      job.controller.signal,
    ).catch((error: unknown) => {
      if (error instanceof ExecutionFailureError && ['MODEL_MISSING', 'WORKFLOW_INVALID'].includes(error.code))
        throw new ConfirmedVideoFailure(error.message);
      throw error;
    });
    this.assertNotCancelled(job);
    job.promptId = promptId;
    job.status = 'EXECUTING';
    job.stageLabel = runningLabel;
    this.saveJob(job);
    await this.resumeJob(job, plan);
  }

  private async resumeJob(job: InternalJobState, plan: VideoOutputPlan): Promise<void> {
    const promptId = job.promptId ?? await findTrackedVideoPrompt(
      this.deps.fetcher, job.endpoint, job.jobId, job.controller.signal,
    );
    if (!promptId) throw videoError('尚未在原实例中找到可核对的提交记录。');
    this.assertNotCancelled(job);
    job.promptId = promptId;
    job.status = 'EXECUTING';
    this.saveJob(job);
    let finishedOutputs: Awaited<ReturnType<typeof readHistory>> = null;
    const deadline = Date.now() + (this.deps.executionTimeoutMs ?? 2 * 60 * 60 * 1000);
    while (!job.controller.signal.aborted && !this.disposed) {
      if (Date.now() >= deadline) {
        throw videoError('等待云端生成超时，正在保留原执行编号。');
      }
      const history = await this.readWithReconnectGrace(job, deadline, () =>
        readHistory(this.deps.fetcher, job.endpoint, promptId, job.controller.signal),
      );
      this.assertNotCancelled(job);

      if (history) {
        if (history.state === 'CANCELLED') {
          job.status = 'CANCELLED';
          job.stageLabel = '已取消生成任务';
          return;
        }
        if (history.state === 'FAILED') {
          throw new ConfirmedVideoFailure(
            history.detail
              ? `ComfyUI 生成视频失败：${history.detail}`
              : 'ComfyUI 执行视频工作流时出现错误。',
          );
        }
        finishedOutputs = history;
        break;
      }

      const queue = await readQueue(this.deps.fetcher, job.endpoint, job.controller.signal).catch(
        () => null,
      );
      if (queue) {
        if (queue.running.includes(promptId)) {
          job.stageLabel = plan.runningLabel;
        } else if (queue.pending.includes(promptId)) {
          job.stageLabel = '已在 ComfyUI 队列排队等待执行…';
        }
      }

      await new Promise((resolve) => setTimeout(resolve, this.pollMs));
    }

    this.assertNotCancelled(job);
    const outputs = finishedOutputs?.outputs ?? [];
    const primaryVideo = outputs.find((item) => item.kind === 'VIDEO') ?? outputs[0] ?? null;
    if (!primaryVideo) {
      throw new ConfirmedVideoFailure('ComfyUI 已完成执行，但未返回任何视频输出文件。');
    }
    const media = classifyOutputFile(primaryVideo.filename);
    if (!media || media.kind !== 'VIDEO') {
      throw new ConfirmedVideoFailure(`ComfyUI 返回的输出文件不是有效视频格式：${primaryVideo.filename}`);
    }

    job.status = 'COLLECTING';
    job.stageLabel = '正在下载成片并写入项目素材库…';
    const bytes = await this.readWithReconnectGrace(
      job,
      Date.now() + RUNTIME_RECONNECT_GRACE_MS,
      () => readOutputBytes(this.deps.fetcher, job.endpoint, primaryVideo, job.controller.signal),
    );
    this.assertNotCancelled(job);

    if (!bytes.byteLength || !isValidVideoContainerBytes(bytes, media.extension)) {
      throw new ConfirmedVideoFailure(`下载的视频文件头部校验失败：${primaryVideo.filename}`);
    }

    const storagePath = `assets/generated/comfy-video/${job.jobId}.${media.extension}`;
    const outputDir = join(job.projectRoot, 'assets', 'generated', 'comfy-video');
    mkdirSync(outputDir, { recursive: true });
    const absolutePath = join(outputDir, `${job.jobId}.${media.extension}`);
    const hashSha256 = createHash('sha256').update(bytes).digest('hex');
    if (!existsSync(absolutePath)) {
      const partial = `${absolutePath}.partial`;
      writeFileSync(partial, bytes);
      renameSync(partial, absolutePath);
    }
    else if (createHash('sha256').update(readFileSync(absolutePath)).digest('hex') !== hashSha256)
      throw new ConfirmedVideoFailure('同名本地文件与云端视频不一致，无法自动入库。');
    const { width, height, frames } = plan;
    const durationMs = Math.round((frames / 24) * 1000);
    const metadata = JSON.stringify({
      ...plan.metadata,
      promptId,
      sourceOutput: primaryVideo.filename,
    });

    let saved: ComfyVideoJobResult;
    try {
      this.assertNotCancelled(job);
      const db = this.deps.getDb();
      saved = db.transaction(() => {
        const assets = new AssetRepository(db);
        const versions = new AssetVersionRepository(db);
        const asset = assets.create({
          projectId: job.projectId,
          type: 'VIDEO',
          name: `${plan.label || '云端生成视频'}.mp4`,
          description: '通过 Colab ComfyUI 生成的视频素材',
          mimeType: media.mimeType,
          storagePath,
          sizeBytes: bytes.byteLength,
          hashSha256,
          width,
          height,
          durationMs,
          metadata,
          lifecycleState: 'ACTIVE',
          healthState: 'UNKNOWN',
        });
        const version = versions.create({
          assetId: asset.id,
          versionNumber: 1,
          storagePath,
          hashSha256,
          sizeBytes: bytes.byteLength,
          mimeType: media.mimeType,
          width,
          height,
          durationMs,
          createdByOperation: 'GENERATE',
          metadataSnapshot: metadata,
        });
        assets.update(asset.id, { currentVersionId: version.id });
        const result = {
          assetId: asset.id,
          assetVersionId: version.id,
          mimeType: media.mimeType,
          fileName: primaryVideo.filename,
          sizeBytes: bytes.byteLength,
        };
        job.result = result;
        job.status = 'SUCCEEDED';
        job.stageLabel = '视频生成完成，已保存并加入成片列表';
        job.errorMessage = null;
        this.saveJob(job);
        return result;
      })();
    } catch (error) {
      job.result = null;
      try {
        unlinkSync(absolutePath);
      } catch {
        // Ignore best-effort file cleanup failure.
      }
      throw error;
    }

    job.result = saved;
    job.status = 'SUCCEEDED';
    job.stageLabel = '视频生成完成，已保存并加入成片列表';
  }
}
