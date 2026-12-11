import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import type Database from 'better-sqlite3';
import { AssetVersionContentService, ASSET_VERSION_BYTES_LIMITS } from '@hairuibo/asset-core';
import type {
  TelaBackendKind,
  TelaConfig,
  TelaEnqueueJobRequest,
  TelaJobView,
  TelaModelFamily,
  TelaProjectRequest,
  TelaRecipeId,
  TelaRuntimeStateView,
  TelaVideoPostProcessRequest,
} from '@hairuibo/ipc-contracts';
import { resolveTelaWindowOptions, snapTelaH3Frames } from './tela-model-specs';
import { getActiveProjectRef, getSharedProjectSession } from '../ipc/project-session-access';
import { queueProjectMutation } from '../ipc/project-mutation-queue';
import { TelaJobStore, type TelaJobKey, type TelaJobRecord } from './tela-job-store';
import {
  assertTelaPortfolioTarget,
  importTelaVideo,
  MAX_TELA_OUTPUT_BYTES,
  pinTelaReferences,
  readTelaReferences,
  readTelaVideo,
  stageTelaVideo,
  type TelaReferenceImage,
} from './tela-video-media';
import { processTelaVideo, type TelaLocalVideoTools } from './tela-video-post-process';

interface ActiveProject {
  readonly projectId: string;
  readonly sessionId: string;
  readonly projectRoot: string;
  readonly readOnly: boolean;
}

type TelaConnection = {
  readonly endpoint: string;
  readonly checkpoint: string;
  readonly generationRecipe?: TelaRecipeId;
};

interface TelaTransportRuntime {
  state(): TelaRuntimeStateView;
  ensureReady(
    family: TelaModelFamily,
    signal: AbortSignal,
    settings?: { backend: TelaBackendKind; recipe: TelaRecipeId; recover?: boolean },
  ): Promise<TelaConnection>;
  stageFrames(
    jobId: string,
    frames: readonly { bytes: Uint8Array; extension: string }[],
    signal: AbortSignal,
  ): Promise<{ paths: readonly string[]; cleanup: () => Promise<void> }>;
  cleanupFrames?(jobId: string): Promise<void>;
  setAutoStopCountdown(seconds: number | null): void;
  stop(): Promise<TelaRuntimeStateView>;
}

export interface TelaRunnerOptions {
  readonly fetcher?: typeof fetch;
  readonly getActiveProject?: () => ActiveProject | null;
  readonly getDb?: () => Database.Database;
  readonly pollIntervalMs?: number;
  readonly idleCountdownSeconds?: number;
  readonly reconnectTimeoutMs?: number;
}

interface RemoteJob {
  readonly id: string;
  readonly status: 'queued' | 'in_progress' | 'completed' | 'failed';
  readonly model: string;
  readonly size: string;
  readonly frames: number;
  readonly createdAt: number;
  readonly progress: number | null;
}
interface ActiveJob {
  readonly project: ActiveProject;
  readonly key: TelaJobKey;
  readonly controller: AbortController;
}

const dimensions = {
  '16:9': [
    [864, 480],
    [1280, 704],
  ],
  '9:16': [
    [480, 864],
    [704, 1280],
  ],
  '21:9': [
    [960, 416],
    [1344, 576],
  ],
  '1:1': [
    [960, 960],
    [960, 960],
  ],
} as const;
const finalStates = new Set<TelaJobView['status']>(['SUCCEEDED', 'CANCELLED', 'FAILED']);
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/u;

class RemoteHttpError extends Error {
  constructor(readonly status: number) {
    super(`Tela HTTP ${status}`);
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Tela 返回了无法识别的 JSON。');
  }
  return value as Record<string, unknown>;
}

function remoteJob(value: unknown): RemoteJob {
  const data = object(value);
  const id = data['id'];
  const status = data['status'];
  if (
    typeof id !== 'string' ||
    !idPattern.test(id) ||
    (status !== 'queued' &&
      status !== 'in_progress' &&
      status !== 'completed' &&
      status !== 'failed')
  ) {
    throw new Error('Tela 返回了无效的远端任务编号或状态。');
  }
  const progress = data['progress'];
  const model = data['model'];
  const size = data['size'];
  const frames = data['frames'];
  const createdAt = data['created_at'];
  return {
    id,
    status,
    model: typeof model === 'string' ? model : '',
    size: typeof size === 'string' ? size : '',
    frames: typeof frames === 'number' ? frames : 0,
    createdAt: typeof createdAt === 'number' ? createdAt : 0,
    progress:
      typeof progress === 'number' && Number.isFinite(progress)
        ? Math.max(0, Math.min(100, progress))
        : null,
  };
}

