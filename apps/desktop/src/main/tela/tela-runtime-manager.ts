import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { z } from 'zod';
import { TELA_MAX_FRAMES } from '@hairuibo/ipc-contracts';
import type {
  TelaBackendKind,
  TelaConfig,
  TelaLocalInstallRequest,
  TelaModelFamily,
  TelaRecipeId,
  TelaRepoFileStatus,
  TelaRuntimeStage,
  TelaRuntimeStateView,
} from '@hairuibo/ipc-contracts';
import type { ColabCliService } from '../colab/colab-cli-service';
import { sanitizeCliLogLine } from '../colab/colab-parsers';
import { buildTelaColdStartScript, buildTelaDrivePrepareScript } from './tela-colab-scripts';
import { installLocalTela, localTelaMedia, localTelaUpscalerPath } from './tela-local-install';
import {
  serveArguments,
  TELA_CHECKPOINTS,
  TELA_COLAB_LOCAL_PORT,
  TELA_FAST_LORAS,
  TELA_INT8_CHECKPOINTS,
  TELA_REMOTE_PORT,
  TELA_REMOTE_RUNTIME,
  validateDriveRoot,
} from './tela-model-specs';

const DEFAULT_CONFIG: TelaConfig = {
  backend: 'COLAB',
  colabGpu: 'L4',
  colabSessionName: 'hairuibo-tela',
  colabDriveRoot: '/content/drive/MyDrive/Hairuibo-Tela',
  reuseExistingComfyDriveModels: true,
  autoStopColabOnIdle: true,
  enableSpark: true,
  localBinaryPath: '',
  localModelsDir: '',
  localPort: 18766,
  localVramBudgetGb: null,
  defaultRecipe: 'fast_8s_lora',
  defaultAudio: 'generate',
};
const STAGE_LABEL: Record<TelaRuntimeStage, string> = {
  IDLE: 'Tela 算力引擎未启动',
  PROVISIONING_COLAB: '正在申请 Colab GPU…',
  WAITING_DRIVE_AUTH: '等待完成 Google Drive 授权…',
  SYNCING_MODELS: '正在同步模型到 NVMe…',
  STARTING_SERVER: '正在启动 Tela…',
  STARTING_TUNNEL: '正在建立 Tela SSH 隧道…',
  READY: 'Tela 已就绪',
  STOPPING: '正在停止 Tela…',
  ERROR: 'Tela 操作未完成',
};
const MAX_TELA_LOGS = 100;
const REMOTE_TIMEOUT_MS = 900_000;
const MODEL_PREP_TIMEOUT_MS = 7_200_000;
const LOCAL_HEALTH_TIMEOUT_MS = 180_000;
const FIRST_LAST_LIMIT_BYTES = 16 * 1024 * 1024;

type Health = {
  readonly status?: unknown;
  readonly version?: unknown;
  readonly gpu?: unknown;
  readonly vram_free_mb?: unknown;
  readonly vram_total_mb?: unknown;
  readonly jobs_queued?: unknown;
  readonly jobs_in_progress?: unknown;
};
type DoctorReport = {
  readonly ok?: unknown;
  readonly gpu?: {
    readonly cc?: unknown;
    readonly name?: unknown;
    readonly vram_free_mb?: unknown;
    readonly vram_total_mb?: unknown;
  };
};
type ActiveRuntime = {
  readonly backend: TelaBackendKind;
  readonly recipe: TelaRecipeId;
  readonly generationRecipe?: TelaRecipeId;
  readonly family: TelaModelFamily;
  readonly endpoint: string;
  readonly checkpoint: string;
  readonly session: string | null;
};

const telaConfigSchema = z.object({
  backend: z.enum(['COLAB', 'LOCAL']),
  colabGpu: z.enum(['L4', 'G4']),
  colabSessionName: z.string().regex(/^[-A-Za-z0-9_]{1,32}$/u),
  colabDriveRoot: z.string(),
  reuseExistingComfyDriveModels: z.boolean(),
  autoStopColabOnIdle: z.boolean(),
  enableSpark: z.boolean().default(true),
  localBinaryPath: z.string(),
  localModelsDir: z.string(),
  localPort: z.number().int().min(1024).max(65535),
  localVramBudgetGb: z.number().min(3).max(128).nullable(),
  defaultRecipe: z.enum(['fast_8s_lora', 'quality_25s']),
  defaultAudio: z.enum(['generate', 'none', 'forced']),
});