function runtimeIdentity(config: TelaConfig, backend: TelaBackendKind): string {
  return JSON.stringify(
    backend === 'COLAB'
      ? [backend, config.colabSessionName, config.colabGpu, config.colabDriveRoot]
      : [backend, config.localBinaryPath, config.localModelsDir, config.localPort],
  );
}

function familyFor(request: TelaEnqueueJobRequest): TelaModelFamily {
  return request.mode === 'r2v' ? 'ref2va' : 'fl2va';
}

function validate(request: TelaEnqueueJobRequest): void {
  if (
    !request.label.trim() ||
    request.label.length > 200 ||
    !request.prompt.trim() ||
    request.prompt.length > 32_768 ||
    !Number.isFinite(request.durationSeconds) ||
    request.durationSeconds < 1 ||
    request.durationSeconds > 30 ||
    (request.seed !== undefined && (!Number.isSafeInteger(request.seed) || request.seed < 0))
  ) {
    throw new Error('请输入有效提示词、任务名称、时长与整数 Seed。');
  }
  const referenceCount = request.referenceAssets?.length ?? 0;
  const hasFrames =
    request.firstFrameAssetId ||
    request.lastFrameAssetId ||
    request.firstFrameAssetVersionId ||
    request.lastFrameAssetVersionId;
  if (request.mode === 't2v' && (hasFrames || referenceCount)) {
    throw new Error('文生视频不接收参考图或首尾帧。');
  }
  if (request.mode === 'r2v' && (hasFrames || referenceCount < 1 || referenceCount > 9)) {
    throw new Error('参考生视频需要按顺序选择 1 至 9 张参考图。');
  }
  if (
    request.mode === 'fl2v' &&
    ((!request.firstFrameAssetId && !request.lastFrameAssetId) || referenceCount ||
      (request.firstFrameAssetVersionId && !request.firstFrameAssetId) ||
      (request.lastFrameAssetVersionId && !request.lastFrameAssetId))
  ) {
    throw new Error('首尾帧模式至少需要首帧或尾帧图片。');
  }
  if (request.aspectRatio !== undefined && !Object.hasOwn(dimensions, request.aspectRatio)) {
    throw new Error('Tela 支持 16:9、9:16、21:9 和 1:1 画幅。');
  }
}

function endpointOrigin(value: string): string {
  const url = new URL(value);
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    throw new Error('Tela 只允许通过本地回环地址连接。');
  }
  return url.origin;
}

function remotePath(id: string): string {
  return `/v1/videos/${encodeURIComponent(id)}`;
}

function submitOptions(
  record: TelaJobRecord,
  connection: TelaConnection,
  references: readonly TelaReferenceImage[],
  framePaths: readonly string[] | undefined,
  runtime: TelaRuntimeStateView,
): Pick<RequestInit, 'body' | 'headers'> {
  const { view, request } = record;
  const { checkpoint, generationRecipe = record.recipe } = connection;
  const family = familyFor(request);
  const base = {
    prompt: request.prompt,
    model: checkpoint,
    width: view.width,
    height: view.height,
    frames: view.frames,
    seed: request.seed ?? 42,
    steps: generationRecipe === 'fast_8s_lora' ? (family === 'ref2va' ? 6 : 8) : 25,
    audio: view.audioPolicy,
    ...resolveTelaWindowOptions(view.frames, { ...runtime.config, backend: view.backend }, runtime.vramTotalMb),
    ...(framePaths && request.firstFrameAssetId ? { first_frame: framePaths[0] } : {}),
    ...(framePaths && request.lastFrameAssetId ? { last_frame: framePaths[request.firstFrameAssetId ? 1 : 0] } : {}),
  };
  if (request.mode !== 'r2v') {
    return { body: JSON.stringify(base), headers: { 'Content-Type': 'application/json' } };
  }
  const form = new FormData();
  for (const [key, value] of Object.entries(base)) {
    form.append(key, String(value));
  }
  references.forEach(({ bytes, mimeType, extension, hashSha256 }, index) => {
    const file = new Blob([Uint8Array.from(bytes)], { type: mimeType });
    form.append('image', file, `picture-${index + 1}-${hashSha256}${extension}`);
  });
  return { body: form };
}

export class TelaVideoRunner {
  private controller: ActiveJob | null = null;
  private held: TelaJobKey | null = null;
  private disposed = false;
  private countdown: ReturnType<typeof setInterval> | undefined;
  private idleStopping = false;
  private readonly fetcher: typeof fetch;
  private readonly getActiveProject: () => ActiveProject | null;
  private readonly getDb: () => Database.Database;
  private readonly pollIntervalMs: number;
  private readonly idleCountdownSeconds: number;
  private readonly reconnectTimeoutMs: number;

  constructor(
    private readonly runtime: TelaTransportRuntime,
    private readonly changed: (job: TelaJobView) => void,
    options: TelaRunnerOptions = {},
  ) {
    this.fetcher = options.fetcher ?? fetch;
    this.getActiveProject = options.getActiveProject ?? getActiveProjectRef;
    this.getDb = options.getDb ?? (() => getSharedProjectSession().getDb());
    this.pollIntervalMs = options.pollIntervalMs ?? 1_000;
    this.idleCountdownSeconds = options.idleCountdownSeconds ?? 15;
    this.reconnectTimeoutMs = options.reconnectTimeoutMs ?? 120_000;
  }

  enqueue(request: TelaEnqueueJobRequest): TelaJobView {
    this.project(request.projectId, true);
    validate(request);
    const db = this.getDb();
    const jobId = request.jobId ?? randomUUID();
    if (!idPattern.test(jobId)) {
      throw new Error('无效的 Tela 任务编号。');
    }
    const store = new TelaJobStore(db);
    const key = { projectId: request.projectId, jobId };
    const existing = store.get(key);
    if (existing) {
      this.resume(request.projectId);
      return existing.view;
    }
    assertTelaPortfolioTarget(db, request);
    const pinned = pinTelaReferences(db, request);
    const { config } = this.runtime.state();
    const recipe = request.recipe ?? config.defaultRecipe;
    const sizePreset = request.sizePreset ?? (recipe === 'fast_8s_lora' ? 'preview' : 'full');
    const ratio = (request.aspectRatio ?? '16:9') as keyof typeof dimensions;
    const [width, height] = dimensions[ratio][sizePreset === 'preview' ? 0 : 1];
    const now = new Date().toISOString();
    const { workId, divisionId, segmentIds, shotId, scope } = request;
    const view: TelaJobView = {
      jobId,
      projectId: request.projectId,
      backend: config.backend,
      mode: request.mode,
      label: request.label.trim(),
      status: 'QUEUED',
      stageLabel: '等待唤醒算力引擎…',
      phase: 'WAITING_RUNTIME',
      promptId: null,
      errorMessage: null,
      result: null,
      remoteJobId: null,
      cancelRequested: false,
      progressPercent: null,
      frames: snapTelaH3Frames(request.durationSeconds),
      width,
      height,
      sizePreset,
      audioPolicy: request.audioPolicy ?? config.defaultAudio,
      createdAt: now,
      updatedAt: now,
      ...(workId ? { workId } : {}),
      ...(divisionId ? { divisionId } : {}),
      ...(segmentIds ? { segmentIds } : {}),
      ...(shotId ? { shotId } : {}),
      ...(scope ? { scope } : {}),
      ...(pinned.prompt ? { prompt: pinned.prompt } : {}),
      ...(pinned.aspectRatio ? { aspectRatio: pinned.aspectRatio } : {}),
      ...(pinned.referenceAssets?.length ? { referenceAssets: pinned.referenceAssets } : {}),
      ...(pinned.firstFrameAssetId ? { firstFrameAssetId: pinned.firstFrameAssetId } : {}),
      ...(pinned.firstFrameAssetVersionId
        ? { firstFrameAssetVersionId: pinned.firstFrameAssetVersionId }
        : {}),
      ...(pinned.lastFrameAssetId ? { lastFrameAssetId: pinned.lastFrameAssetId } : {}),
      ...(pinned.lastFrameAssetVersionId
        ? { lastFrameAssetVersionId: pinned.lastFrameAssetVersionId }
        : {}),
    };
    const record = { view, request: pinned, recipe, runtimeIdentity: null, submission: null };
    this.cancelCountdown();
    store.save(record);
    this.changed(view);
    this.resume(request.projectId);
    return view;
  }

  status(key: TelaJobKey): TelaJobView {
    this.project(key.projectId);
    const result = this.record(new TelaJobStore(this.getDb()), key).view;
    this.resume(key.projectId);
    return result;
  }

  list({ projectId }: TelaProjectRequest): TelaJobView[] {
    this.project(projectId);
    const result = new TelaJobStore(this.getDb()).list(projectId);
    this.resume(projectId);
    return result;
  }