function normalizeConfig(input: unknown): TelaConfig {
  const { success, data: value } = telaConfigSchema.safeParse(input);
  if (!success) {
    throw new Error('Tela 配置不正确，请检查 GPU、实例名称、端口和配方。');
  }
  const localModelsDir = value.localModelsDir.trim();
  return {
    ...value,
    localModelsDir: isAbsolute(localModelsDir) &&
      ['diffusion_models', 'text_encoders', 'vae', 'loras'].includes(basename(localModelsDir).toLowerCase())
      ? dirname(localModelsDir)
      : localModelsDir,
    colabDriveRoot: validateDriveRoot(value.colabDriveRoot),
  };
}

export function isCompatibleTelaVersion(value: unknown): boolean {
  const version = typeof value === 'string'
    ? /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[\w.-]+)?(?:\+[\w.-]+)?$/u.exec(value)
    : null;
  if (!version) return false;
  const major = Number(version[1]);
  const minor = Number(version[2]);
  const patch = Number(version[3]);
  return major > 0 || minor > 5 || (minor === 5 && (patch > 1 || (patch === 1 && !version[4])));
}

function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export async function localCheckpoints(root: string): Promise<Record<TelaModelFamily, string | null>> {
  const find = async (family: TelaModelFamily): Promise<string | null> => {
    for (const name of [TELA_INT8_CHECKPOINTS[family], TELA_CHECKPOINTS[family]]) {
      const file = await stat(join(root, 'diffusion_models', name)).catch((error: unknown) => {
        if (typeof error !== 'object' || !error || !('code' in error) || error.code !== 'ENOENT') {
          throw error;
        }
        return null;
      });
      if (file?.isFile() && file.size > 0) return name;
    }
    return null;
  };
  return { fl2va: await find('fl2va'), ref2va: await find('ref2va') };
}

function checkpointSummary(files: Record<TelaModelFamily, string | null>): string {
  return (['fl2va', 'ref2va'] as const)
    .map((family) => {
      const name = files[family];
      const format = name === TELA_INT8_CHECKPOINTS[family] ? 'INT8' : 'INT4';
      return family.toUpperCase() + (name ? ' ' + format : ' 未找到');
    })
    .join('，');
}

function localRecoveryError(child: ChildProcess | null): Error {
  if (child && child.exitCode === null && child.signalCode === null) {
    return new Error('原本地 Tela 运行时暂时无法连接。');
  }
  return Object.assign(new Error('原本地 Tela 运行时已关闭，无法恢复已提交任务。'), {
    name: 'TelaRuntimeGoneError',
  });
}

function safeJobName(id: string): string {
  if (!/^[A-Za-z0-9_-]{1,120}$/u.test(id)) {
    throw new Error('Tela 首尾帧任务编号不合法。');
  }
  return id;
}

function safeExtension(extension: string): string {
  const fileExtension = extension.toLowerCase().replace(/^\./u, '');
  if (!['jpg', 'jpeg', 'png', 'webp'].includes(fileExtension)) {
    throw new Error('Tela 首尾帧只支持 JPG、PNG 与 WebP。');
  }
  return fileExtension;
}

function parseMarker<TValue>(output: string, name: string): TValue | undefined {
  const line = output
    .split(/\r?\n/u)
    .reverse()
    .find((value) => value.startsWith(name + '='));
  if (!line) {
    return undefined;
  }
  try {
    return JSON.parse(line.slice(name.length + 1)) as TValue;
  } catch {
    return undefined;
  }
}

function ownedFrameScript(
  jobId: string,
  files: readonly { data: string; hash: string; name: string }[] | null,
): string {
  const ownership = JSON.stringify(`${TELA_REMOTE_RUNTIME}/tmp/${jobId}`);
  const source = files ? JSON.stringify(JSON.stringify(files)) : 'None';
  return `import base64, hashlib, json, pathlib, os, shutil
root = pathlib.Path(${ownership})
files = ${source}
if files is None:
    shutil.rmtree(root, ignore_errors=True)
else:
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    for file in json.loads(files):
        data = base64.b64decode(file["data"], validate=True)
        if hashlib.sha256(data).hexdigest() != file["hash"]:
            raise RuntimeError("首尾帧 SHA-256 核验失败")
        partial = root / (file["name"] + ".partial")
        try:
            partial.write_bytes(data)
            os.replace(partial, root / file["name"])
        finally:
            partial.unlink(missing_ok=True)
print("TELA_STAGE_OK")
`;
}

export class TelaRuntimeManager {
  private readonly root: string;
  private readonly loaded: Promise<void>;
  private readonly lifetime = new AbortController();
  private config: TelaConfig = DEFAULT_CONFIG;
  private stage: TelaRuntimeStage = 'IDLE';
  private stageLabel = STAGE_LABEL.IDLE;
  private operation: AbortController | null = null;
  private installAbort: AbortController | null = null;
  private localInstall: TelaRuntimeStateView['localInstall'];
  private active: ActiveRuntime | null = null;
  private localProcess: ChildProcess | null = null;
  private lastColabSession: string | null = null;
  private repoFiles: readonly TelaRepoFileStatus[] = [];
  private lastError: string | null = null;
  private gpuName: string | null = null;
  private smArch: string | null = null;
  private vramUsedMb: number | null = null;
  private vramTotalMb: number | null = null;
  private autoStopCountdownSec: number | null = null;
  private logs: TelaRuntimeStateView['logs'] = [];
  private nextLog = 1;
  private readonly stagedSessions = new Map<string, string>();
  private readonly telemetry: ReturnType<typeof setInterval>;

  constructor(
    userDataDir: string,
    private readonly colab: ColabCliService,
    private readonly changed: (state: TelaRuntimeStateView) => void,
  ) {
    this.root = join(userDataDir, 'tela-runtime');
    this.loaded = readFile(this.settingsPath(), 'utf8')
      .then((raw) => {
        const persisted = JSON.parse(raw) as Partial<TelaConfig> & { enableSparkLongVideo?: boolean };
        this.config = normalizeConfig({
          ...DEFAULT_CONFIG,
          ...persisted,
          enableSpark: persisted.enableSpark ?? persisted.enableSparkLongVideo ?? true,
        });
        this.emit();
      })
      .catch(() => undefined);
    this.telemetry = setInterval(() => {
      const active = this.active;
      if (active && !this.operation) {
        void this.health(active.endpoint)
          .then((health) => {
            if (health && this.active === active && this.readHealth(health)) {
              this.emit();
            }
          })
          .catch(() => undefined);
      }
    }, 5_000);
    this.telemetry.unref();
  }

  private settingsPath(): string {
    return join(this.root, 'config.json');
  }

  ready(): Promise<void> {
    return this.loaded;
  }

  state(): TelaRuntimeStateView {
    const view = this.colab.view();
    return {
      config: this.config,
      stage: this.stage,
      stageLabel: this.stageLabel,
      busy: this.operation !== null,
      activeFamily: this.active?.family ?? null,
      maxVideoFrames: TELA_MAX_FRAMES,
      endpointUrl: this.active?.endpoint ?? null,
      gpuName: this.gpuName,
      smArch: this.smArch,
      vramUsedMb: this.vramUsedMb,
      vramTotalMb: this.vramTotalMb,
      colabRemainingCu: view.usage.balance,
      driveAuthUrl: this.stage === 'WAITING_DRIVE_AUTH' ? view.driveAuthUrl : null,
      autoStopCountdownSec: this.autoStopCountdownSec,
      repoFiles: this.repoFiles,
      lastError: this.lastError,
      ...(this.localInstall ? { localInstall: this.localInstall } : {}),
      logs: this.logs,
    };
  }

  async saveConfig(config: TelaConfig): Promise<TelaRuntimeStateView> {
    await this.exclusive(async (signal) => {
      const normalized = normalizeConfig(config);
      const active = this.active;
      const restartForSpark = active && normalized.enableSpark !== this.config.enableSpark;
      if (
        this.active &&
        (normalized.localPort !== this.config.localPort ||
          normalized.localBinaryPath !== this.config.localBinaryPath ||
          normalized.localModelsDir !== this.config.localModelsDir ||
          normalized.localVramBudgetGb !== this.config.localVramBudgetGb ||
          normalized.colabSessionName !== this.config.colabSessionName ||
          normalized.colabGpu !== this.config.colabGpu)
      ) {
        throw new Error('请先停止当前 Tela 运行时，再修改连接设置。');
      }
      if (restartForSpark) this.assertIdle(await this.health(active.endpoint, signal));
      await this.persistConfig(normalized);
      if (restartForSpark) {
        this.active = null;
        if (active.backend === 'LOCAL') {
          await this.releaseLocal();
          this.active = await this.startLocal(active.family, active.recipe, false, signal);
        } else {
          this.colab.disconnectTelaTunnel();
          this.active = await this.startColab(active.family, active.recipe, false, signal);
        }
        this.setStage('READY');
      }
    });
    return this.state();
  }