  async postProcess(request: TelaVideoPostProcessRequest, tools: TelaLocalVideoTools): Promise<TelaJobView> {
    const project = this.project(request.projectId, true);
    const db = this.getDb();
    const source = this.record(new TelaJobStore(db), request);
    const original = source.view.result;
    if (source.view.status !== 'SUCCEEDED' || !original) throw new Error('请选择已完成的 Tela 成片。');
    const content = new AssetVersionContentService(db, {
      projectRoot: project.projectRoot,
      limits: { ...ASSET_VERSION_BYTES_LIMITS, maxFileBytes: MAX_TELA_OUTPUT_BYTES, maxInFlightBytes: MAX_TELA_OUTPUT_BYTES },
    });
    const { bytes: sourceBytes } = await content.readExactVersion({
      projectId: request.projectId, assetId: original.assetId, assetVersionId: original.assetVersionId,
    }, { signal: tools.signal });
    const { bytes, width, height } = await processTelaVideo(sourceBytes, source.view, request, tools);
    const jobId = randomUUID();
    const suffix = request.effect === 'upscale' ? 'AI 超分 2×' : '人脸放大';
    const now = new Date().toISOString();
    const view: TelaJobView = {
      ...source.view,
      jobId, width, height, label: source.view.label + ' · ' + suffix,
      backend: 'LOCAL', remoteJobId: null, promptId: null,
      stageLabel: '后处理成片已校验并入库', createdAt: now, updatedAt: now,
      result: null,
    };
    const output = await stageTelaVideo(project.projectRoot, jobId, bytes, tools.signal);
    let derived: TelaJobView;
    try {
      derived = await queueProjectMutation(request.projectId, () => {
        tools.signal.throwIfAborted();
        if (this.project(request.projectId, true).sessionId !== project.sessionId) {
          throw new Error('项目已切换，请在原项目重试后处理。');
        }
        return db.transaction(() => {
          const result = importTelaVideo(db, view, source.request, bytes, output, 'Tela ' + suffix);
          const record = {
            ...source,
            view: { ...view, result },
            request: { ...source.request, jobId, label: view.label },
            submission: null,
            runtimeIdentity: null,
          };
          new TelaJobStore(db).save(record);
          return record.view;
        })();
      });
    } catch (error) {
      await rm(output.absolutePath, { force: true });
      throw error;
    }
    this.changed(derived);
    return derived;
  }

  cancel(key: TelaJobKey): TelaJobView {
    this.project(key.projectId, true);
    const db = this.getDb();
    const record = this.record(new TelaJobStore(db), key);
    if (finalStates.has(record.view.status)) {
      return record.view;
    }
    const submitted = record.submission || record.view.remoteJobId;
    if (!submitted && this.controller?.key.jobId !== key.jobId) {
      this.update(db, record, {
        status: 'CANCELLED',
        cancelRequested: true,
        phase: undefined,
        stageLabel: '已取消',
      });
    } else {
      this.update(db, record, { cancelRequested: true, stageLabel: '正在请求取消…' });
      if (!submitted) {
        this.controller?.controller.abort();
      }
    }
    this.resume(key.projectId);
    return record.view;
  }

  retry(key: TelaJobKey): TelaJobView {
    this.project(key.projectId, true);
    const db = this.getDb();
    const record = this.record(new TelaJobStore(db), key);
    if (record.view.status !== 'FAILED' && record.view.status !== 'CANCELLED') {
      return record.view;
    }
    const unsettled =
      record.submission !== null ||
      (record.view.remoteJobId !== null && record.view.status === 'FAILED');
    this.update(db, record, {
      status: unsettled ? 'EXECUTING' : 'QUEUED',
      phase: unsettled ? undefined : 'WAITING_RUNTIME',
      stageLabel: unsettled ? '正在对账已有任务…' : '等待唤醒算力引擎…',
      errorMessage: null,
      cancelRequested: unsettled ? record.view.cancelRequested : false,
      progressPercent: null,
      ...(unsettled ? {} : { promptId: null, remoteJobId: null }),
    });
    this.cancelCountdown();
    this.resume(key.projectId);
    return record.view;
  }

  delete(key: TelaJobKey): { readonly deleted: true; readonly jobId: string } {
    this.project(key.projectId, true);
    const db = this.getDb();
    const store = new TelaJobStore(db);
    const record = this.record(store, key);
    if (!finalStates.has(record.view.status) || this.controller?.key.jobId === key.jobId) {
      throw new Error('运行中或排队中的任务请先取消后再删除。');
    }
    if (this.held?.projectId === key.projectId && this.held.jobId === key.jobId) {
      this.held = null;
    }
    if (record.request.mode === 'fl2v') {
      void this.runtime.cleanupFrames?.(key.jobId).catch(() => undefined);
    }
    store.delete(key);
    return { deleted: true, jobId: key.jobId };
  }

  resume(projectId: string): void {
    if (
      this.disposed ||
      this.controller ||
      this.idleStopping ||
      (this.held && this.held.projectId !== projectId)
    ) {
      return;
    }
    const project = this.getActiveProject();
    if (!project || project.projectId !== projectId || project.readOnly) {
      return;
    }
    const db = this.getDb();
    const store = new TelaJobStore(db);
    const record = this.held ? store.get(this.held) : store.next(projectId);
    if (!record || finalStates.has(record.view.status)) {
      return;
    }
    this.cancelCountdown();
    const active: ActiveJob = {
      project,
      key: { projectId, jobId: record.view.jobId },
      controller: new AbortController(),
    };
    this.controller = active;
    if (record.submission || record.view.remoteJobId) {
      this.held = active.key;
    }
    void this.process(active, db, record)
      .finally(() => {
        this.controller = null;
        const current = this.getActiveProject();
        if (current && !current.readOnly && !this.disposed) {
          this.resume(current.projectId);
        }
        if (!this.isBusy() && !this.disposed) {
          this.startCountdown(record.view.backend);
        }
      })
      .catch(() => {
        console.warn('[tela] queue update failed');
      });
  }

  isBusy(): boolean {
    return Boolean(this.controller || this.held || this.idleStopping);
  }

  canSaveConfig(config: TelaConfig): boolean {
    if (this.controller || this.idleStopping) {
      return false;
    }
    if (!this.held) {
      return true;
    }
    if (this.getActiveProject()?.projectId !== this.held.projectId) {
      return false;
    }
    const record = new TelaJobStore(this.getDb()).get(this.held);
    return Boolean(
      record &&
      config.backend === record.view.backend &&
      record.runtimeIdentity === runtimeIdentity(config, record.view.backend),
    );
  }

  pauseProject(): void {
    this.controller?.controller.abort();
  }

  dispose(): void {
    this.disposed = true;
    this.pauseProject();
    this.cancelCountdown();
  }

  private project(projectId: string, write = false): ActiveProject {
    const current = this.getActiveProject();
    if (current?.projectId !== projectId) {
      throw new Error('请打开任务所属的项目。');
    }
    if (write && current.readOnly) {
      throw new Error('当前项目为只读，无法修改 Tela 任务。');
    }
    return current;
  }

  private requireActive(active: ActiveJob): void {
    active.controller.signal.throwIfAborted();
    const current = this.getActiveProject();
    if (
      current?.sessionId !== active.project.sessionId ||
      current.projectId !== active.project.projectId ||
      current.readOnly
    ) {
      active.controller.abort();
      active.controller.signal.throwIfAborted();
    }
  }

  private record(store: TelaJobStore, key: TelaJobKey): TelaJobRecord {
    const result = store.get(key);
    if (!result) {
      throw new Error('当前项目中找不到此 Tela 任务。');
    }
    return result;
  }

  private update(
    db: Database.Database,
    record: TelaJobRecord,
    changes: Omit<Partial<TelaJobView>, 'phase'> & { phase?: TelaJobView['phase'] | undefined },
    notify = true,
  ): void {
    const { phase, ...rest } = changes;
    const { phase: previousPhase, ...previous } = record.view;
    const selectedPhase = Object.hasOwn(changes, 'phase') ? phase : previousPhase;
    const latest = new TelaJobStore(db).get(record.view)?.view;
    record.view = {
      ...previous,
      cancelRequested: latest?.cancelRequested ?? previous.cancelRequested,
      ...rest,
      ...(selectedPhase ? { phase: selectedPhase } : {}),
      updatedAt: new Date().toISOString(),
    };
    new TelaJobStore(db).save(record);
    if (notify) {
      this.changed(record.view);
    }
  }

  private async request(
    endpoint: string,
    path: string,
    signal: AbortSignal,
    options: RequestInit = {},
    timeout = 12_000,
  ): Promise<Response> {
    return this.fetcher(endpoint + path, {
      ...options,
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
      redirect: 'error',
    });
  }

  private async json(response: Response, status: number): Promise<unknown> {
    if (response.status !== status) {
      await response.body?.cancel();
      throw new RemoteHttpError(response.status);
    }
    return response.json() as Promise<unknown>;
  }