  private async persistConfig(config: TelaConfig): Promise<void> {
    await mkdir(this.root, { recursive: true });
    const temporary = join(this.root, `config-${randomUUID()}.partial`);
    try {
      await writeFile(temporary, JSON.stringify(config), { flag: 'wx', mode: 0o600 });
      await rename(temporary, this.settingsPath());
      this.config = config;
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  }

  async installLocal(request: TelaLocalInstallRequest): Promise<TelaRuntimeStateView> {
    if (this.installAbort) throw new Error('本地安装正在进行。');
    const controller = new AbortController();
    this.installAbort = controller;
    try {
      await this.exclusive(async (signal) => {
        if (this.config.backend !== 'LOCAL') throw new Error('请先切换到本地显卡。');
        if (this.active?.backend === 'LOCAL') {
          this.assertIdle(await this.health(this.active.endpoint, signal));
          this.active = null;
          await this.releaseLocal();
        }
        this.localInstall = { kind: request.kind, name: '正在检查本地文件…', bytes: 0, totalBytes: 0 };
        this.setStage('SYNCING_MODELS', '正在安装本地 Tela 组件…');
        const patch = await installLocalTela(this.root, this.config, request, signal, (name, bytes, totalBytes) => {
          this.localInstall = { kind: request.kind, name, bytes, totalBytes };
          this.emit();
        });
        signal.throwIfAborted();
        if (patch.localBinaryPath || patch.localModelsDir) {
          await this.persistConfig(normalizeConfig({ ...this.config, ...patch }));
        }
        this.setStage('IDLE', '本地 Tela 组件安装完成。');
      }, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      this.installAbort = null;
      this.localInstall = undefined;
      this.emit();
    }
    return this.state();
  }

  cancelLocalInstall(): TelaRuntimeStateView {
    this.installAbort?.abort();
    return this.state();
  }

  withLocalVideoTools<T>(
    task: (tools: { ffmpeg: string; upscaler: string; signal: AbortSignal }) => Promise<T>,
  ): Promise<T> {
    return this.exclusive(async (signal) => {
      if (this.config.backend !== 'LOCAL') throw new Error('请先切换到本地显卡。');
      const ffmpeg = localTelaMedia(dirname(this.root), this.config.localBinaryPath, 'ffmpeg');
      if (!ffmpeg) throw new Error('请先安装本地 Tela 环境与 FFmpeg。');
      if (this.active?.backend === 'LOCAL') {
        this.assertIdle(await this.health(this.active.endpoint, signal));
        this.active = null;
        await this.releaseLocal();
        this.setStage('IDLE');
      }
      return task({ ffmpeg, upscaler: localTelaUpscalerPath(this.root), signal });
    });
  }

  async probeDoctor(): Promise<TelaRuntimeStateView> {
    await this.exclusive(async (signal) => {
      await this.localDoctor(this.config, signal);
      const files = await localCheckpoints(this.config.localModelsDir);
      const summary = checkpointSummary(files);
      this.log('info', 'Tela 环境检查通过。' + summary);
      this.setStage(this.active ? 'READY' : 'IDLE', '环境正常 · ' + summary);
    });
    return this.state();
  }

  async prepareDriveRepo(_family: TelaModelFamily): Promise<TelaRuntimeStateView> {
    await this.exclusive(async (signal) => {
      const config = this.config;
      const result = await this.colab.runTelaColabOperation({
        gpu: config.colabGpu,
        sessionName: config.colabSessionName,
        mountDrive: true,
        remoteScript: buildTelaDrivePrepareScript(
          config.colabDriveRoot,
          config.reuseExistingComfyDriveModels,
          config.colabGpu,
        ),
        timeoutMs: MODEL_PREP_TIMEOUT_MS,
        signal,
        onStage: (stage, text) => this.setStage(stage, text),
        onLog: (level, text) => this.log(level, text),
      });
      this.lastColabSession = result.sessionName;
      const files = parseMarker<TelaRepoFileStatus[]>(result.output, 'HAIRUIBO_TELA_REPO_JSON');
      if (!files || !files.length) {
        throw new Error('Tela 未返回可验证的云盘文件清单。');
      }
      this.repoFiles = files;
      this.setStage(this.active ? 'READY' : 'IDLE', 'Tela 云盘模型库已核验。');
    });
    return this.state();
  }

  ensureReady(
    family: TelaModelFamily,
    signal: AbortSignal,
    settings?: { backend: TelaBackendKind; recipe: TelaRecipeId; recover?: boolean },
  ): Promise<Pick<ActiveRuntime, 'endpoint' | 'checkpoint' | 'generationRecipe'>> {
    return this.exclusive(async (opSignal) => {
      const config = this.config;
      const backend = settings?.backend ?? config.backend;
      const recipe = settings?.recipe ?? config.defaultRecipe;
      const recover = settings?.recover ?? false;
      const active = this.active;
      if (active) {
        const health = await this.health(active.endpoint, opSignal);
        if (
          active.backend === backend &&
          active.family === family &&
          active.recipe === recipe &&
          health
        ) {
          this.readHealth(health);
          this.setStage('READY');
          return active;
        }
        if (recover && backend === 'LOCAL') {
          throw localRecoveryError(this.localProcess);
        }
        this.assertIdle(health);
        await this.releaseLocal();
        if (active.backend === 'COLAB') {
          this.colab.disconnectTelaTunnel();
        }
        this.active = null;
      }

      const ready =
        backend === 'COLAB'
          ? await this.startColab(family, recipe, recover, opSignal)
          : await this.startLocal(family, recipe, recover, opSignal);
      opSignal.throwIfAborted();
      this.active = ready;
      this.setStage('READY');
      return ready;
    }, signal);
  }

  async stop(): Promise<TelaRuntimeStateView> {
    this.operation?.abort(new Error('已停止 Tela 启动流程。'));
    await this.exclusive(async (signal) => {
      const active = this.active;
      this.assertIdle(active ? await this.health(active.endpoint, signal) : null);
      this.setStage('STOPPING');
      await this.releaseLocal();
      if (active?.backend === 'COLAB' || (!active && this.config.backend === 'COLAB')) {
        const session = active?.session ?? this.lastColabSession ?? this.config.colabSessionName;
        if (
          session === this.colab.view().config.sessionName ||
          session === this.colab.view().tunnel.sessionName
        ) {
          throw new Error('Tela 不能停止 ComfyUI 实例，请检查实例名称。');
        }
        await this.colab.stopSession(session);
        this.lastColabSession = null;
      }
      this.active = null;
      this.clearMetrics();
      this.setStage('IDLE');
    });
    return this.state();
  }

  async freeVram(): Promise<TelaRuntimeStateView> {
    await this.exclusive(async (signal) => {
      if (!this.active) {
        throw new Error('Tela 算力引擎尚未启动。');
      }
      const health = await this.health(this.active.endpoint, signal);
      this.assertIdle(health);
      const result = await this.request(this.active.endpoint, '/free', signal, 'POST');
      this.readHealth(result);
      this.log('info', 'Tela 显存已释放。');
    });
    return this.state();
  }

  async continueDriveAuth(): Promise<TelaRuntimeStateView> {
    if (this.stage !== 'WAITING_DRIVE_AUTH') {
      throw new Error('Tela 没有待继续的 Google Drive 授权。');
    }
    await this.colab.handle({ op: 'CONTINUE_DRIVE_AUTH' });
    return this.state();
  }

  setAutoStopCountdown(seconds: number | null): void {
    this.autoStopCountdownSec = seconds;
    this.emit();
  }

  dispose(): void {
    if (this.lifetime.signal.aborted) {
      return;
    }
    this.lifetime.abort();
    this.operation?.abort();
    clearInterval(this.telemetry);
    this.localProcess?.kill();
    this.colab.disconnectTelaTunnel();
  }

  async stageFrames(
    jobId: string,
    frames: readonly { bytes: Uint8Array; extension: string }[],
    signal: AbortSignal,
  ): Promise<{ paths: readonly string[]; cleanup: () => Promise<void> }> {
    signal.throwIfAborted();
    const active = this.active;
    if (!active) {
      throw new Error('Tela 运行时未就绪，无法暂存首尾帧。');
    }
    const folder = safeJobName(jobId);
    if (
      frames.length > 2 ||
      frames.reduce((sum, frame) => sum + frame.bytes.byteLength, 0) > FIRST_LAST_LIMIT_BYTES
    ) {
      throw new Error('首尾帧合计不可超过 16 MiB。');
    }
    const staged = frames.map(({ bytes, extension }, index) => ({
      bytes,
      name: `frame-${index}.${safeExtension(extension)}`,
    }));
    const cleanup = (): Promise<void> => this.cleanupFrames(folder);
    try {
      if (active.session) {
        this.stagedSessions.set(folder, active.session);
        const files = staged.map(({ bytes, name }) => ({
          name,
          data: Buffer.from(bytes).toString('base64'),
          hash: createHash('sha256').update(bytes).digest('hex'),
        }));
        await this.colab.runTelaStagingScript(
          active.session,
          ownedFrameScript(folder, files),
          signal,
        );
        return {
          paths: staged.map(({ name }) => `${TELA_REMOTE_RUNTIME}/tmp/${folder}/${name}`),
          cleanup,
        };
      }
      const dir = join(this.root, 'tmp', folder);
      await mkdir(dir, { recursive: true });
      const paths: string[] = [];
      for (const { name, bytes } of staged) {
        signal.throwIfAborted();
        const path = join(dir, name);
        await writeFile(path, bytes, { signal, flag: 'wx', mode: 0o600 });
        paths.push(path);
      }
      return { paths, cleanup };
    } catch (error) {
      await cleanup().catch(() => undefined);
      throw error;
    }
  }

  async cleanupFrames(jobId: string): Promise<void> {
    const folder = safeJobName(jobId);
    const session = this.stagedSessions.get(folder) ?? this.active?.session;
    if (session) {
      await this.colab.runTelaStagingScript(session, ownedFrameScript(folder, null));
      this.stagedSessions.delete(folder);
    }
    await rm(join(this.root, 'tmp', folder), { recursive: true, force: true });
  }

  private async exclusive<TResult>(
    run: (signal: AbortSignal) => Promise<TResult>,
    callerSignal?: AbortSignal,
  ): Promise<TResult> {
    const waiting = AbortSignal.any([
      this.lifetime.signal,
      ...(callerSignal ? [callerSignal] : []),
    ]);
    await this.loaded;
    while (this.operation) {
      await wait(75, undefined, { signal: waiting });
    }
    waiting.throwIfAborted();
    const operation = new AbortController();
    this.operation = operation;
    const signal = AbortSignal.any([operation.signal, waiting]);
    this.lastError = null;
    this.emit();
    try {
      const result = await run(signal);
      return result;
    } catch (error) {
      if (signal.aborted) {
        this.setStage(this.active ? 'READY' : 'IDLE');
      } else {
        this.lastError = error instanceof Error ? error.message : String(error);
        this.log('error', this.lastError);
        this.setStage('ERROR');
      }
      throw error;
    } finally {
      if (this.operation === operation) {
        this.operation = null;
        this.emit();
      }
    }
  }

  private async startColab(
    family: TelaModelFamily,
    recipe: TelaRecipeId,
    recover: boolean,
    signal: AbortSignal,
  ): Promise<ActiveRuntime> {
    const config = this.config;
    const result = await this.colab.runTelaColabOperation({
      gpu: config.colabGpu,
      sessionName: config.colabSessionName,
      mountDrive: !recover,
      reuseOnly: recover,
      remoteScript: buildTelaColdStartScript({
        driveRoot: config.colabDriveRoot,
        family,
        recipe,
        gpu: config.colabGpu,
        reuse: config.reuseExistingComfyDriveModels,
        recover,
        spark: config.enableSpark,
      }),
      openTunnelOnPort: {
        preferredLocalPort: TELA_COLAB_LOCAL_PORT,
        remotePort: TELA_REMOTE_PORT,
        probePath: '/health',
      },
      timeoutMs: REMOTE_TIMEOUT_MS,
      signal,
      onStage: (stage, text) => this.setStage(stage, text),
      onLog: (level, text) => this.log(level, text),
    });
    this.lastColabSession = result.sessionName;
    try {
      const endpoint = result.mappedUrl;
      if (!endpoint) {
        throw new Error('未取得 Tela SSH 隧道地址。');
      }
      const health = await this.health(endpoint, signal);
      if (!health) {
        throw new Error('Colab Tela 隧道未返回有效的 v0.5.1 健康状态。');
      }
      const report = parseMarker<DoctorReport>(result.output, 'HAIRUIBO_TELA_DOCTOR_JSON');
      if (report) {
        this.readDoctor(report);
      }
      this.repoFiles =
        parseMarker<TelaRepoFileStatus[]>(result.output, 'HAIRUIBO_TELA_REPO_JSON') ??
        this.repoFiles;
      this.readHealth(health);
      return {
        backend: 'COLAB',
        family,
        recipe,
        endpoint,
        checkpoint: TELA_CHECKPOINTS[family],
        session: result.sessionName,
      };
    } catch (error) {
      this.colab.disconnectTelaTunnel();
      throw error;
    }
  }

  private async startLocal(
    family: TelaModelFamily,
    recipe: TelaRecipeId,
    recover: boolean,
    signal: AbortSignal,
  ): Promise<ActiveRuntime> {
    if (recover) {
      throw localRecoveryError(this.localProcess);
    }
    const config = this.config;
    this.setStage('STARTING_SERVER', '正在执行 Tela doctor 预检…');
    const env = await this.localDoctor(config, signal);
    const endpoint = `http://127.0.0.1:${config.localPort}`;
    const files = await localCheckpoints(config.localModelsDir);
    const checkpoint = files[family];
    if (!checkpoint) {
      throw new Error(
        `${checkpointSummary(files)}。当前模式需要 ${family.toUpperCase()}，请检查 ` +
        `${join(config.localModelsDir, 'diffusion_models')} 下是否有 ${TELA_INT8_CHECKPOINTS[family]} 或 ${TELA_CHECKPOINTS[family]}。`,
      );
    }
    let generationRecipe = recipe;
    if (recipe === 'fast_8s_lora') {
      const lora = await stat(join(config.localModelsDir, 'loras', TELA_FAST_LORAS[family])).catch(() => null);
      if (!lora?.isFile()) {
        generationRecipe = 'quality_25s';
        this.log('warn', `缺少 ${TELA_FAST_LORAS[family]}，本次使用 25 步无 LoRA 配方。`);
      }
    }
    try {
      const response = await fetch(endpoint + '/health', {
        signal: AbortSignal.any([signal, AbortSignal.timeout(600)]),
      });
      await response.body?.cancel();
      throw new Error('本地端口已有服务在使用，请选择其他端口。');
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof Error && error.message.startsWith('本地端口')) {
        throw error;
      }
    }
    this.setStage('STARTING_SERVER');
    const child = spawn(
      config.localBinaryPath,
      serveArguments(
        config.localModelsDir,
        family,
        generationRecipe,
        config.localPort,
        config.localVramBudgetGb,
        checkpoint,
        config.enableSpark,
      ),
      {
        cwd: dirname(config.localBinaryPath),
        env,
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    this.localProcess = child;
    const spawnState: { error: Error | null } = { error: null };
    child.once('error', (error) => {
      spawnState.error = error;
    });
    child.stdout.on('data', (text: Buffer) => this.log('info', text.toString()));
    child.stderr.on('data', (text: Buffer) => this.log('warn', text.toString()));
    child.once('close', () => {
      if (this.localProcess === child) {
        this.localProcess = null;
        if (this.active?.backend === 'LOCAL') {
          this.active = null;
          this.clearMetrics();
          this.lastError = '本地 Tela 进程已退出。';
          this.setStage('ERROR');
        }
      }
    });
    try {
      const deadline = Date.now() + LOCAL_HEALTH_TIMEOUT_MS;
      while (Date.now() < deadline) {
        signal.throwIfAborted();
        if (spawnState.error) {
          throw spawnState.error;
        }
        if (this.localProcess !== child || child.exitCode !== null) {
          throw new Error('本地 Tela 进程提前退出。请检查运行日志。');
        }
        const health = await this.health(endpoint, signal);
        if (health) {
          this.readHealth(health);
          return { backend: 'LOCAL', family, recipe, generationRecipe, endpoint, checkpoint, session: null };
        }
        await wait(500, undefined, { signal });
      }
      throw new Error('本地 Tela 未在期限内通过 /health 检查。');
    } catch (error) {
      await this.releaseLocal();
      throw error;
    }
  }

  private async localDoctor(config: TelaConfig, signal: AbortSignal): Promise<typeof process.env> {
    if (
      !isAbsolute(config.localBinaryPath) ||
      !isAbsolute(config.localModelsDir) ||
      !/^tela(?:\.exe)?$/iu.test(basename(config.localBinaryPath))
    ) {
      throw new Error('请先选择官方 tela.exe 或 tela，以及本地模型目录。');
    }
    const [binary, models] = await Promise.all([
      stat(config.localBinaryPath).catch(() => null),
      stat(config.localModelsDir).catch(() => null),
    ]);
    if (!binary?.isFile()) throw new Error('找不到 Tela 程序：' + config.localBinaryPath);
    if (!models?.isDirectory()) throw new Error('找不到 Tela 模型目录：' + config.localModelsDir);
    const cache = join(this.root, 'cache');
    const output = join(this.root, 'output');
    const temp = join(this.root, 'tmp');
    await Promise.all([cache, output, temp].map((dir) => mkdir(dir, { recursive: true })));
    const env = {
      ...process.env,
      TELA_CACHE: cache,
      TELA_OUTPUT_DIR: output,
      TMPDIR: temp,
      TMP: temp,
      TEMP: temp,
    };
    const mediaDirs = (['ffmpeg', 'ffprobe'] as const).flatMap((name) => {
      const executable = localTelaMedia(dirname(this.root), config.localBinaryPath, name);
      return executable ? [dirname(executable)] : [];
    });
    const path = [...new Set(mediaDirs), process.env['PATH'] ?? process.env['Path'] ?? ''].join(delimiter);
    for (const key of Object.keys(env)) {
      if (key.toLowerCase() === 'path') delete (env as NodeJS.ProcessEnv)[key];
    }
    (env as NodeJS.ProcessEnv)['PATH'] = path;
    const text = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        config.localBinaryPath,
        ['doctor', '--json', '--models', config.localModelsDir],
        {
          cwd: dirname(config.localBinaryPath),
          env,
          signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
          windowsHide: true,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout = (stdout + chunk.toString()).slice(-65536);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-4000);
      });
      child.once('error', reject);
      child.once('close', (code) => {
        if (code === 0) {
          resolve(stdout);
        } else {
          this.log('warn', stderr || stdout);
          reject(new Error('Tela doctor 未通过，请检查 NVIDIA 驱动、FFmpeg、ffprobe 和模型目录。'));
        }
      });
    });
    const report = JSON.parse(text) as DoctorReport;
    if (report.ok !== true) {
      throw new Error('Tela doctor 未报告健康状态。');
    }
    this.readDoctor(report);
    return env;
  }

  private async releaseLocal(): Promise<void> {
    const child = this.localProcess;
    if (!child) {
      return;
    }
    this.localProcess = null;
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 3_000);
      child.once('close', () => {
        clearTimeout(timeout);
        resolve();
      });
      child.kill();
    });
  }

  private async health(endpoint: string, signal?: AbortSignal): Promise<Health | null> {
    try {
      const response = await this.request(endpoint, '/health', signal);
      return response.status === 'ok' && isCompatibleTelaVersion(response.version) ? response : null;
    } catch {
      signal?.throwIfAborted();
      return null;
    }
  }

  private async request(
    endpoint: string,
    path: string,
    signal?: AbortSignal,
    method = 'GET',
  ): Promise<Health> {
    const response = await fetch(endpoint + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.any([
        this.lifetime.signal,
        AbortSignal.timeout(method === 'GET' ? 2_000 : 30_000),
        ...(signal ? [signal] : []),
      ]),
    });
    if (!response.ok) {
      throw new Error(`Tela HTTP ${response.status}`);
    }
    const data = (await response.json()) as Health;
    return data;
  }

  private assertIdle(health: Health | null): void {
    if ((numeric(health?.jobs_queued) ?? 0) > 0 || (numeric(health?.jobs_in_progress) ?? 0) > 0) {
      throw new Error('Tela GPU 正在渲染，请等待任务完成。');
    }
  }

  private readDoctor(report: DoctorReport): void {
    const gpu = report.gpu;
    const cc = numeric(gpu?.cc);
    if (cc) {
      this.smArch = `sm_${cc}`;
    }
    this.readHealth({
      gpu: gpu?.name,
      vram_free_mb: gpu?.vram_free_mb,
      vram_total_mb: gpu?.vram_total_mb,
    });
  }

  private readHealth(health: Health): boolean {
    const gpu = typeof health.gpu === 'string' ? health.gpu : this.gpuName;
    const free = numeric(health.vram_free_mb);
    const total = numeric(health.vram_total_mb) ?? this.vramTotalMb;
    const used = free !== null && total !== null ? Math.max(0, total - free) : this.vramUsedMb;
    const changed = gpu !== this.gpuName || total !== this.vramTotalMb || used !== this.vramUsedMb;
    this.gpuName = gpu;
    this.vramUsedMb = used;
    this.vramTotalMb = total;
    return changed;
  }

  private clearMetrics(): void {
    this.gpuName = null;
    this.smArch = null;
    this.vramUsedMb = null;
    this.vramTotalMb = null;
  }

  private setStage(stage: TelaRuntimeStage, label = STAGE_LABEL[stage]): void {
    this.stage = stage;
    this.stageLabel = label;
    this.emit();
  }

  private log(level: 'info' | 'warn' | 'error', chunk: string): void {
    const lines = chunk.trim().split(/\r?\n/u).slice(-10);
    const entries = lines
      .filter((line) => !line.startsWith('HAIRUIBO_TELA_'))
      .flatMap((line) => {
        const text = sanitizeCliLogLine(line);
        return text
          ? [{ id: this.nextLog++, at: new Date().toISOString(), level, text: text.slice(0, 1000) }]
          : [];
      });
    if (entries.length) {
      this.logs = [...this.logs, ...entries].slice(-MAX_TELA_LOGS);
      this.emit();
    }
  }

  private emit(): void {
    if (!this.lifetime.signal.aborted) {
      this.changed(this.state());
    }
  }
}