  private async listRemote(endpoint: string, signal: AbortSignal): Promise<RemoteJob[]> {
    const value = object(await this.json(await this.request(endpoint, '/v1/videos', signal), 200))[
      'data'
    ];
    if (!Array.isArray(value)) {
      throw new Error('Tela 无法返回视频任务列表。');
    }
    return value.map((item: unknown) => remoteJob(item));
  }

  private async deleteRemote(endpoint: string, id: string, signal: AbortSignal): Promise<number> {
    const result = await this.request(endpoint, remotePath(id), signal, { method: 'DELETE' });
    await result.body?.cancel();
    return result.status;
  }

  private async connect(
    record: TelaJobRecord,
    signal: AbortSignal,
    recover: boolean,
  ): Promise<TelaConnection> {
    const config = this.runtime.state().config;
    const currentIdentity = runtimeIdentity(config, record.view.backend);
    if (record.runtimeIdentity !== null && record.runtimeIdentity !== currentIdentity) {
      throw new Error('Tela 运行时配置已变更，请恢复原运行时配置后重新连接此任务。');
    }
    const connection = await this.runtime.ensureReady(
      familyFor(record.request),
      signal,
      { backend: record.view.backend, recipe: record.recipe, ...(recover ? { recover } : {}) },
    );
    return { ...connection, endpoint: endpointOrigin(connection.endpoint) };
  }

  private async process(
    active: ActiveJob,
    db: Database.Database,
    record: TelaJobRecord,
  ): Promise<void> {
    const signal = active.controller.signal;
    let temporary: Awaited<ReturnType<TelaTransportRuntime['stageFrames']>> | undefined;
    let endpoint = '';
    let safeToRelease = false;
    try {
      this.requireActive(active);
      const resumeSubmitted = Boolean(record.submission || record.view.remoteJobId);
      if (!resumeSubmitted) {
        this.update(db, record, {
          status: 'PREPARING',
          phase: 'WAITING_RUNTIME',
          stageLabel: '正在唤醒算力引擎…',
        });
      }
      const connection = await this.connect(record, signal, resumeSubmitted);
      endpoint = connection.endpoint;
      const { checkpoint } = connection;
      this.requireActive(active);
      if (!resumeSubmitted) {
        const cancelled = this.record(new TelaJobStore(db), active.key).view.cancelRequested;
        if (cancelled) {
          this.update(db, record, {
            status: 'CANCELLED',
            cancelRequested: true,
            phase: undefined,
            stageLabel: '已取消',
          });
          return;
        }
        this.update(db, record, {
          frames: snapTelaH3Frames(record.request.durationSeconds),
          phase: undefined, stageLabel: '正在准备参考图与提交参数…',
        });
        const refs = await readTelaReferences(
          db,
          active.project.projectRoot,
          record.request,
          signal,
        );
        if (record.request.mode === 'fl2v') {
          temporary = await this.runtime.stageFrames(record.view.jobId, refs, signal);
        }
        const input = submitOptions(record, connection, refs, temporary?.paths, this.runtime.state());
        const previous = await this.listRemote(endpoint, signal);
        this.requireActive(active);
        record.runtimeIdentity = runtimeIdentity(this.runtime.state().config, record.view.backend);
        record.submission = { previousIds: previous.map(({ id }) => id), startedAt: Date.now() };
        this.held = active.key;
        this.update(db, record, { status: 'EXECUTING', stageLabel: '正在提交 Tela 渲染任务…' });
        try {
          const response = await this.request(
            endpoint,
            '/v1/videos',
            signal,
            { method: 'POST', ...input },
            300_000,
          );
          const accepted = remoteJob(await this.json(response, 202));
          this.requireActive(active);
          record.submission = null;
          this.update(db, record, {
            remoteJobId: accepted.id,
            promptId: accepted.id,
            stageLabel: '已提交 Tela 渲染',
          });
        } catch (error) {
          this.requireActive(active);
          if (error instanceof RemoteHttpError && error.status >= 400 && error.status < 500) {
            record.submission = null;
            safeToRelease = true;
            throw error;
          }
          this.update(db, record, { stageLabel: '提交回执未收到，正在核对远端队列…' });
        }
      } else {
        this.held = active.key;
      }
      let retryUntil = Date.now() + this.reconnectTimeoutMs;
      let warnedCancel = false;
      for (;;) {
        this.requireActive(active);
        const isCancelled = this.record(new TelaJobStore(db), active.key).view.cancelRequested;
        const id = record.view.remoteJobId;
        let remote: RemoteJob;
        try {
          if (id) {
            if (isCancelled && !warnedCancel) {
              const cancelled = await this.deleteRemote(endpoint, id, signal);
              this.requireActive(active);
              if (cancelled === 200 || cancelled === 404) {
                safeToRelease = true;
                this.update(db, record, { status: 'CANCELLED', stageLabel: '已取消' });
                return;
              }
              if (cancelled === 409) {
                warnedCancel = true;
              } else {
                throw new RemoteHttpError(cancelled);
              }
            }
            remote = remoteJob(
              await this.json(await this.request(endpoint, remotePath(id), signal), 200),
            );
            if (remote.id !== id) {
              throw new Error('Tela 返回了其他任务的回执，无法确认当前渲染。');
            }
          } else {
            const matches = (await this.listRemote(endpoint, signal)).filter((candidate) => {
              const submission = record.submission;
              return (
                submission &&
                !submission.previousIds.includes(candidate.id) &&
                (!candidate.createdAt ||
                  candidate.createdAt >= Math.floor(submission.startedAt / 1_000) - 2) &&
                candidate.model === checkpoint &&
                candidate.frames === record.view.frames &&
                candidate.size === `${record.view.width}x${record.view.height}`
              );
            });
            if (matches.length !== 1 || !matches[0]) {
              throw new Error(
                matches.length
                  ? '存在多个可能的远端任务，尚不能安全完成对账。'
                  : '尚未在远端找到对应的提交记录。',
              );
            }
            remote = matches[0];
            this.requireActive(active);
            record.submission = null;
            this.update(db, record, { remoteJobId: remote.id, promptId: remote.id });
          }
          retryUntil = Date.now() + this.reconnectTimeoutMs;
        } catch (error) {
          this.requireActive(active);
          if (id && error instanceof RemoteHttpError && error.status === 404) {
            safeToRelease = true;
            this.update(db, record, { remoteJobId: null, promptId: null });
            throw new Error('Tela 服务中已找不到原渲染任务，可重新提交。', { cause: error });
          }
          if (Date.now() >= retryUntil) {
            throw error;
          }
          if (
            error instanceof TypeError ||
            (error instanceof Error && error.name === 'TimeoutError')
          ) {
            try {
              endpoint = (await this.connect(record, signal, true)).endpoint;
            } catch (reconnectError) {
              if (
                reconnectError instanceof Error &&
                reconnectError.name === 'TelaRuntimeGoneError'
              ) {
                throw reconnectError;
              }
              // Keep the remote slot; reconnection or status polling may recover without resubmitting.
            }
          }
          await wait(this.pollIntervalMs, undefined, { signal });
          continue;
        }
        this.requireActive(active);
        if (remote.status === 'completed' || remote.status === 'failed') {
          safeToRelease = true;
          if (this.record(new TelaJobStore(db), active.key).view.cancelRequested) {
            const deleted = await this.deleteRemote(endpoint, remote.id, signal);
            this.requireActive(active);
            if (deleted !== 200 && deleted !== 404) {
              safeToRelease = false;
              throw new RemoteHttpError(deleted);
            }
            this.update(db, record, { status: 'CANCELLED', stageLabel: '已取消并清理远端成片' });
            return;
          }
          if (remote.status === 'failed') {
            await this.deleteRemote(endpoint, remote.id, signal).catch(() => undefined);
            this.requireActive(active);
            this.update(db, record, { remoteJobId: null, promptId: null });
            throw new Error('Tela 渲染失败，请检查引擎状态与日志后重试。');
          }
          const expected = `${record.view.width}x${record.view.height}`;
          if (remote.frames !== record.view.frames || remote.size !== expected) {
            throw new Error('Tela 返回的帧数或分辨率与提交规格不一致。');
          }
          await this.collect(active, db, record, endpoint, remote.id, checkpoint);
          return;
        }
        const stageLabel = warnedCancel
          ? 'GPU 正在渲染当前镜头（不可强杀），完成后将自动清理且不覆盖作品集'
          : remote.status === 'queued'
            ? '已在 Tela 队列等候…'
            : 'GPU 正在渲染当前镜头…';
        if (
          record.view.stageLabel !== stageLabel ||
          record.view.progressPercent !== remote.progress
        ) {
          this.update(db, record, {
            status: 'EXECUTING',
            stageLabel,
            progressPercent: remote.progress,
          });
        }
        await wait(this.pollIntervalMs, undefined, { signal });
      }
    } catch (error) {
      const current = this.getActiveProject();
      if (this.disposed || current?.sessionId !== active.project.sessionId || current.readOnly) {
        return;
      }
      if (error instanceof Error && error.name === 'TelaRuntimeGoneError') {
        record.submission = null;
        safeToRelease = true;
        this.update(db, record, { remoteJobId: null, promptId: null });
      }
      const latest = this.record(new TelaJobStore(db), active.key).view;
      const wasSubmitted = Boolean(record.submission || record.view.remoteJobId);
      if (latest.cancelRequested && !wasSubmitted) {
        this.update(db, record, { status: 'CANCELLED', phase: undefined, stageLabel: '已取消' });
      } else if (!signal.aborted) {
        const text = error instanceof Error ? error.message : String(error);
        this.update(db, record, {
          status: 'FAILED',
          phase: undefined,
          stageLabel:
            wasSubmitted && !safeToRelease ? '等待对账，重试会继续查询原任务' : 'Tela 任务失败',
          errorMessage: text.slice(0, 400),
        });
      }
    } finally {
      if (safeToRelease) {
        const id = record.view.remoteJobId;
        if (id && endpoint && record.view.status !== 'CANCELLED') {
          // Do not delete a completed result that failed to import. A retry can download it again.
          if (record.view.status === 'SUCCEEDED') {
            await this.deleteRemote(endpoint, id, AbortSignal.timeout(5_000)).catch(
              () => undefined,
            );
          }
        }
      }
      if (safeToRelease || (!record.submission && !record.view.remoteJobId)) {
        if (temporary) {
          await temporary.cleanup().catch(() => undefined);
        } else if (record.request.mode === 'fl2v' && safeToRelease) {
          await this.runtime.cleanupFrames?.(record.view.jobId).catch(() => undefined);
        }
        this.held = null;
      }
    }
  }

  private async collect(
    active: ActiveJob,
    db: Database.Database,
    record: TelaJobRecord,
    endpoint: string,
    id: string,
    checkpoint: string,
  ): Promise<void> {
    const signal = active.controller.signal;
    this.update(db, record, {
      status: 'COLLECTING',
      stageLabel: '正在下载、校验并入库成片…',
      progressPercent: 100,
    });
    const response = await this.request(endpoint, remotePath(id) + '/content', signal, {}, 300_000);
    if (!response.ok) {
      await response.body?.cancel();
      throw new RemoteHttpError(response.status);
    }
    const bytes = await readTelaVideo(response, signal);
    this.requireActive(active);
    const output = await stageTelaVideo(
      active.project.projectRoot,
      record.view.jobId,
      bytes,
      signal,
    );
    try {
      this.requireActive(active);
      const latest = this.record(new TelaJobStore(db), active.key).view;
      if (latest.cancelRequested) {
        const deleted = await this.deleteRemote(endpoint, id, signal);
        this.requireActive(active);
        if (deleted !== 200 && deleted !== 404) {
          throw new RemoteHttpError(deleted);
        }
        this.update(db, record, { status: 'CANCELLED', stageLabel: '已取消并清理远端成片' });
        await rm(output.absolutePath, { force: true });
        return;
      }
      db.transaction(() => {
        const result = importTelaVideo(db, record.view, record.request, bytes, output, checkpoint);
        this.update(
          db,
          record,
          {
            status: 'SUCCEEDED',
            result,
            stageLabel: '成片已校验并入库',
            errorMessage: null,
          },
          false,
        );
      })();
    } catch (error) {
      await rm(output.absolutePath, { force: true }).catch(() => undefined);
      throw error;
    }
    this.changed(record.view);
  }

  private cancelCountdown(): void {
    if (this.countdown !== undefined) {
      clearInterval(this.countdown);
      this.countdown = undefined;
      this.runtime.setAutoStopCountdown(null);
    }
  }

  private startCountdown(lastBackend: TelaBackendKind): void {
    if (
      lastBackend !== 'COLAB' ||
      !this.runtime.state().config.autoStopColabOnIdle ||
      this.runtime.state().stage !== 'READY' ||
      this.countdown !== undefined
    ) {
      return;
    }
    let remaining = this.idleCountdownSeconds;
    this.runtime.setAutoStopCountdown(remaining);
    this.countdown = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        this.runtime.setAutoStopCountdown(remaining);
        return;
      }
      this.cancelCountdown();
      const project = this.getActiveProject();
      if (project) {
        this.resume(project.projectId);
      }
      if (this.controller || this.held || !this.runtime.state().config.autoStopColabOnIdle) {
        return;
      }
      this.idleStopping = true;
      void this.runtime
        .stop()
        .catch(() => undefined)
        .finally(() => {
          this.idleStopping = false;
          const current = this.getActiveProject();
          if (current) {
            this.resume(current.projectId);
          }
        });
    }, 1_000);
    this.countdown.unref();
  }
}
