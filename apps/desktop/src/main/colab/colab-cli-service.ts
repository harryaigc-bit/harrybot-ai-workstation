import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { dirname, join, posix, win32 } from 'node:path';
import { COMFYUI_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  COLAB_GPU_TYPES,
  COLAB_VIDEO_PRESETS,
  DEFAULT_COLAB_CONFIG,
} from '@hairuibo/ipc-contracts';
import type {
  ColabAuthState,
  ColabCliEnvironment,
  ColabConfig,
  ColabConnectionStage,
  ColabVideoPresetId,
  ColabErrorGuide,
  ColabLogEntry,
  ColabModelCategory,
  ColabModelsSummary,
  ColabSessionInfo,
  ColabStateView,
  ColabTunnelInfo,
  ColabUsageInfo,
  ComfyOverlayColabRequest,
  TelaRuntimeStage,
} from '@hairuibo/ipc-contracts';
import {
  buildRemoteCustomModelDownloadScript,
  buildRemoteModelInspectScript,
  buildRemoteModelSyncScript,
  parseModelsSummaryFromOutput,
} from './colab-models';
import { buildColabStarterWorkflows } from './colab-starter-workflows';
import { verifyColabVideoEndpoint } from './colab-readiness';
import {
  analyzeColabCliError,
  buildPosixProxyCommand,
  buildRemoteComfyBootstrapScript,
  buildWindowsProxyCommand,
  explainColabCliError,
  extractColabAttachUrl,
  extractDriveAuthUrl,
  extractOAuthUrl,
  isDriveAuthPrompt,
  parseColabVersion,
  parseSessionsOutput,
  parseUsageOutput,
  parseWhoamiOutput,
  sanitizeCliLogLine,
  sanitizeSessionName,
  stripAnsi,
  type ColabErrorContext,
} from './colab-parsers';
export const COLAB_BILLING_URL = 'https://colab.research.google.com/signup';
const PREFERRED_LOCAL_PORT = 18188;
const MAX_LOGS = 100;
// At most 128 KiB of UTF-16 storage per retained output stream.
const MAX_OUTPUT_CHARS = 64 * 1024;
function appendOutputTail(previous: string, chunk: string): string {
  return chunk.length >= MAX_OUTPUT_CHARS
    ? chunk.slice(-MAX_OUTPUT_CHARS)
    : (previous + chunk).slice(-MAX_OUTPUT_CHARS);
}
const TUNNEL_READY_TIMEOUT_MS = 35_000;
const COMMAND_TIMEOUT_MS = 30_000;
const INSTALL_TIMEOUT_MS = 180_000;
const SESSION_NEW_TIMEOUT_MS = 180_000;
const DRIVEMOUNT_TIMEOUT_MS = 600_000;
const COMFY_BOOTSTRAP_TIMEOUT_MS = 630_000;
const MODEL_SYNC_TIMEOUT_MS = 2_400_000;
export interface CliInvocation {
  readonly command: string;
  readonly prefixArgs: readonly string[];
  readonly displayPath: string;
}
export interface ColabCliServiceDeps {
  readonly userDataDir: string;
  readonly confirmCustomConfig?: (kind: 'cli' | 'script', value: string) => Promise<boolean>;
  readonly connectMirror: (url: string) => void;
  readonly onStateChanged: (state: ColabStateView) => void;
  readonly openExternal?: (url: string) => Promise<void>;
  readonly spawnProcess?: typeof spawn;
  readonly fetcher?: typeof fetch;
  readonly findFreePort?: (preferred: number) => Promise<number>;
  readonly platform?: typeof process.platform;
  readonly now?: () => string;
  readonly pollIntervalMs?: number;
  readonly pathExists?: (targetPath: string) => boolean;
}
interface CommandResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly combined: string;
  readonly timedOut: boolean;
}
interface ActiveOperation {
  aborted: boolean;
  child: ChildProcess | null;
  continueDriveAuth: (() => void) | null;
}
interface TelaColabOperation {
  readonly gpu: 'L4' | 'G4';
  readonly sessionName: string;
  readonly mountDrive: boolean;
  readonly remoteScript: string;
  readonly openTunnelOnPort?: {
    readonly preferredLocalPort: number;
    readonly remotePort: number;
    readonly probePath: string;
  };
  readonly timeoutMs: number;
  readonly signal?: AbortSignal | undefined;
  readonly reuseOnly?: boolean | undefined;
  readonly onStage?: (stage: TelaRuntimeStage, label: string) => void;
  readonly onLog?: (level: 'info' | 'warn', text: string) => void;
}
const STAGE_LABELS: Record<ColabConnectionStage, string> = {
  IDLE: '未连接云端算力',
  REFRESHING: '正在刷新 Colab 状态…',
  INSTALLING_CLI: '正在安装 Colab CLI…',
  LOGGING_IN: '等待 Google 账号授权…',
  CREATING_SESSION: '正在向 Colab 申请 GPU 实例…',
  MOUNTING_DRIVE: '正在挂载 Google Drive…',
  WAITING_DRIVE_AUTH: '等待浏览器完成 Google Drive 授权…',
  DOWNLOADING_MODELS: '正在下载缺失的视频模型…',
  PREPARING_MODELS: '正在将模型拉取到 Colab 本地高速盘…',
  STARTING_COMFYUI: '正在远程启动 ComfyUI 服务…',
  STARTING_TUNNEL: '正在建立本地端口映射隧道…',
  CONNECTING_MIRROR: '正在自动连接到 ComfyUI 镜像…',
  CONNECTED: '已通过 Colab 隧道连接到 ComfyUI',
  ERROR: '操作未能完成',
};
const EMPTY_ENV: ColabCliEnvironment = {
  checked: false,
  cliInstalled: false,
  cliPath: null,
  cliVersion: null,
  pythonPath: null,
  sshAvailable: false,
  sshPath: null,
};
const EMPTY_AUTH: ColabAuthState = {
  mode: DEFAULT_COLAB_CONFIG.authMode,
  loggedIn: false,
  email: null,
  expiresIn: null,
  awaitingCode: false,
  authUrl: null,
};
const EMPTY_USAGE: ColabUsageInfo = {
  balance: null,
  usageRatePerHour: null,
  activeAssignments: null,
  updatedAt: null,
};
const EMPTY_TUNNEL: ColabTunnelInfo = {
  active: false,
  sessionName: null,
  localPort: null,
  remotePort: null,
  mappedUrl: null,
};
function colabError(message: string): HairuiboError {
  return new HairuiboError(COMFYUI_ERROR_CODES.COMFYUI_OPERATION_FAILED, message);
}
function assertHttpsExternalUrl(raw: string): string {
  let url: InstanceType<typeof globalThis.URL>;
  try {
    url = new globalThis.URL(raw);
  } catch {
    throw colabError('生成的外部链接无效，已拒绝打开。');
  }
  if (url.protocol !== 'https:') throw colabError('只允许通过浏览器打开 HTTPS 安全链接。');
  return url.toString();
}
function defaultFindFreePort(preferred: number): Promise<number> {
  const tryPort = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      const server = createServer();
      server.unref();
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        const address = server.address();
        const resolved = typeof address === 'object' && address ? address.port : port;
        server.close((closeErr) => {
          if (closeErr) reject(closeErr);
          else resolve(resolved);
        });
      });
    });
  return tryPort(preferred).catch(() => tryPort(0));
}
function isWindowsAppAliasStub(filePath: string): boolean {
  return filePath.toLowerCase().includes('\\microsoft\\windowsapps\\');
}
const SSH_KEY_COMMENT = 'hairuibo-colab';
export function normalizeSshPubKey(pubPath: string): boolean {
  let raw: Buffer;
  try {
    raw = readFileSync(pubPath);
  } catch {
    return false;
  }
  const hasNonAsciiOrControl = raw.some((b) => b >= 0x80 || (b < 0x20 && b !== 0x0a && b !== 0x0d));
  const text = raw.toString('latin1').trim();
  const match = text.match(/^([A-Za-z0-9-]+)\s+([A-Za-z0-9+/=]+)(?:\s+(.*))?$/u);
  if (!match?.[1] || !match[2]) return false;
  if (!hasNonAsciiOrControl && (match[3]?.trim() ?? '') !== '') return false;
  writeFileSync(pubPath, `${match[1]} ${match[2]} ${SSH_KEY_COMMENT}\n`, 'ascii');
  return true;
}
export class ColabCliService {
  private readonly spawnFn: typeof spawn;
  private readonly fetcher: typeof fetch;
  private readonly findPortFn: (preferred: number) => Promise<number>;
  private readonly platform: typeof process.platform;
  private readonly now: () => string;
  private readonly pollMs: number;
  private readonly pathExists: (targetPath: string) => boolean;
  private environment: ColabCliEnvironment = EMPTY_ENV;
  private auth: ColabAuthState = EMPTY_AUTH;
  private usage: ColabUsageInfo = EMPTY_USAGE;
  private sessions: ColabSessionInfo[] = [];
  private config: ColabConfig = DEFAULT_COLAB_CONFIG;
  private stage: ColabConnectionStage = 'IDLE';
  private busy = false;
  private lastError: string | null = null;
  private errorGuide: ColabErrorGuide | null = null;
  private driveAuthUrl: string | null = null;
  private tunnel: ColabTunnelInfo = EMPTY_TUNNEL;
  private models: ColabModelsSummary | null = null;
  private modelsSessionName: string | null = null;
  private logs: ColabLogEntry[] = [];
  private nextLogId = 1;
  private cliInvocation: CliInvocation | null = null;
  private sshKeygenPath: string | null = null;
  private tunnelProcess: ChildProcess | null = null;
  private telaTunnelProcess: ChildProcess | null = null;
  private telaTunnelSession: string | null = null;
  private pendingLogin: {
    child: ChildProcess;
    done: Promise<CommandResult>;
    submitting: boolean;
  } | null = null;
  private activeOperation: ActiveOperation | null = null;
  private approvedCli = '';
  private approvedScript = '';
  private disposed = false;
  constructor(private readonly deps: ColabCliServiceDeps) {
    this.spawnFn = deps.spawnProcess ?? spawn;
    this.fetcher = deps.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    this.findPortFn = deps.findFreePort ?? defaultFindFreePort;
    this.platform = deps.platform ?? process.platform;
    this.now = deps.now ?? (() => new Date().toISOString());
    this.pollMs = deps.pollIntervalMs ?? 400;
    this.pathExists = deps.pathExists ?? existsSync;
    this.loadConfig();
    this.auth = { ...EMPTY_AUTH, mode: this.config.authMode };
  }
  view(): ColabStateView {
    return {
      environment: { ...this.environment },
      auth: { ...this.auth },
      usage: { ...this.usage },
      sessions: this.sessions.map((s) => ({ ...s })),
      config: { ...this.config },
      stage: this.stage,
      stageLabel: STAGE_LABELS[this.stage],
      busy: this.busy,
      lastError: this.lastError,
      errorGuide: this.errorGuide ? { ...this.errorGuide } : null,
      driveAuthUrl: this.driveAuthUrl,
      tunnel: { ...this.tunnel },
      models: this.models
        ? {
            ...this.models,
            files: this.models.files.map((item) => ({ ...item })),
          }
        : null,
      logs: this.logs.map((entry) => ({ ...entry })),
    };
  }
  async handle(request: ComfyOverlayColabRequest): Promise<ColabStateView> {
    await this.executeRequest(request);
    return this.view();
  }
  private async executeRequest(request: ComfyOverlayColabRequest): Promise<ColabStateView> {
    if (this.disposed) throw colabError('Colab 管理服务已关闭。');
    switch (request.op) {
      case 'GET_STATE':
        return this.view();
      case 'REFRESH':
        return this.refresh();
      case 'INSTALL_CLI':
        return this.installCli();
      case 'START_LOGIN':
        return this.startLogin();
      case 'SUBMIT_AUTH_CODE':
        return this.submitAuthCode(request.code);
      case 'CANCEL_LOGIN':
        return this.cancelLogin();
      case 'LOGOUT':
        return this.logout();
      case 'OPEN_BILLING':
        await this.openExternalUrl(COLAB_BILLING_URL);
        this.appendLog('info', '已在浏览器打开 Colab 计费与算力购买页面。');
        return this.emit();
      case 'OPEN_AUTH_URL': {
        const targetUrl =
          this.stage === 'WAITING_DRIVE_AUTH'
            ? this.driveAuthUrl
            : (this.auth.authUrl ?? this.driveAuthUrl);
        if (!targetUrl) throw colabError('当前没有待打开的登录授权链接。');
        await this.openExternalUrl(targetUrl);
        return this.view();
      }
      case 'CONTINUE_DRIVE_AUTH':
        if (!this.activeOperation?.continueDriveAuth)
          throw colabError('当前没有等待继续的 Google Drive 授权。');
        this.activeOperation.continueDriveAuth();
        return this.view();
      case 'SAVE_CONFIG':
        return this.saveConfig(request.config);
      case 'LAUNCH_AND_CONNECT':
        return this.launchAndConnect(request.sessionName);
      case 'CONNECT_MIRROR':
        return this.reconnectMappedMirror();
      case 'DISCONNECT_TUNNEL':
        this.stopTunnel('用户已手动断开 Colab 本地隧道映射。');
        this.stage = 'IDLE';
        this.lastError = null;
        this.errorGuide = null;
        return this.emit();
      case 'STOP_SESSION':
        return this.stopSession(request.sessionName);
      case 'STOP_ALL_SESSIONS':
        return this.stopAllSessions();
      case 'OPEN_COLAB_URL':
        return this.openColabUrl(request.sessionName);
      case 'CANCEL_OPERATION':
        return this.cancelOperation();
      case 'CLEAR_LOGS':
        this.logs = [];
        return this.emit();
      case 'INSPECT_MODELS':
        return this.inspectModels(request.sessionName);
      case 'PREPARE_MODELS':
        return this.prepareModels(request.sessionName, {
          downloadMissing: request.downloadMissing,
          syncToLocal: request.syncToLocal,
        });
      case 'DOWNLOAD_CUSTOM_MODEL':
        return this.downloadCustomModel(request);
    }
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.killPendingLogin();
    if (this.activeOperation) {
      this.activeOperation.aborted = true;
      if (this.activeOperation.child) this.killProcessTree(this.activeOperation.child);
      this.activeOperation = null;
    }
    this.killTunnelProcess();
    this.disconnectTelaTunnel();
  }
  private configPath(): string | null {
    if (!this.deps.userDataDir) return null;
    return join(this.deps.userDataDir, 'colab', 'config.json');
  }
  private loadConfig(): void {
    const file = this.configPath();
    if (!file) return;
    try {
      if (!existsSync(file)) return;
      const parsed = JSON.parse(readFileSync(file, 'utf-8')) as Partial<ColabConfig>;
      this.config = this.mergeConfig(parsed);
    } catch {
      this.config = DEFAULT_COLAB_CONFIG;
    }
  }
  private mergeConfig(patch: Partial<ColabConfig>): ColabConfig {
    const gpu = patch.gpu && COLAB_GPU_TYPES.includes(patch.gpu) ? patch.gpu : this.config.gpu;
    const remotePort =
      typeof patch.remotePort === 'number' &&
      Number.isInteger(patch.remotePort) &&
      patch.remotePort >= 1024 &&
      patch.remotePort <= 65535
        ? patch.remotePort
        : this.config.remotePort;
    return {
      gpu,
      highMem: typeof patch.highMem === 'boolean' ? patch.highMem : this.config.highMem,
      mountDrive: typeof patch.mountDrive === 'boolean' ? patch.mountDrive : this.config.mountDrive,
      sessionName:
        typeof patch.sessionName === 'string'
          ? sanitizeSessionName(patch.sessionName)
          : this.config.sessionName,
      remoteComfyDir:
        typeof patch.remoteComfyDir === 'string'
          ? patch.remoteComfyDir.trim()
          : this.config.remoteComfyDir,
      remotePort,
      extraLaunchArgs:
        typeof patch.extraLaunchArgs === 'string'
          ? patch.extraLaunchArgs.trim()
          : this.config.extraLaunchArgs,
      preStartScript:
        typeof patch.preStartScript === 'string'
          ? patch.preStartScript
          : this.config.preStartScript,
      authMode:
        patch.authMode === 'oauth2' || patch.authMode === 'adc'
          ? patch.authMode
          : this.config.authMode,
      customCliPath:
        typeof patch.customCliPath === 'string'
          ? patch.customCliPath.trim()
          : this.config.customCliPath,
      driveModelsDir:
        typeof patch.driveModelsDir === 'string'
          ? patch.driveModelsDir.trim()
          : this.config.driveModelsDir,
      localModelsDir:
        typeof patch.localModelsDir === 'string'
          ? patch.localModelsDir.trim() || DEFAULT_COLAB_CONFIG.localModelsDir
          : this.config.localModelsDir,
      videoModelPreset:
        patch.videoModelPreset && COLAB_VIDEO_PRESETS.includes(patch.videoModelPreset)
          ? patch.videoModelPreset
          : this.config.videoModelPreset,
      autoDownloadMissingModels:
        typeof patch.autoDownloadMissingModels === 'boolean'
          ? patch.autoDownloadMissingModels
          : this.config.autoDownloadMissingModels,
      syncModelsToLocalSsd:
        typeof patch.syncModelsToLocalSsd === 'boolean'
          ? patch.syncModelsToLocalSsd
          : this.config.syncModelsToLocalSsd,
    };
  }
  private async saveConfig(patch: Partial<ColabConfig>): Promise<ColabStateView> {
    if (this.busy) throw colabError('正在准备云端，请完成或取消后再修改配置。');
    const previousConfig = this.config;
    const prevAuth = this.config.authMode;
    const prevCustomPath = this.config.customCliPath;
    const next = this.mergeConfig(patch);
    if (next.customCliPath && next.customCliPath !== prevCustomPath) await this.authorizeCli(next.customCliPath);
    if (next.preStartScript && next.preStartScript !== previousConfig.preStartScript &&
        !(await this.deps.confirmCustomConfig?.('script', next.preStartScript))) {
      throw colabError('未确认自定义云端启动脚本。');
    }
    if (this.busy || this.config !== previousConfig) throw colabError('云端配置已更改，请重新保存。');
    if (next.preStartScript !== previousConfig.preStartScript) this.approvedScript = next.preStartScript;
    this.config = next;
    const modelConfigKeys = [
      'sessionName',
      'remoteComfyDir',
      'driveModelsDir',
      'localModelsDir',
      'videoModelPreset',
      'mountDrive',
      'authMode',
      'customCliPath',
    ] as const;
    if (modelConfigKeys.some((key) => previousConfig[key] !== this.config[key])) {
      this.models = null;
      this.modelsSessionName = null;
    }
    this.auth = { ...this.auth, mode: this.config.authMode };
    const file = this.configPath();
    if (file) {
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(this.config, null, 2), 'utf-8');
      } catch {
        // Non-fatal in memory-only / read-only scenarios.
      }
    }
    if (prevAuth !== this.config.authMode || prevCustomPath !== this.config.customCliPath) {
      this.environment = { ...this.environment, checked: false };
    }
    return this.emit();
  }
  private appendLog(level: ColabLogEntry['level'], text: string): void {
    const clean = stripAnsi(text).trim();
    if (!clean) return;
    const next = [...this.logs, { id: this.nextLogId++, at: this.now(), level, text: clean }];
    if (next.length > MAX_LOGS) next.splice(0, next.length - MAX_LOGS);
    this.logs = next;
  }
  private appendCliOutputLogs(text: string, level: ColabLogEntry['level'] = 'info'): void {
    for (const rawLine of stripAnsi(text).split(/\r?\n/u)) {
      if (/https?:\/\/accounts\.google\.com\//iu.test(rawLine)) continue;
      const line = sanitizeCliLogLine(rawLine);
      if (line) this.appendLog(level, line);
    }
  }
  private emit(): ColabStateView {
    const snapshot = this.view();
    if (!this.disposed) this.deps.onStateChanged(snapshot);
    return snapshot;
  }
  private currentErrorGuide(): ColabErrorGuide | null {
    return this.errorGuide;
  }
  private isOperationAborted(opState: ActiveOperation): boolean {
    return opState.aborted || this.disposed;
  }
  private createGuidedFailure(
    rawText: string,
    exitCode: number | null,
    context?: ColabErrorContext,
  ): HairuiboError {
    const guide = analyzeColabCliError(rawText, exitCode, context);
    this.errorGuide = guide;
    return colabError(`${guide.title}：${guide.reason}`);
  }
  private recordCaughtFailure(error: unknown, context?: ColabErrorContext): string {
    if (!this.errorGuide) {
      const raw = error instanceof HairuiboError ? error.message : String(error);
      this.errorGuide = analyzeColabCliError(raw, null, context);
    }
    const message =
      error instanceof HairuiboError
        ? error.message
        : `${this.errorGuide.title}：${this.errorGuide.reason}`;
    this.lastError = message;
    this.appendLog('error', message);
    return message;
  }
  private async openExternalUrl(raw: string): Promise<void> {
    const safeUrl = assertHttpsExternalUrl(raw);
    if (!this.deps.openExternal) throw colabError('无法在当前环境中打开外部浏览器。');
    await this.deps.openExternal(safeUrl);
  }
  private childEnv(extraEnv?: Record<string, string>): Record<string, string | undefined> {
    return {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      NO_COLOR: '1',
      TERM: 'dumb',
      ...extraEnv,
    };
  }
  private killProcessTree(child: ChildProcess): void {
    try {
      if (this.platform === 'win32' && child.pid) {
        const killer = this.spawnFn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        killer.on('error', () => {
          try {
            child.kill();
          } catch {
            // already exited
          }
        });
        killer.unref();
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      try {
        child.kill();
      } catch {
        // already exited
      }
    }
  }
  private runCommand(
    command: string,
    args: readonly string[],
    options: {
      stdinText?: string;
      ignoreStdin?: boolean;
      timeoutMs?: number;
      extraEnv?: Record<string, string>;
      onStdoutChunk?: (chunk: string) => void;
      onStderrChunk?: (chunk: string) => void;
      onSpawn?: (child: ChildProcess) => void;
    } = {},
  ): Promise<CommandResult> {
    return new Promise((resolve, reject) => {
      const child = this.spawnFn(command, [...args], {
        windowsHide: true,
        shell: false,
        env: this.childEnv(options.extraEnv),
        stdio: [options.ignoreStdin ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
      // The CLI can close its pipe before an authorization response or script write reaches it.
      // Keep that stream error local and use the child's exit status and stderr for the diagnosis.
      child.stdin?.on('error', () => undefined);
      options.onSpawn?.(child);
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let settled = false;
      const timer =
        options.timeoutMs && options.timeoutMs > 0
          ? setTimeout(() => {
              timedOut = true;
              this.killProcessTree(child);
            }, options.timeoutMs)
          : null;
      child.stdout?.on('data', (chunk: Buffer | string) => {
        const text = chunk.toString();
        stdout = appendOutputTail(stdout, text);
        options.onStdoutChunk?.(text);
      });
      child.stderr?.on('data', (chunk: Buffer | string) => {
        const text = chunk.toString();
        stderr = appendOutputTail(stderr, text);
        options.onStderrChunk?.(text);
      });
      child.once('error', (err) => {
        if (timer) clearTimeout(timer);
        if (settled) return;
        settled = true;
        reject(err);
      });
      child.once('close', (code) => {
        if (timer) clearTimeout(timer);
        if (settled) return;
        settled = true;
        resolve({
          code,
          stdout,
          stderr,
          combined: `${stdout}\n${stderr}`.trim(),
          timedOut,
        });
      });
      if (!options.ignoreStdin && options.stdinText !== undefined && child.stdin) {
        child.stdin.write(options.stdinText, () => {
          child.stdin?.end();
        });
      } else if (!options.ignoreStdin && options.stdinText === undefined && !options.onSpawn) {
        child.stdin?.end();
      }
    });
  }
  private async locateCommand(names: readonly string[]): Promise<string[]> {
    const locator = this.platform === 'win32' ? 'where.exe' : 'which';
    const found: string[] = [];
    for (const name of names) {
      try {
        const res = await this.runCommand(locator, [name], {
          ignoreStdin: true,
          timeoutMs: 5000,
        });
        if (res.code === 0) {
          for (const line of res.stdout.split(/\r?\n/u)) {
            const clean = line.trim();
            if (clean && !found.includes(clean)) found.push(clean);
          }
        }
      } catch {
        // ignore missing locator hit
      }
    }
    return found;
  }
  private async findPythonExecutable(): Promise<string | null> {
    const candidates: string[] = [];
    const fromPath = await this.locateCommand(
      this.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'],
    );
    for (const item of fromPath) {
      if (!isWindowsAppAliasStub(item)) candidates.push(item);
    }
    if (this.platform === 'win32') {
      const localAppData = process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local');
      for (const ver of ['Python313', 'Python312', 'Python314', 'Python311']) {
        const known = join(localAppData, 'Programs', 'Python', ver, 'python.exe');
        if (this.pathExists(known) && !candidates.includes(known)) candidates.push(known);
      }
    }
    for (const candidate of candidates) {
      try {
        const res = await this.runCommand(candidate, ['--version'], {
          ignoreStdin: true,
          timeoutMs: 5000,
        });
        if (res.code === 0 && /Python\s+3\./iu.test(res.combined)) return candidate;
      } catch {
        // try next candidate
      }
    }
    return null;
  }
  private async checkedPreStartScript(): Promise<string> {
    const script = this.config.preStartScript;
    if (script && script !== this.approvedScript) {
      if (!(await this.deps.confirmCustomConfig?.('script', script))) throw colabError('未确认自定义云端启动脚本。');
      this.approvedScript = script;
    }
    return script;
  }
  private async authorizeCli(file: string): Promise<void> {
    const windows = this.platform === 'win32';
    const valid = windows
      ? /^[a-z]:[\\/]/iu.test(file) && win32.basename(file).toLowerCase() === 'colab.exe'
      : posix.isAbsolute(file) && posix.basename(file) === 'colab';
    if (!valid) throw colabError('请选择本机已安装的 Colab CLI 可执行文件。');
    if (this.approvedCli !== file) {
      if (!(await this.deps.confirmCustomConfig?.('cli', file))) throw colabError('未确认自定义 Colab CLI。');
      this.approvedCli = file;
    }
  }
  private linuxManagedVenvDir(): string | null {
    if (this.platform !== 'linux' || !this.deps.userDataDir) return null;
    return join(this.deps.userDataDir, 'tools', 'colab-venv');
  }
  private async findColabInvocation(
    pythonPath: string | null,
  ): Promise<{ invocation: CliInvocation | null; version: string | null }> {
    const candidates: CliInvocation[] = [];
    const pushCandidate = (command: string, prefixArgs: string[], displayPath: string): void => {
      const key = `${command}::${prefixArgs.join(' ')}`;
      if (!candidates.some((item) => `${item.command}::${item.prefixArgs.join(' ')}` === key)) {
        candidates.push({ command, prefixArgs, displayPath });
      }
    };
    if (this.config.customCliPath) {
      const file = this.config.customCliPath;
      await this.authorizeCli(file);
      pushCandidate(file, [], file);
    }
    const linuxVenv = this.linuxManagedVenvDir();
    if (linuxVenv) {
      const venvColab = join(linuxVenv, 'bin', 'colab');
      if (this.pathExists(venvColab)) pushCandidate(venvColab, [], venvColab);
      const venvPython = join(linuxVenv, 'bin', 'python3');
      if (this.pathExists(venvPython)) {
        pushCandidate(venvPython, ['-m', 'colab_cli.cli'], `${venvPython} -m colab_cli.cli`);
      }
    }
    for (const item of await this.locateCommand(['colab'])) {
      if (this.platform === 'win32' && /\.(bat|cmd)$/iu.test(item)) continue;
      pushCandidate(item, [], item);
    }
    if (pythonPath) {
      const pyDir = dirname(pythonPath);
      const binName = this.platform === 'win32' ? 'colab.exe' : 'colab';
      const scriptsCandidate = join(pyDir, this.platform === 'win32' ? 'Scripts' : '', binName);
      if (this.pathExists(scriptsCandidate)) {
        pushCandidate(scriptsCandidate, [], scriptsCandidate);
      }
      if (this.platform === 'win32') {
        const appData = process.env['APPDATA'] ?? join(homedir(), 'AppData', 'Roaming');
        const uvLocal = join(homedir(), '.local', 'bin', 'colab.exe');
        if (this.pathExists(uvLocal)) pushCandidate(uvLocal, [], uvLocal);
        for (const pyVer of ['Python313', 'Python312', 'Python314']) {
          const roamingBin = join(appData, 'Python', pyVer, 'Scripts', 'colab.exe');
          if (this.pathExists(roamingBin)) pushCandidate(roamingBin, [], roamingBin);
        }
      }
      pushCandidate(pythonPath, ['-m', 'colab_cli.cli'], `${pythonPath} -m colab_cli.cli`);
    }
    for (const candidate of candidates) {
      try {
        const res = await this.runCommand(candidate.command, [...candidate.prefixArgs, 'version'], {
          ignoreStdin: true,
          timeoutMs: 8000,
        });
        if (res.code === 0) {
          const version = parseColabVersion(res.combined);
          if (version) return { invocation: candidate, version };
        }
      } catch {
        // try next candidate
      }
    }
    return { invocation: null, version: null };
  }
  private async findSshTools(): Promise<{ sshPath: string | null; keygenPath: string | null }> {
    const sshHits = await this.locateCommand(['ssh']);
    const keygenHits = await this.locateCommand(['ssh-keygen']);
    if (this.platform === 'win32') {
      const sysSsh = join(
        process.env['SystemRoot'] ?? 'C:\\Windows',
        'System32',
        'OpenSSH',
        'ssh.exe',
      );
      const sysKeygen = join(
        process.env['SystemRoot'] ?? 'C:\\Windows',
        'System32',
        'OpenSSH',
        'ssh-keygen.exe',
      );
      if (this.pathExists(sysSsh)) sshHits.unshift(sysSsh);
      if (this.pathExists(sysKeygen)) keygenHits.unshift(sysKeygen);
    }
    return {
      sshPath: sshHits[0] ?? null,
      keygenPath: keygenHits[0] ?? null,
    };
  }
  async detectEnvironment(): Promise<ColabCliEnvironment> {
    const pythonPath = await this.findPythonExecutable();
    const { invocation, version } = await this.findColabInvocation(pythonPath);
    const { sshPath, keygenPath } = await this.findSshTools();
    this.cliInvocation = invocation;
    this.sshKeygenPath = keygenPath;
    this.environment = {
      checked: true,
      cliInstalled: invocation !== null,
      cliPath: invocation?.displayPath ?? null,
      cliVersion: version,
      pythonPath,
      sshAvailable: sshPath !== null && keygenPath !== null,
      sshPath,
    };
    return this.environment;
  }
  private authGlobalFlags(): string[] {
    return ['--auth', this.config.authMode];
  }
  private async runColabCli(
    subArgs: readonly string[],
    options: {
      stdinText?: string;
      ignoreStdin?: boolean;
      timeoutMs?: number;
      extraEnv?: Record<string, string>;
      onStdoutChunk?: (chunk: string) => void;
      onStderrChunk?: (chunk: string) => void;
      onSpawn?: (child: ChildProcess) => void;
    } = {},
  ): Promise<CommandResult> {
    if (!this.cliInvocation) throw colabError('尚未检测到 google-colab-cli，请先安装。');
    const args = [...this.cliInvocation.prefixArgs, ...this.authGlobalFlags(), ...subArgs];
    return this.runCommand(this.cliInvocation.command, args, options);
  }
  async refresh(): Promise<ColabStateView> {
    if (this.busy) return this.view();
    this.busy = true;
    const priorStage = this.stage;
    this.stage = 'REFRESHING';
    this.lastError = null;
    this.errorGuide = null;
    this.emit();
    try {
      const env = await this.detectEnvironment();
      if (!env.cliInstalled) {
        this.auth = {
          mode: this.config.authMode,
          loggedIn: false,
          email: null,
          expiresIn: null,
          awaitingCode: false,
          authUrl: null,
        };
        this.usage = EMPTY_USAGE;
        this.sessions = [];
        this.stage = this.tunnel.active ? 'CONNECTED' : 'IDLE';
        return this.emit();
      }
      const whoamiRes = await this.runColabCli(['whoami'], {
        ignoreStdin: true,
        timeoutMs: 15_000,
      });
      const parsedWhoami = whoamiRes.code === 0 ? parseWhoamiOutput(whoamiRes.combined) : null;
      if (!parsedWhoami) {
        this.auth = {
          mode: this.config.authMode,
          loggedIn: false,
          email: null,
          expiresIn: null,
          awaitingCode: this.auth.awaitingCode,
          authUrl: this.auth.authUrl,
        };
        this.usage = EMPTY_USAGE;
        this.sessions = [];
        this.stage = this.tunnel.active ? 'CONNECTED' : this.pendingLogin ? 'LOGGING_IN' : 'IDLE';
        return this.emit();
      }
      if (this.pendingLogin) this.killPendingLogin();
      this.auth = {
        mode: parsedWhoami.authMode,
        loggedIn: true,
        email: parsedWhoami.email,
        expiresIn: parsedWhoami.expiresIn,
        awaitingCode: false,
        authUrl: null,
      };
      await this.refreshUsageAndSessions();
      if (this.tunnel.active && this.tunnel.sessionName) {
        const stillExists = this.sessions.some(
          (item) => !item.orphaned && item.name === this.tunnel.sessionName,
        );
        if (!stillExists) {
          this.stopTunnel(`Colab 实例「${this.tunnel.sessionName}」已结束，隧道映射已自动关闭。`);
        }
      }
      this.stage = this.tunnel.active ? 'CONNECTED' : priorStage === 'ERROR' ? 'IDLE' : 'IDLE';
      return this.emit();
    } catch (error) {
      this.recordCaughtFailure(error, { stage: 'REFRESHING' });
      this.stage = this.tunnel.active ? 'CONNECTED' : 'ERROR';
      return this.emit();
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  private async refreshUsageAndSessions(): Promise<void> {
    if (!this.cliInvocation) return;
    const [usageRes, sessionsRes] = await Promise.all([
      this.runColabCli(['usage'], { ignoreStdin: true, timeoutMs: COMMAND_TIMEOUT_MS }).catch(
        () => null,
      ),
      this.runColabCli(['sessions'], { ignoreStdin: true, timeoutMs: COMMAND_TIMEOUT_MS }).catch(
        () => null,
      ),
    ]);
    if (usageRes && usageRes.code === 0) {
      const parsed = parseUsageOutput(usageRes.combined);
      if (parsed) {
        this.usage = {
          balance: parsed.balance,
          usageRatePerHour: parsed.usageRatePerHour,
          activeAssignments: parsed.activeAssignments,
          updatedAt: this.now(),
        };
      }
    }
    if (sessionsRes && sessionsRes.code === 0) {
      this.sessions = parseSessionsOutput(sessionsRes.combined);
    }
  }
  async installCli(): Promise<ColabStateView> {
    if (this.busy) throw colabError('当前有操作正在进行，请稍候。');
    this.busy = true;
    this.stage = 'INSTALLING_CLI';
    this.lastError = null;
    this.errorGuide = null;
    this.emit();
    try {
      const env = this.environment.checked ? this.environment : await this.detectEnvironment();
      if (!env.pythonPath) {
        throw colabError('未检测到 Python 3.12+，请先安装 Python 后再安装 Colab CLI。');
      }
      const linuxVenv = this.linuxManagedVenvDir();
      let res: CommandResult;
      if (linuxVenv) {
        mkdirSync(dirname(linuxVenv), { recursive: true });
        const venvPip = join(linuxVenv, 'bin', 'pip');
        if (!this.pathExists(venvPip)) {
          this.appendLog('info', `正在初始化隔离 Python 虚拟环境（${linuxVenv}）…`);
          this.emit();
          const venvRes = await this.runCommand(
            env.pythonPath,
            ['-m', 'venv', linuxVenv],
            {
              ignoreStdin: true,
              timeoutMs: INSTALL_TIMEOUT_MS,
              onStdoutChunk: (chunk) => {
                this.appendCliOutputLogs(chunk, 'info');
                this.emit();
              },
              onStderrChunk: (chunk) => {
                this.appendCliOutputLogs(chunk, 'warn');
                this.emit();
              },
            },
          );
          if (venvRes.code !== 0 || venvRes.timedOut) {
            throw this.createGuidedFailure(venvRes.combined, venvRes.code, {
              timedOut: venvRes.timedOut,
              stage: 'INSTALLING_CLI',
            });
          }
        }
        this.appendLog('info', `正在使用 ${venvPip} 安装 google-colab-cli…`);
        this.emit();
        res = await this.runCommand(
          venvPip,
          ['install', '--upgrade', 'google-colab-cli'],
          {
            ignoreStdin: true,
            timeoutMs: INSTALL_TIMEOUT_MS,
            onStdoutChunk: (chunk) => {
              this.appendCliOutputLogs(chunk, 'info');
              this.emit();
            },
            onStderrChunk: (chunk) => {
              this.appendCliOutputLogs(chunk, 'warn');
              this.emit();
            },
          },
        );
      } else {
        this.appendLog('info', `正在使用 ${env.pythonPath} 安装 google-colab-cli…`);
        this.emit();
        res = await this.runCommand(
          env.pythonPath,
          ['-m', 'pip', 'install', '--upgrade', 'google-colab-cli'],
          {
            ignoreStdin: true,
            timeoutMs: INSTALL_TIMEOUT_MS,
            onStdoutChunk: (chunk) => {
              this.appendCliOutputLogs(chunk, 'info');
              this.emit();
            },
            onStderrChunk: (chunk) => {
              this.appendCliOutputLogs(chunk, 'warn');
              this.emit();
            },
          },
        );
      }
      if (res.code !== 0 || res.timedOut) {
        throw this.createGuidedFailure(res.combined, res.code, {
          timedOut: res.timedOut,
          stage: 'INSTALLING_CLI',
        });
      }
      this.appendLog('info', 'google-colab-cli 安装完成，正在检查版本…');
      this.busy = false;
      return await this.refresh();
    } catch (error) {
      const message = this.recordCaughtFailure(error, { stage: 'INSTALLING_CLI' });
      this.stage = 'ERROR';
      this.emit();
      throw colabError(message);
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  async startLogin(): Promise<ColabStateView> {
    if (this.pendingLogin) return this.view();
    if (this.busy) throw colabError('当前有其他 Colab 操作正在进行，请先等待完成。');
    this.busy = true;
    try {
      return await this.beginLogin();
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  private async beginLogin(): Promise<ColabStateView> {
    if (!this.environment.checked) await this.detectEnvironment();
    if (!this.cliInvocation) throw colabError('尚未安装 google-colab-cli，请先点击安装。');
    this.errorGuide = null;
    this.lastError = null;
    if (this.config.authMode === 'adc') {
      this.busy = false;
      const refreshed = await this.refresh();
      if (!refreshed.auth.loggedIn) {
        const msg =
          '当前认证模式为 ADC：请在系统终端运行 gcloud auth application-default login，或切换为 OAuth2 模式直接在悬浮球内登录。';
        this.errorGuide = analyzeColabCliError(msg, null, { stage: 'LOGGING_IN' });
        this.lastError = msg;
        this.stage = 'ERROR';
        this.appendLog('warn', msg);
        this.emit();
        throw colabError(msg);
      }
      return refreshed;
    }
    this.killPendingLogin();
    this.stage = 'LOGGING_IN';
    this.lastError = null;
    this.errorGuide = null;
    this.auth = { ...this.auth, mode: 'oauth2', awaitingCode: true, authUrl: null };
    this.appendLog('info', '正在启动 Google OAuth2 登录流程…');
    this.emit();
    let urlHandled = false;
    let outputBuffer = '';
    const handleChunk = (text: string): void => {
      outputBuffer = appendOutputTail(outputBuffer, text);
      if (!urlHandled) {
        const authUrl = extractOAuthUrl(outputBuffer);
        if (authUrl) {
          urlHandled = true;
          this.auth = { ...this.auth, awaitingCode: true, authUrl };
          this.appendLog('info', '已获取 Google 授权链接，正在打开系统浏览器…');
          this.emit();
          void this.openExternalUrl(authUrl).catch((err) => {
            this.appendLog(
              'warn',
              `自动打开浏览器失败，请手动点击“打开授权页面”完成登录：${String(err)}`,
            );
            this.emit();
          });
        }
      }
    };
    const done = this.runCommand(
      this.cliInvocation.command,
      [...this.cliInvocation.prefixArgs, '--auth', 'oauth2', 'whoami'],
      {
        timeoutMs: 300_000,
        onStdoutChunk: handleChunk,
        onStderrChunk: handleChunk,
        onSpawn: (child) => {
          this.pendingLogin = {
            child,
            done: Promise.resolve({
              code: null,
              stdout: '',
              stderr: '',
              combined: '',
              timedOut: false,
            }),
            submitting: false,
          };
        },
      },
    );
    const entry = this.pendingLogin;
    if (entry) {
      entry.done = done;
      void done
        .then(async (res) => {
          if (entry.submitting || this.pendingLogin !== entry || this.disposed) return;
          this.pendingLogin = null;
          const parsed = res.code === 0 ? parseWhoamiOutput(res.combined) : null;
          if (parsed) {
            this.auth = {
              mode: parsed.authMode,
              loggedIn: true,
              email: parsed.email,
              expiresIn: parsed.expiresIn,
              awaitingCode: false,
              authUrl: null,
            };
            this.errorGuide = null;
            this.lastError = null;
            this.appendLog('info', `Colab CLI 已登录${parsed.email ? `：${parsed.email}` : ''}。`);
            await this.refreshUsageAndSessions();
            this.stage = this.tunnel.active ? 'CONNECTED' : 'IDLE';
            this.emit();
            return;
          }
          this.auth = { ...this.auth, awaitingCode: false, authUrl: null };
          const guide = analyzeColabCliError(res.combined, res.code, {
            timedOut: res.timedOut,
            stage: 'LOGGING_IN',
          });
          const msg = res.timedOut
            ? '登录授权超时（已超过 5 分钟），请重新点击登录。'
            : `${guide.title}：${guide.reason}`;
          this.errorGuide = res.timedOut
            ? analyzeColabCliError(msg, res.code, { timedOut: true, stage: 'LOGGING_IN' })
            : guide;
          this.lastError = msg;
          this.stage = this.tunnel.active ? 'CONNECTED' : 'ERROR';
          this.appendLog('error', msg);
          this.emit();
        })
        .catch(() => undefined);
    }
    const early = await Promise.race([
      done.then((res) => ({ type: 'done' as const, res })),
      new Promise<{ type: 'waiting' }>((resolve) =>
        setTimeout(() => resolve({ type: 'waiting' }), this.pollMs * 2),
      ),
    ]);
    if (early.type === 'done') {
      this.pendingLogin = null;
      const parsed = early.res.code === 0 ? parseWhoamiOutput(early.res.combined) : null;
      if (parsed) {
        this.auth = {
          mode: parsed.authMode,
          loggedIn: true,
          email: parsed.email,
          expiresIn: parsed.expiresIn,
          awaitingCode: false,
          authUrl: null,
        };
        this.errorGuide = null;
        this.lastError = null;
        this.appendLog('info', `Colab CLI 已登录${parsed.email ? `：${parsed.email}` : ''}。`);
        await this.refreshUsageAndSessions();
        this.stage = this.tunnel.active ? 'CONNECTED' : 'IDLE';
        return this.emit();
      }
      this.auth = { ...this.auth, awaitingCode: false, authUrl: null };
      const err = this.createGuidedFailure(early.res.combined, early.res.code, {
        timedOut: early.res.timedOut,
        stage: 'LOGGING_IN',
      });
      this.lastError = err.message;
      this.stage = 'ERROR';
      this.appendLog('error', err.message);
      this.emit();
      throw err;
    }
    return this.view();
  }
  async submitAuthCode(code: string): Promise<ColabStateView> {
    if (!this.pendingLogin) throw colabError('当前没有等待授权码的登录任务，请先点击登录。');
    const pending = this.pendingLogin;
    const cleanCode = code.trim();
    if (!cleanCode) throw colabError('请输入 Google 授权码。');
    pending.submitting = true;
    this.busy = true;
    this.lastError = null;
    this.errorGuide = null;
    this.appendLog('info', '正在提交 Google 授权码并写入系统凭据库…');
    this.emit();
    try {
      pending.child.stdin?.write(`${cleanCode}\n`, () => {
        pending.child.stdin?.end();
      });
      const res = await pending.done;
      if (this.pendingLogin === pending) this.pendingLogin = null;
      if (res.code !== 0) {
        this.auth = { ...this.auth, awaitingCode: false, authUrl: null };
        const err = this.createGuidedFailure(res.combined, res.code, {
          timedOut: res.timedOut,
          stage: 'LOGGING_IN',
        });
        this.lastError = err.message;
        this.stage = 'ERROR';
        this.appendLog('error', err.message);
        this.emit();
        throw err;
      }
      const parsed = parseWhoamiOutput(res.combined);
      this.auth = {
        mode: parsed?.authMode ?? 'oauth2',
        loggedIn: true,
        email: parsed?.email ?? null,
        expiresIn: parsed?.expiresIn ?? null,
        awaitingCode: false,
        authUrl: null,
      };
      this.errorGuide = null;
      this.appendLog(
        'info',
        `Colab CLI 登录成功${this.auth.email ? `（${this.auth.email}）` : ''}。`,
      );
      await this.refreshUsageAndSessions();
      this.stage = this.tunnel.active ? 'CONNECTED' : 'IDLE';
      return this.emit();
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  cancelLogin(): ColabStateView {
    this.killPendingLogin();
    this.auth = { ...this.auth, awaitingCode: false, authUrl: null };
    this.errorGuide = null;
    this.lastError = null;
    if (this.stage === 'LOGGING_IN') this.stage = this.tunnel.active ? 'CONNECTED' : 'IDLE';
    this.appendLog('info', '已取消本次 Colab CLI 登录。');
    return this.emit();
  }
  private killPendingLogin(): void {
    if (!this.pendingLogin) return;
    const { child } = this.pendingLogin;
    this.pendingLogin = null;
    this.killProcessTree(child);
  }
  async logout(): Promise<ColabStateView> {
    if (this.busy) throw colabError('当前有操作正在进行，请先等待完成。');
    this.killPendingLogin();
    this.stopTunnel('账号已退出登录，本地隧道映射已关闭。');
    const linuxVenv = this.linuxManagedVenvDir();
    const venvPy = linuxVenv ? join(linuxVenv, 'bin', 'python3') : null;
    const pythonCandidates = [
      ...(venvPy && this.pathExists(venvPy) ? [venvPy] : []),
      ...((this.environment.pythonPath ?? (await this.findPythonExecutable()))
        ? [this.environment.pythonPath ?? (await this.findPythonExecutable())!]
        : []),
    ];
    for (const py of new Set(pythonCandidates)) {
      const clearScript = [
        'import keyring',
        'from keyring.errors import PasswordDeleteError',
        'try:',
        '    keyring.delete_password("google-colab-cli", "oauth_token")',
        'except PasswordDeleteError:',
        '    pass',
      ].join('\n');
      await this.runCommand(py, ['-c', clearScript], {
        ignoreStdin: true,
        timeoutMs: 10_000,
      }).catch(() => undefined);
    }
    const legacyToken = join(homedir(), '.config', 'colab-cli', 'token.json');
    try {
      rmSync(legacyToken, { force: true });
    } catch {
      // ignore missing legacy file
    }
    this.auth = {
      mode: this.config.authMode,
      loggedIn: false,
      email: null,
      expiresIn: null,
      awaitingCode: false,
      authUrl: null,
    };
    this.usage = EMPTY_USAGE;
    this.sessions = [];
    this.stage = 'IDLE';
    this.lastError = null;
    this.errorGuide = null;
    this.appendLog('info', '已清除 Colab CLI 本地登录凭据。');
    return this.emit();
  }
  private async ensureSshKey(): Promise<string> {
    const keygenPath = this.sshKeygenPath;
    if (!keygenPath) throw colabError('未检测到 OpenSSH ssh-keygen，请先启用系统 OpenSSH 客户端。');
    const colabDir = this.deps.userDataDir
      ? join(this.deps.userDataDir, 'colab')
      : join(homedir(), '.ssh');
    const primaryKey = join(colabDir, 'id_ed25519');
    const fallbackKey = join(homedir(), '.ssh', 'hairuibo_colab_ed25519');
    const prepareKeyAt = async (keyPath: string): Promise<boolean> => {
      mkdirSync(dirname(keyPath), { recursive: true });
      if (!this.pathExists(keyPath) || !this.pathExists(`${keyPath}.pub`)) {
        const res = await this.runCommand(
          keygenPath,
          ['-t', 'ed25519', '-C', SSH_KEY_COMMENT, '-N', '', '-f', keyPath],
          {
            ignoreStdin: true,
            timeoutMs: 20_000,
          },
        );
        if (res.code !== 0) return false;
      }
      normalizeSshPubKey(`${keyPath}.pub`);
      if (this.platform === 'win32') {
        const acct = (() => {
          try {
            return userInfo().username;
          } catch {
            return process.env['USERNAME'] ?? '';
          }
        })();
        const domain = (process.env['USERDOMAIN'] ?? '').trim();
        const qualifiedAcct =
          acct && domain && !acct.includes('\\') && !acct.includes('@')
            ? `${domain}\\${acct}`
            : acct;
        const baseGrants = ['*S-1-5-18:(F)', '*S-1-5-32-544:(F)'];
        let acl = qualifiedAcct
          ? await this.runCommand(
              'icacls',
              [keyPath, '/inheritance:r', '/grant:r', ...baseGrants, `${qualifiedAcct}:(F)`],
              { ignoreStdin: true, timeoutMs: 10_000 },
            ).catch(() => ({ code: 1 }))
          : { code: 1 };
        if (acl.code !== 0) {
          acl = await this.runCommand(
            'icacls',
            [keyPath, '/inheritance:r', '/grant:r', ...baseGrants, '*S-1-3-4:(F)'],
            { ignoreStdin: true, timeoutMs: 10_000 },
          ).catch(() => ({ code: 1 }));
        }
        if (acl.code !== 0) return false;
      }
      return true;
    };
    if (await prepareKeyAt(primaryKey)) return primaryKey;
    if (fallbackKey !== primaryKey && (await prepareKeyAt(fallbackKey))) return fallbackKey;
    throw colabError('无法生成或保护 Ed25519 SSH 密钥文件，请检查本机用户目录权限。');
  }
  async launchAndConnect(requestedSessionName?: string): Promise<ColabStateView> {
    if (this.busy) throw colabError('当前已有 Colab 任务正在执行，请等待完成或先取消。');
    this.busy = true;
    this.lastError = null;
    this.errorGuide = null;
    this.driveAuthUrl = null;
    const opState: ActiveOperation = { aborted: false, child: null, continueDriveAuth: null };
    this.activeOperation = opState;
    let currentStage: ColabConnectionStage = 'CREATING_SESSION';
    let checkedOrCreatedSession = false;
    const assertNotAborted = (): void => {
      if (opState.aborted || this.disposed) throw colabError('用户已取消本次 Colab 启动流程。');
    };
    try {
      if (!this.environment.checked) await this.detectEnvironment();
      if (!this.cliInvocation) throw colabError('尚未检测到 google-colab-cli，请先安装。');
      if (!this.environment.sshAvailable || !this.environment.sshPath) {
        throw colabError('未检测到 Windows OpenSSH（ssh / ssh-keygen），无法建立端口映射隧道。');
      }
      if (!this.auth.loggedIn) {
        const whoami = await this.runColabCli(['whoami'], {
          ignoreStdin: true,
          timeoutMs: 15_000,
          onSpawn: (child) => {
            opState.child = child;
          },
        });
        opState.child = null;
        assertNotAborted();
        const parsed = whoami.code === 0 ? parseWhoamiOutput(whoami.combined) : null;
        if (!parsed) throw colabError('Colab CLI 尚未登录，请先完成登录授权。');
        this.auth = {
          ...this.auth,
          mode: parsed.authMode,
          loggedIn: true,
          email: parsed.email,
          expiresIn: parsed.expiresIn,
        };
      }
      const targetSession = sanitizeSessionName(requestedSessionName ?? this.config.sessionName);
      if (this.config.gpu === 'CPU' && this.config.videoModelPreset !== 'none') {
        throw colabError('视频生成需要 GPU，请选择 GPU；仅调试环境时可选择“不自动检查预设模型”。');
      }
      this.stopTunnel();
      const sessRes = await this.runColabCli(['sessions'], {
        ignoreStdin: true,
        timeoutMs: COMMAND_TIMEOUT_MS,
        onSpawn: (child) => {
          opState.child = child;
        },
      });
      opState.child = null;
      assertNotAborted();
      if (sessRes.code === 0) this.sessions = parseSessionsOutput(sessRes.combined);
      checkedOrCreatedSession = true;
      const existing = this.sessions.find((item) => !item.orphaned && item.name === targetSession);
      if (existing) {
        this.appendLog(
          'info',
          `检测到活跃实例「${targetSession}」（${existing.hardware}），将直接复用该实例。`,
        );
      } else {
        this.stage = 'CREATING_SESSION';
        currentStage = 'CREATING_SESSION';
        const effectiveHighMem =
          this.config.highMem && this.config.gpu !== 'CPU' && this.config.gpu !== 'L4';
        this.appendLog(
          'info',
          `正在申请 Colab 实例「${targetSession}」（${this.config.gpu}${effectiveHighMem ? ' · 高内存' : ''}）…`,
        );
        this.emit();
        const newArgs = ['new', '-s', targetSession];
        if (this.config.gpu !== 'CPU') newArgs.push('--gpu', this.config.gpu);
        if (effectiveHighMem) newArgs.push('--high-mem');
        const waitHintTimer = setTimeout(() => {
          if (opState.aborted || this.disposed) return;
          this.appendLog(
            'info',
            `Google Colab 正在排队分配 ${this.config.gpu} 显卡；如果等待较久说明该型号当前较紧张，可随时点击“取消”改选 T4。`,
          );
          this.emit();
        }, 25_000);
        let newRes: CommandResult;
        try {
          newRes = await this.runColabCli(newArgs, {
            ignoreStdin: true,
            timeoutMs: SESSION_NEW_TIMEOUT_MS,
            extraEnv: {
              COLAB_CLI_ASSIGN_RETRIES: '2',
              COLAB_CLI_RETRY_BACKOFF: '5',
              COLAB_CLI_REQUEST_TIMEOUT: '35',
            },
            onStdoutChunk: (chunk) => this.appendCliOutputLogs(chunk, 'info'),
            onStderrChunk: (chunk) => this.appendCliOutputLogs(chunk, 'warn'),
            onSpawn: (child) => {
              opState.child = child;
            },
          });
        } finally {
          clearTimeout(waitHintTimer);
          opState.child = null;
        }
        assertNotAborted();
        if (newRes.code !== 0 || newRes.timedOut) {
          throw this.createGuidedFailure(newRes.combined, newRes.code, {
            timedOut: newRes.timedOut,
            stage: 'CREATING_SESSION',
            gpu: this.config.gpu,
          });
        }
      }
      if (this.config.mountDrive) {
        currentStage = 'MOUNTING_DRIVE';
        await this.mountDriveWithInteractiveSupport(targetSession, opState);
        assertNotAborted();
      }
      if (this.config.videoModelPreset !== 'none') {
        this.stage = this.config.autoDownloadMissingModels
          ? 'DOWNLOADING_MODELS'
          : 'PREPARING_MODELS';
        currentStage = this.stage;
        this.appendLog(
          'info',
          '正在自动准备视频模型；已有完整文件会复用，首次准备可能需要较长时间。',
        );
        this.emit();
        const modelResult = await this.runExecWithWsRetry(
          targetSession,
          buildRemoteModelSyncScript({
            preset: this.config.videoModelPreset,
            driveModelsDir: this.config.driveModelsDir,
            localModelsDir: this.config.localModelsDir,
            comfyDir: this.config.remoteComfyDir,
            downloadMissing: this.config.autoDownloadMissingModels,
            syncToLocal: this.config.syncModelsToLocalSsd,
          }),
          { timeoutMs: MODEL_SYNC_TIMEOUT_MS, timeoutSec: 2400, opState },
        );
        assertNotAborted();
        if (modelResult.code !== 0 || modelResult.timedOut) {
          throw this.createGuidedFailure(modelResult.combined, modelResult.code, {
            timedOut: modelResult.timedOut,
            stage: currentStage,
            gpu: this.config.gpu,
          });
        }
        this.models = parseModelsSummaryFromOutput(modelResult.combined, this.now());
        this.modelsSessionName = targetSession;
        if (!this.models?.readyForVideo) {
          throw colabError(
            '视频模型尚未准备完整。请开启缺失模型下载与高速盘同步，或检查模型文件后重试。',
          );
        }
      }
      this.stage = 'STARTING_COMFYUI';
      currentStage = 'STARTING_COMFYUI';
      this.appendLog(
        'info',
        `正在 Colab 实例「${targetSession}」内启动 ComfyUI（远程端口 ${this.config.remotePort}）…`,
      );
      this.emit();
      const script = buildRemoteComfyBootstrapScript({
        remotePort: this.config.remotePort,
        remoteComfyDir: this.config.remoteComfyDir,
        localModelsDir: this.config.localModelsDir,
        mountDrive: this.config.mountDrive,
        extraLaunchArgs: this.config.extraLaunchArgs,
        preStartScript: await this.checkedPreStartScript(),
        starterWorkflows: buildColabStarterWorkflows(),
      });
      const execRes = await this.runExecWithWsRetry(targetSession, script, {
        timeoutMs: COMFY_BOOTSTRAP_TIMEOUT_MS,
        timeoutSec: 600,
        opState,
      });
      assertNotAborted();
      if (
        execRes.code !== 0 ||
        execRes.timedOut ||
        !/COMFYUI_(?:READY|ALREADY_RUNNING)/u.test(execRes.combined)
      ) {
        throw this.createGuidedFailure(execRes.combined, execRes.code, {
          timedOut: execRes.timedOut,
          stage: 'STARTING_COMFYUI',
          gpu: this.config.gpu,
        });
      }
      this.stage = 'STARTING_TUNNEL';
      currentStage = 'STARTING_TUNNEL';
      this.emit();
      const keyPath = await this.ensureSshKey();
      assertNotAborted();
      const localPort = await this.findPortFn(PREFERRED_LOCAL_PORT);
      assertNotAborted();
      const mappedUrl = await this.establishTunnelWithRetry(
        targetSession,
        localPort,
        this.config.remotePort,
        keyPath,
        opState,
      );
      assertNotAborted();
      this.appendLog('info', '正在检查视频生成节点与模型是否可用…');
      this.emit();
      await verifyColabVideoEndpoint(this.fetcher, mappedUrl, this.config.videoModelPreset);
      assertNotAborted();
      this.tunnel = {
        active: true,
        sessionName: targetSession,
        localPort,
        remotePort: this.config.remotePort,
        mappedUrl,
      };
      this.errorGuide = null;
      this.stage = 'CONNECTING_MIRROR';
      this.appendLog('info', `本地映射隧道已就绪，正在自动连接到 ComfyUI：${mappedUrl}`);
      this.emit();
      this.deps.connectMirror(mappedUrl);
      this.stage = 'CONNECTED';
      this.appendLog(
        'info',
        this.config.videoModelPreset === 'none'
          ? '云端已连接，当前未启用视频模型预设。'
          : '云端视频环境已就绪，可在作品集选择镜头并生成视频；结束使用后请停止实例。',
      );
      this.emit();
      void this.refreshUsageAndSessions()
        .then(() => {
          if (!this.disposed) this.emit();
        })
        .catch(() => undefined);
      return this.view();
    } catch (error) {
      const failureStage: ColabConnectionStage =
        this.stage === 'WAITING_DRIVE_AUTH' ? 'WAITING_DRIVE_AUTH' : currentStage;
      const message = this.recordCaughtFailure(error, {
        stage: failureStage,
        gpu: this.config.gpu,
      });
      this.driveAuthUrl = null;
      this.stopTunnel();
      this.stage = this.tunnel.active ? 'CONNECTED' : 'ERROR';
      this.emit();
      if (checkedOrCreatedSession && this.cliInvocation && !this.disposed) {
        void this.refreshUsageAndSessions()
          .then(() => {
            if (!this.disposed) this.emit();
          })
          .catch(() => undefined);
      }
      throw colabError(message);
    } finally {
      if (this.activeOperation === opState) this.activeOperation = null;
      this.driveAuthUrl = null;
      this.busy = false;
      this.emit();
    }
  }
  private async mountDriveWithInteractiveSupport(
    sessionName: string,
    opState: ActiveOperation,
    attempt = 0,
    onDriveStage?: (waiting: boolean) => void,
  ): Promise<void> {
    this.stage = 'MOUNTING_DRIVE';
    this.appendLog('info', '正在挂载 Google Drive 到 /content/drive…');
    this.emit();
    const driveState: { stage: ColabConnectionStage } = { stage: 'MOUNTING_DRIVE' };
    let promptSeen = false;
    let browserOpened = false;
    let outputAccum = '';
    let childRef: ChildProcess | null = null;
    const handleDriveChunk = (chunk: string): void => {
      outputAccum = appendOutputTail(outputAccum, chunk);
      this.appendCliOutputLogs(chunk, 'info');
      if (!promptSeen && isDriveAuthPrompt(outputAccum)) {
        promptSeen = true;
        this.stage = 'WAITING_DRIVE_AUTH';
        driveState.stage = 'WAITING_DRIVE_AUTH';
        opState.continueDriveAuth = () => {
          const stdin = childRef?.stdin;
          if (!stdin?.writable) {
            throw colabError('Google Drive 授权连接已断开，请重新启动后重试。');
          }
          opState.continueDriveAuth = null;
          this.driveAuthUrl = null;
          this.stage = 'MOUNTING_DRIVE';
          driveState.stage = 'MOUNTING_DRIVE';
          this.appendLog('info', '已确认 Google Drive 授权，继续完成挂载…');
          this.emit();
          onDriveStage?.(false);
          stdin.write('\n');
        };
        onDriveStage?.(true);
      }
      if (opState.continueDriveAuth && !browserOpened) {
        // The CLI can emit the authorization heading and the URL in separate chunks.
        const clean = stripAnsi(outputAccum);
        const lastCompleteLine = clean.lastIndexOf('\n');
        const url =
          lastCompleteLine < 0 ? null : extractDriveAuthUrl(clean.slice(0, lastCompleteLine + 1));
        if (url) {
          browserOpened = true;
          this.driveAuthUrl = url;
          void this.openExternalUrl(url).catch(() => undefined);
        }
      }
      this.emit();
    };
    const res = await this.runColabCli(['drivemount', '-s', sessionName], {
      timeoutMs: DRIVEMOUNT_TIMEOUT_MS,
      onStdoutChunk: handleDriveChunk,
      onStderrChunk: handleDriveChunk,
      onSpawn: (child) => {
        childRef = child;
        opState.child = child;
      },
    });
    const failedStage = driveState.stage;
    opState.child = null;
    opState.continueDriveAuth = null;
    this.driveAuthUrl = null;
    if (opState.aborted) return;
    const output = stripAnsi(res.combined);
    const mounted = /\b(?:Mounted at|Drive already mounted at) \/content\/drive(?=\s|;|$)/iu.test(
      output,
    );
    const connectionLost = res.code !== 0 && /Connection was lost/iu.test(output);
    if (
      attempt === 0 &&
      !res.timedOut &&
      (connectionLost || /ValueError:\s*mount failed/iu.test(output))
    ) {
      this.appendLog('warn', 'Google Drive 挂载未完成，正在同一实例重试一次…');
      this.emit();
      await new Promise((resolve) => setTimeout(resolve, Math.min(2000, this.pollMs * 5)));
      if (opState.aborted || this.disposed) return;
      return this.mountDriveWithInteractiveSupport(sessionName, opState, attempt + 1, onDriveStage);
    }
    if (res.code !== 0 || res.timedOut) {
      throw this.createGuidedFailure(res.combined, res.code, {
        timedOut: res.timedOut,
        stage: failedStage,
        gpu: this.config.gpu,
      });
    }
    if (!mounted) {
      throw colabError(
        'Google Drive 挂载未成功。请确认浏览器使用的是 Colab 登录账号，然后重新准备云端。',
      );
    }
  }
  private async hasMountedDrive(sessionName: string, opState: ActiveOperation): Promise<boolean> {
    const probe = await this.runExecWithWsRetry(
      sessionName,
      'import os\n' +
        'if os.path.ismount("/content/drive") and os.path.isdir("/content/drive/MyDrive"):\n' +
        '    print("HAIRUIBO_DRIVE_MOUNTED", flush=True)\n',
      { timeoutMs: 20_000, timeoutSec: 16, opState, forceExec: true },
    ).catch(() => null);
    this.assertTelaOperation(opState);
    return (
      probe?.code === 0 &&
      !probe.timedOut &&
      probe.stdout.split(/\r?\n/u).some((line) => line.trim() === 'HAIRUIBO_DRIVE_MOUNTED')
    );
  }
  async runTelaColabOperation(options: TelaColabOperation): Promise<{
    sessionName: string;
    sessionEndpoint: string;
    output: string;
    mappedUrl: string | null;
  }> {
    const target = sanitizeSessionName(options.sessionName);
    if (target === this.config.sessionName || target === this.tunnel.sessionName) {
      throw colabError('Tela 需要独立的 Colab 实例名称，不能使用 ComfyUI 实例。');
    }
    return this.withTelaOperation(options.signal, async (opState) => {
      const announce = options.onStage;
      const requireSessions = async (): Promise<ColabSessionInfo[]> => {
        const result = await this.runColabCli(['sessions'], {
          ignoreStdin: true,
          timeoutMs: COMMAND_TIMEOUT_MS,
          onSpawn: (child) => {
            opState.child = child;
          },
        });
        opState.child = null;
        this.assertTelaOperation(opState);
        if (result.code !== 0 || result.timedOut) {
          throw this.createGuidedFailure(result.combined, result.code, {
            timedOut: result.timedOut,
          });
        }
        this.sessions = parseSessionsOutput(result.combined);
        return this.sessions;
      };
      announce?.('PROVISIONING_COLAB', '正在查询 Colab 实例与 GPU…');
      const identity = await this.runColabCli(['whoami'], {
        ignoreStdin: true,
        timeoutMs: 15_000,
        onSpawn: (child) => {
          opState.child = child;
        },
      });
      opState.child = null;
      this.assertTelaOperation(opState);
      const account = identity.code === 0 ? parseWhoamiOutput(identity.combined) : null;
      if (!account) {
        throw colabError('Colab CLI 尚未登录，请先在 Colab 面板完成登录授权。');
      }
      this.auth = {
        ...this.auth,
        mode: account.authMode,
        loggedIn: true,
        email: account.email,
        expiresIn: account.expiresIn,
      };
      const match = (item: ColabSessionInfo): boolean => !item.orphaned && item.name === target;
      let session = (await requireSessions()).find(match);
      if (!session) {
        if (options.reuseOnly) {
          throw Object.assign(colabError('原 Colab 实例已经停止，无法恢复已提交的 Tela 任务。'), {
            name: 'TelaRuntimeGoneError',
          });
        }
        announce?.('PROVISIONING_COLAB', `正在申请 Colab ${options.gpu} 实例…`);
        const created = await this.runColabCli(['new', '-s', target, '--gpu', options.gpu], {
          ignoreStdin: true,
          timeoutMs: SESSION_NEW_TIMEOUT_MS,
          onSpawn: (child) => {
            opState.child = child;
          },
          onStdoutChunk: (chunk) => options.onLog?.('info', chunk),
          onStderrChunk: (chunk) => options.onLog?.('warn', chunk),
        });
        opState.child = null;
        this.assertTelaOperation(opState);
        if (created.code !== 0 || created.timedOut) {
          throw this.createGuidedFailure(created.combined, created.code, {
            timedOut: created.timedOut,
            stage: 'CREATING_SESSION',
            gpu: options.gpu,
          });
        }
        session = (await requireSessions()).find(match);
      }
      if (
        !session ||
        !new RegExp(`\\b${options.gpu}\\b`, 'iu').test(`${session.hardware} ${session.variant}`)
      ) {
        throw colabError(`Tela 需要 ${options.gpu} 实例，同名实例未就绪或 GPU 类型不符。`);
      }
      if (options.mountDrive) {
        announce?.('SYNCING_MODELS', '正在检查 Google Drive 挂载…');
        if (await this.hasMountedDrive(target, opState)) {
          options.onLog?.('info', '已确认 Google Drive 挂载，继续同步模型。');
        } else {
          announce?.('SYNCING_MODELS', '正在挂载 Google Drive…');
          await this.mountDriveWithInteractiveSupport(target, opState, 0, (waiting) => {
            if (waiting) {
              announce?.('WAITING_DRIVE_AUTH', '等待完成 Google Drive 授权…');
            } else {
              announce?.('SYNCING_MODELS', '正在完成 Google Drive 挂载…');
            }
          });
        }
        this.assertTelaOperation(opState);
      }
      announce?.('SYNCING_MODELS', '正在检查和同步 Tela 运行文件…');
      const result = await this.runExecWithWsRetry(target, options.remoteScript, {
        timeoutMs: options.timeoutMs,
        timeoutSec: Math.ceil(options.timeoutMs / 1000),
        opState,
        forceExec: true,
        onChunk: (text) => {
          if (text.includes('TELA_SERVER:')) {
            announce?.('STARTING_SERVER', '正在启动远端 Tela HTTP 服务…');
          }
          options.onLog?.('info', text);
        },
      });
      this.assertTelaOperation(opState);
      if (result.code !== 0 || result.timedOut) {
        if (
          options.reuseOnly &&
          result.stdout.split(/\r?\n/u).some((line) => line.trim() === 'TELA_RUNTIME_GONE')
        ) {
          throw Object.assign(colabError('原 Colab Tela 进程已停止或切换模型，无法恢复任务。'), {
            name: 'TelaRuntimeGoneError',
          });
        }
        throw this.createGuidedFailure(result.combined, result.code, {
          timedOut: result.timedOut,
          gpu: options.gpu,
        });
      }
      let mappedUrl: string | null = null;
      const tunnel = options.openTunnelOnPort;
      if (tunnel) {
        if (!result.combined.split(/\r?\n/u).some((line) => line.trim() === 'TELA_READY')) {
          throw colabError('远端 Tela 启动脚本未报告 TELA_READY。');
        }
        if (!this.environment.sshAvailable || !this.environment.sshPath) {
          throw colabError('未检测到 OpenSSH，无法连接远端 Tela。');
        }
        announce?.('STARTING_TUNNEL', '正在建立 Tela SSH 隧道…');
        this.disconnectTelaTunnel();
        const keyPath = await this.ensureSshKey();
        const localPort = await this.findPortFn(tunnel.preferredLocalPort);
        this.assertTelaOperation(opState);
        mappedUrl = await this.establishTunnelWithRetry(
          target,
          localPort,
          tunnel.remotePort,
          keyPath,
          opState,
          tunnel.probePath,
          'tela',
        );
      }
      if (!this.usage.updatedAt || Date.now() - Date.parse(this.usage.updatedAt) > 60_000) {
        const usage = await this.runColabCli(['usage'], {
          ignoreStdin: true,
          timeoutMs: 4000,
          onSpawn: (child) => {
            opState.child = child;
          },
        }).catch(() => null);
        opState.child = null;
        const balance = usage?.code === 0 ? parseUsageOutput(usage.combined) : null;
        if (balance) {
          this.usage = { ...balance, updatedAt: this.now() };
        }
      }
      if (this.isOperationAborted(opState)) {
        if (tunnel) {
          this.disconnectTelaTunnel();
        }
        this.assertTelaOperation(opState);
      }
      return {
        sessionName: target,
        sessionEndpoint: session.endpoint,
        output: result.combined,
        mappedUrl,
      };
    });
  }
  runTelaStagingScript(sessionName: string, script: string, signal?: AbortSignal): Promise<void> {
    if (this.telaTunnelSession !== sessionName) {
      return Promise.reject(colabError('Tela 隧道已断开，无法传输首尾帧。'));
    }
    return this.withTelaOperation(signal, async (opState) => {
      const result = await this.runExecWithWsRetry(sessionName, script, {
        timeoutMs: 90_000,
        timeoutSec: 85,
        opState,
        forceExec: true,
      });
      this.assertTelaOperation(opState);
      if (result.code !== 0 || result.timedOut || !result.combined.includes('TELA_STAGE_OK')) {
        throw colabError('Tela 首尾帧传输或清理失败。请检查 Colab 连接和可用空间。');
      }
    });
  }
  private assertTelaOperation(operation: ActiveOperation): void {
    if (this.isOperationAborted(operation)) {
      throw colabError('已取消 Tela Colab 操作。');
    }
  }
  private async withTelaOperation<TResult>(
    signal: AbortSignal | undefined,
    run: (operation: ActiveOperation) => Promise<TResult>,
  ): Promise<TResult> {
    if (this.disposed || this.busy) {
      throw colabError('Colab 管理服务已关闭或当前有其他操作正在执行。');
    }
    signal?.throwIfAborted();
    const priorStage = this.stage;
    const operation: ActiveOperation = { aborted: false, child: null, continueDriveAuth: null };
    const abort = (): void => {
      operation.aborted = true;
      if (operation.child) {
        this.killProcessTree(operation.child);
      }
    };
    this.busy = true;
    this.errorGuide = null;
    this.activeOperation = operation;
    signal?.addEventListener('abort', abort, { once: true });
    try {
      if (!this.environment.checked) {
        await this.detectEnvironment();
      }
      this.assertTelaOperation(operation);
      if (!this.cliInvocation) {
        throw colabError('尚未检测到 google-colab-cli，请先安装。');
      }
      const result = await run(operation);
      return result;
    } finally {
      signal?.removeEventListener('abort', abort);
      this.activeOperation = null;
      this.driveAuthUrl = null;
      this.stage = priorStage;
      this.busy = false;
      this.emit();
    }
  }
  private async establishTunnelWithRetry(
    sessionName: string,
    localPort: number,
    remotePort: number,
    keyPath: string,
    opState: ActiveOperation,
    probePath = '/system_stats',
    kind: 'comfy' | 'tela' = 'comfy',
  ): Promise<string> {
    try {
      return await this.startSshTunnelAttempt(
        sessionName,
        localPort,
        remotePort,
        keyPath,
        opState,
        probePath,
        kind,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const guide = this.currentErrorGuide();
      if (
        !opState.aborted &&
        (guide?.kind === 'SSH_LIMIT' || /并发|429|already-active|limit|连接数/iu.test(msg))
      ) {
        this.errorGuide = null;
        this.appendLog('warn', '检测到云端 SSH 连接正在释放，等待片刻后自动重试一次…');
        this.emit();
        await new Promise((resolve) => setTimeout(resolve, Math.min(2500, this.pollMs * 4)));
        if (this.isOperationAborted(opState)) {
          throw colabError('用户已取消本次 Colab 启动流程。');
        }
        return this.startSshTunnelAttempt(
          sessionName,
          localPort,
          remotePort,
          keyPath,
          opState,
          probePath,
          kind,
        );
      }
      throw error;
    }
  }
  private async startSshTunnelAttempt(
    sessionName: string,
    localPort: number,
    remotePort: number,
    keyPath: string,
    opState: ActiveOperation,
    probePath = '/system_stats',
    kind: 'comfy' | 'tela' = 'comfy',
  ): Promise<string> {
    if (!this.cliInvocation || !this.environment.sshPath) {
      throw colabError('缺少 Colab CLI 或 OpenSSH 客户端。');
    }
    const proxyArgs = [
      ...this.authGlobalFlags(),
      'ssh',
      '--proxy-mode',
      '-s',
      sessionName,
      '--identity',
      keyPath,
    ];
    const buildProxyCommand =
      this.platform === 'win32' ? buildWindowsProxyCommand : buildPosixProxyCommand;
    const proxyCommand = buildProxyCommand(
      this.cliInvocation.command,
      this.cliInvocation.prefixArgs,
      proxyArgs,
    );
    const nullHosts = this.platform === 'win32' ? 'NUL' : '/dev/null';
    const sshArgs = [
      '-N',
      '-T',
      '-F',
      nullHosts,
      '-o',
      `ProxyCommand=${proxyCommand}`,
      '-o',
      'StrictHostKeyChecking=no',
      '-o',
      `UserKnownHostsFile=${nullHosts}`,
      '-o',
      'BatchMode=yes',
      '-o',
      'ServerAliveInterval=30',
      '-o',
      'ServerAliveCountMax=3',
      '-o',
      'ExitOnForwardFailure=yes',
      '-o',
      'LogLevel=ERROR',
      '-i',
      keyPath,
      '-L',
      `127.0.0.1:${localPort}:127.0.0.1:${remotePort}`,
      'root@colab-runtime',
    ];
    this.appendLog(
      'info',
      `正在启动 OpenSSH 端口转发：127.0.0.1:${localPort} -> Colab:${remotePort}`,
    );
    this.emit();
    const child = this.spawnFn(this.environment.sshPath, sshArgs, {
      windowsHide: true,
      shell: false,
      env: this.childEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const isTela = kind === 'tela';
    const stopAttempt = (): void => {
      if (isTela && this.telaTunnelProcess === child) {
        this.disconnectTelaTunnel();
      } else if (!isTela && this.tunnelProcess === child) {
        this.killTunnelProcess();
      }
    };
    if (isTela) {
      this.telaTunnelProcess = child;
      this.telaTunnelSession = sessionName;
    } else {
      this.tunnelProcess = child;
    }
    let stderrLog = '';
    const procState: {
      exitedEarly: { code: number | null } | null;
      spawnError: Error | null;
    } = { exitedEarly: null, spawnError: null };
    child.stderr.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString();
      stderrLog = appendOutputTail(stderrLog, text);
      this.appendCliOutputLogs(text, 'warn');
    });
    child.stdout.on('data', (chunk: Buffer | string) => {
      this.appendCliOutputLogs(chunk.toString(), 'info');
    });
    child.once('error', (err) => {
      procState.spawnError = err;
    });
    child.once('close', (code) => {
      procState.exitedEarly = { code };
      if (isTela && this.telaTunnelProcess === child) {
        this.telaTunnelProcess = null;
        this.telaTunnelSession = null;
      }
      if (this.tunnelProcess === child) {
        this.tunnelProcess = null;
        if (this.tunnel.active && !this.disposed) {
          this.tunnel = EMPTY_TUNNEL;
          this.stage = 'IDLE';
          this.appendLog(
            'warn',
            `Colab SSH 隧道已关闭${code !== null ? `（退出码 ${code}）` : ''}。`,
          );
          this.emit();
        }
      }
    });
    const hasExited = (): boolean => procState.exitedEarly !== null;
    const mappedUrl = `http://127.0.0.1:${localPort}`;
    const normalizedProbe = probePath.startsWith('/') ? probePath : `/${probePath}`;
    const deadline = Date.now() + TUNNEL_READY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, this.pollMs));
      if (opState.aborted || this.disposed) {
        stopAttempt();
        throw colabError('用户已取消本次 Colab 启动流程。');
      }
      if (procState.spawnError) {
        stopAttempt();
        throw this.createGuidedFailure(String(procState.spawnError), null, {
          stage: 'STARTING_TUNNEL',
          gpu: this.config.gpu,
        });
      }
      if (procState.exitedEarly) {
        stopAttempt();
        throw this.createGuidedFailure(stderrLog, procState.exitedEarly.code, {
          stage: 'STARTING_TUNNEL',
          gpu: this.config.gpu,
        });
      }
      try {
        const res = await this.fetcher(`${mappedUrl}${normalizedProbe}`, {
          method: 'GET',
          signal: AbortSignal.timeout(2000),
        });
        await res.body?.cancel().catch(() => undefined);
        if (res.ok && !hasExited()) return mappedUrl;
      } catch {
        // Tunnel handshake or forwarding still initializing; keep polling.
      }
    }
    stopAttempt();
    throw this.createGuidedFailure(
      stderrLog.trim() ? stderrLog : 'timed out establishing ssh tunnel',
      null,
      { timedOut: true, stage: 'STARTING_TUNNEL', gpu: this.config.gpu },
    );
  }
  disconnectTelaTunnel(): void {
    const child = this.telaTunnelProcess;
    this.telaTunnelProcess = null;
    this.telaTunnelSession = null;
    if (child) {
      this.killProcessTree(child);
    }
  }
  private killTunnelProcess(): void {
    if (!this.tunnelProcess) return;
    const proc = this.tunnelProcess;
    this.tunnelProcess = null;
    this.killProcessTree(proc);
  }
  private stopTunnel(logReason?: string): void {
    this.killTunnelProcess();
    this.models = null;
    this.modelsSessionName = null;
    if (this.tunnel.active || logReason) {
      this.tunnel = EMPTY_TUNNEL;
      if (logReason) this.appendLog('info', logReason);
    }
  }
  private reconnectMappedMirror(): ColabStateView {
    if (!this.tunnel.active || !this.tunnel.mappedUrl) {
      throw colabError('当前没有活跃的 Colab 端口映射，请先启动并连接实例。');
    }
    this.appendLog('info', `正在重新连接 ComfyUI 镜像：${this.tunnel.mappedUrl}`);
    this.deps.connectMirror(this.tunnel.mappedUrl);
    this.stage = 'CONNECTED';
    this.lastError = null;
    this.errorGuide = null;
    return this.emit();
  }
  async stopSession(sessionName: string): Promise<ColabStateView> {
    if (this.busy) throw colabError('当前有操作正在进行，请先等待完成或取消当前任务。');
    if (!this.environment.checked) await this.detectEnvironment();
    if (!this.cliInvocation) throw colabError('尚未检测到 google-colab-cli。');
    if (this.tunnel.active && this.tunnel.sessionName === sessionName) {
      this.stopTunnel(`准备停止实例「${sessionName}」，已关闭本地隧道。`);
    }
    if (this.telaTunnelSession === sessionName) {
      this.disconnectTelaTunnel();
    }
    this.busy = true;
    this.lastError = null;
    this.errorGuide = null;
    this.appendLog('info', `正在停止 Colab 实例「${sessionName}」以结束计费…`);
    this.emit();
    try {
      const res = await this.runColabCli(['stop', '-s', sessionName], {
        ignoreStdin: true,
        timeoutMs: COMMAND_TIMEOUT_MS,
        onStdoutChunk: (c) => this.appendCliOutputLogs(c, 'info'),
        onStderrChunk: (c) => this.appendCliOutputLogs(c, 'warn'),
      });
      if (res.code !== 0 || res.timedOut) {
        throw this.createGuidedFailure(res.combined, res.code, { timedOut: res.timedOut });
      }
      await this.refreshUsageAndSessions();
      this.stage = this.tunnel.active ? 'CONNECTED' : 'IDLE';
      this.appendLog('info', `已停止实例「${sessionName}」。`);
      return this.emit();
    } catch (error) {
      const message = this.recordCaughtFailure(error);
      this.stage = this.tunnel.active ? 'CONNECTED' : 'ERROR';
      this.emit();
      throw colabError(message);
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  async stopAllSessions(): Promise<ColabStateView> {
    if (this.busy) throw colabError('当前有操作正在进行，请先等待完成或取消当前任务。');
    if (!this.environment.checked) await this.detectEnvironment();
    if (!this.cliInvocation) throw colabError('尚未检测到 google-colab-cli。');
    this.stopTunnel('准备停止全部 Colab 实例，已关闭本地隧道。');
    this.disconnectTelaTunnel();
    this.busy = true;
    this.lastError = null;
    this.errorGuide = null;
    this.appendLog('info', '正在停止所有 CLI 管理的 Colab 实例…');
    this.emit();
    try {
      const res = await this.runColabCli(['stop', '--all'], {
        ignoreStdin: true,
        timeoutMs: COMMAND_TIMEOUT_MS,
        onStdoutChunk: (c) => this.appendCliOutputLogs(c, 'info'),
        onStderrChunk: (c) => this.appendCliOutputLogs(c, 'warn'),
      });
      if (res.code !== 0 || res.timedOut) {
        throw this.createGuidedFailure(res.combined, res.code, { timedOut: res.timedOut });
      }
      await this.refreshUsageAndSessions();
      this.stage = 'IDLE';
      this.appendLog('info', '已停止全部 CLI 管理的 Colab 实例。');
      return this.emit();
    } catch (error) {
      const message = this.recordCaughtFailure(error);
      this.stage = 'ERROR';
      this.emit();
      throw colabError(message);
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  async openColabUrl(sessionName: string): Promise<ColabStateView> {
    if (!this.environment.checked) await this.detectEnvironment();
    if (!this.cliInvocation) throw colabError('尚未检测到 google-colab-cli。');
    const res = await this.runColabCli(['url', '-s', sessionName], {
      ignoreStdin: true,
      timeoutMs: COMMAND_TIMEOUT_MS,
    });
    if (res.code !== 0) {
      throw colabError(explainColabCliError(res.combined, res.code));
    }
    const attachUrl = extractColabAttachUrl(res.combined);
    if (!attachUrl) throw colabError('未获取到 Colab 实例网页链接。');
    await this.openExternalUrl(attachUrl);
    this.appendLog('info', `已在浏览器中打开实例「${sessionName}」的 Colab 页面。`);
    return this.emit();
  }
  isConnectedToTargetSession(): boolean {
    return Boolean(this.tunnel.active && this.tunnel.sessionName);
  }
  hasRequiredVideoModelsCached(): boolean {
    return this.models?.readyForVideo === true;
  }
  async ensureVideoModelsReadyIfConnected(): Promise<ColabVideoPresetId | false> {
    if (!this.isConnectedToTargetSession() || this.config.videoModelPreset === 'none') {
      return false;
    }
    if (
      this.models?.readyForVideo &&
      this.models.preset === this.config.videoModelPreset &&
      this.modelsSessionName === this.tunnel.sessionName
    ) {
      return this.config.videoModelPreset;
    }
    if (this.busy) throw colabError('当前 Colab 模型套餐尚未就绪，请等待模型准备完成后再生成。');
    const view = await this.prepareModels(this.tunnel.sessionName ?? undefined);
    if (!view.models?.readyForVideo) throw colabError('当前 Colab 模型套餐尚未准备完整。');
    return view.models.preset;
  }
  private async resolveActiveSessionForModels(
    requestedSessionName: string | undefined,
    opState: ActiveOperation,
  ): Promise<string> {
    const sessRes = await this.runColabCli(['sessions'], {
      ignoreStdin: true,
      timeoutMs: COMMAND_TIMEOUT_MS,
      onSpawn: (child) => {
        opState.child = child;
      },
    });
    opState.child = null;
    if (sessRes.code === 0) this.sessions = parseSessionsOutput(sessRes.combined);
    const preferred = sanitizeSessionName(
      requestedSessionName ?? this.tunnel.sessionName ?? this.config.sessionName,
    );
    const activeSessions = this.sessions.filter((item) => !item.orphaned);
    const matched = activeSessions.find((item) => item.name === preferred);
    if (matched) return matched.name;
    if (!requestedSessionName && activeSessions.length === 1 && activeSessions[0]) {
      return activeSessions[0].name;
    }
    throw colabError('当前没有运行中的 Colab 实例，请先启动并连接实例。');
  }
  private async runRemoteModelOperation(options: {
    readonly requestedSessionName?: string;
    readonly stage: ColabConnectionStage;
    readonly mountDriveFirst: boolean;
    readonly restartComfyIfChanged: boolean;
    readonly timeoutMs: number;
    readonly startLog: string;
    readonly buildScript: () => string;
  }): Promise<ColabStateView> {
    if (this.busy) throw colabError('当前已有 Colab 任务正在执行，请等待完成或先取消。');
    this.busy = true;
    this.lastError = null;
    this.errorGuide = null;
    this.driveAuthUrl = null;
    const prevStage = this.stage === 'CONNECTED' ? 'CONNECTED' : 'IDLE';
    const opState: ActiveOperation = { aborted: false, child: null, continueDriveAuth: null };
    this.activeOperation = opState;
    const assertNotAborted = (): void => {
      if (opState.aborted || this.disposed) throw colabError('用户已取消本次模型操作。');
    };
    try {
      if (!this.environment.checked) await this.detectEnvironment();
      if (!this.cliInvocation) throw colabError('尚未检测到 google-colab-cli，请先安装。');
      const targetSession = await this.resolveActiveSessionForModels(
        options.requestedSessionName,
        opState,
      );
      assertNotAborted();
      if (options.mountDriveFirst && this.config.mountDrive) {
        await this.mountDriveWithInteractiveSupport(targetSession, opState);
        assertNotAborted();
      }
      this.stage = options.stage;
      this.appendLog('info', options.startLog);
      this.emit();
      const script = options.buildScript();
      const timeoutSec = Math.max(60, Math.round(options.timeoutMs / 1000));
      const execRes = await this.runExecWithWsRetry(targetSession, script, {
        timeoutMs: options.timeoutMs,
        timeoutSec,
        opState,
      });
      assertNotAborted();
      if (execRes.code !== 0 || execRes.timedOut) {
        throw this.createGuidedFailure(execRes.combined, execRes.code, {
          timedOut: execRes.timedOut,
          stage: options.stage,
          gpu: this.config.gpu,
        });
      }
      const parsed = parseModelsSummaryFromOutput(execRes.combined, this.now());
      if (!parsed) throw colabError('云端未返回有效的模型检查结果，请重新检查模型。');
      if (parsed) {
        this.models = parsed;
        this.modelsSessionName = targetSession;
        const driveCount = parsed.files.filter((f) => f.inDrive).length;
        const localCount = parsed.files.filter((f) => f.inLocalSsd).length;
        this.appendLog(
          'info',
          `模型检查完成：Google Drive ${driveCount}/${parsed.files.length} 个，本地高速盘 ${localCount}/${parsed.files.length} 个。`,
        );
      }
      const changed = /HAIRUIBO_MODELS_CHANGED=1/u.test(execRes.combined);
      if (changed && options.restartComfyIfChanged) {
        this.stage = 'STARTING_COMFYUI';
        this.appendLog('info', '本地高速盘模型已更新，正在刷新远端 ComfyUI 模型列表…');
        this.emit();
        const restartScript = buildRemoteComfyBootstrapScript({
          remotePort: this.config.remotePort,
          remoteComfyDir: this.config.remoteComfyDir,
          localModelsDir: this.config.localModelsDir,
          mountDrive: this.config.mountDrive,
          extraLaunchArgs: this.config.extraLaunchArgs,
          preStartScript: await this.checkedPreStartScript(),
          forceRestart: true,
          starterWorkflows: buildColabStarterWorkflows(),
        });
        const restartRes = await this.runExecWithWsRetry(targetSession, restartScript, {
          timeoutMs: COMFY_BOOTSTRAP_TIMEOUT_MS,
          timeoutSec: 600,
          opState,
        });
        assertNotAborted();
        if (
          restartRes.code !== 0 ||
          restartRes.timedOut ||
          !/COMFYUI_(?:READY|ALREADY_RUNNING)/u.test(restartRes.combined)
        ) {
          throw this.createGuidedFailure(restartRes.combined, restartRes.code, {
            timedOut: restartRes.timedOut,
            stage: 'STARTING_COMFYUI',
            gpu: this.config.gpu,
          });
        }
        if (this.tunnel.active && this.tunnel.mappedUrl) {
          this.deps.connectMirror(this.tunnel.mappedUrl);
        }
      }
      this.stage = this.tunnel.active ? 'CONNECTED' : prevStage;
      return this.emit();
    } catch (error) {
      const message = this.recordCaughtFailure(error, {
        stage: options.stage,
        gpu: this.config.gpu,
      });
      this.stage = this.tunnel.active ? 'CONNECTED' : 'ERROR';
      this.emit();
      throw colabError(message);
    } finally {
      if (this.activeOperation === opState) this.activeOperation = null;
      this.driveAuthUrl = null;
      this.busy = false;
      this.emit();
    }
  }
  inspectModels(requestedSessionName?: string): Promise<ColabStateView> {
    return this.runRemoteModelOperation({
      requestedSessionName,
      stage: this.stage === 'CONNECTED' ? 'CONNECTED' : 'REFRESHING',
      mountDriveFirst: false,
      restartComfyIfChanged: false,
      timeoutMs: COMMAND_TIMEOUT_MS * 2,
      startLog: '正在检查 Google Drive 与 Colab 本地高速盘中的模型状态…',
      buildScript: () =>
        buildRemoteModelInspectScript({
          preset: this.config.videoModelPreset,
          driveModelsDir: this.config.driveModelsDir,
          localModelsDir: this.config.localModelsDir,
          comfyDir: this.config.remoteComfyDir,
        }),
    });
  }
  prepareModels(
    requestedSessionName?: string,
    options: {
      readonly downloadMissing?: boolean;
      readonly syncToLocal?: boolean;
    } = {},
  ): Promise<ColabStateView> {
    const downloadMissing = options.downloadMissing ?? this.config.autoDownloadMissingModels;
    const syncToLocal = options.syncToLocal ?? this.config.syncModelsToLocalSsd;
    const stage: ColabConnectionStage = downloadMissing ? 'DOWNLOADING_MODELS' : 'PREPARING_MODELS';
    return this.runRemoteModelOperation({
      requestedSessionName,
      stage,
      mountDriveFirst: true,
      restartComfyIfChanged: true,
      timeoutMs: MODEL_SYNC_TIMEOUT_MS,
      startLog: '正在检查、下载（如缺失）并拉取视频生成模型到 Colab 本地高速盘…',
      buildScript: () =>
        buildRemoteModelSyncScript({
          preset: this.config.videoModelPreset,
          driveModelsDir: this.config.driveModelsDir,
          localModelsDir: this.config.localModelsDir,
          comfyDir: this.config.remoteComfyDir,
          downloadMissing,
          syncToLocal,
        }),
    });
  }
  downloadCustomModel(request: {
    readonly sessionName?: string;
    readonly repoId: string;
    readonly remoteFile: string;
    readonly category: ColabModelCategory;
    readonly syncToLocal?: boolean;
  }): Promise<ColabStateView> {
    return this.runRemoteModelOperation({
      requestedSessionName: request.sessionName,
      stage: 'DOWNLOADING_MODELS',
      mountDriveFirst: true,
      restartComfyIfChanged: true,
      timeoutMs: MODEL_SYNC_TIMEOUT_MS,
      startLog: `正在从 Hugging Face 下载模型 ${request.repoId}/${request.remoteFile} 到 Google Drive…`,
      buildScript: () =>
        buildRemoteCustomModelDownloadScript({
          repoId: request.repoId,
          remoteFile: request.remoteFile,
          category: request.category,
          driveModelsDir: this.config.driveModelsDir,
          localModelsDir: this.config.localModelsDir,
          comfyDir: this.config.remoteComfyDir,
          syncToLocal: request.syncToLocal ?? this.config.syncModelsToLocalSsd,
          preset: this.config.videoModelPreset,
        }),
    });
  }
  private async runExecWithWsRetry(
    sessionName: string,
    script: string,
    options: {
      readonly timeoutMs: number;
      readonly timeoutSec: number;
      readonly opState: ActiveOperation;
      readonly forceExec?: boolean;
      readonly onChunk?: ((text: string) => void) | undefined;
    },
  ): Promise<CommandResult> {
    const direct = !options.forceExec && !this.config.mountDrive && !this.tunnel.active;
    const args = direct
      ? [
          'ssh',
          '-s',
          sessionName,
          '--identity',
          await this.ensureSshKey(),
          '--',
          'python',
          '-u',
          '-',
        ]
      : ['exec', '--timeout', String(options.timeoutSec), '-s', sessionName];
    const runOnce = async (): Promise<CommandResult> => {
      if (options.opState.aborted || this.disposed) throw colabError('用户已取消本次 Colab 操作。');
      const res = await this.runColabCli(args, {
        stdinText: script,
        timeoutMs: options.timeoutMs,
        onStdoutChunk: (chunk) => {
          this.appendCliOutputLogs(chunk, 'info');
          options.onChunk?.(chunk);
          this.emit();
        },
        onStderrChunk: (chunk) => {
          this.appendCliOutputLogs(chunk, 'warn');
          this.emit();
        },
        onSpawn: (child) => {
          options.opState.child = child;
        },
      });
      options.opState.child = null;
      return res;
    };
    const isCanceled = (): boolean => options.opState.aborted || this.disposed;
    const first = await runOnce();
    if (
      first.code !== 0 &&
      !first.timedOut &&
      !isCanceled() &&
      /Connection was lost/iu.test(first.combined)
    ) {
      this.appendLog('warn', 'Colab 控制通道短暂波动，2 秒后自动重试一次…');
      this.emit();
      await new Promise((resolve) => setTimeout(resolve, Math.min(2000, this.pollMs * 5)));
      if (!isCanceled()) {
        return runOnce();
      }
    }
    return first;
  }
  private cancelOperation(): ColabStateView {
    if (this.pendingLogin) return this.cancelLogin();
    if (!this.activeOperation) return this.view();
    this.activeOperation.aborted = true;
    if (this.activeOperation.child) {
      this.killProcessTree(this.activeOperation.child);
      this.activeOperation.child = null;
    }
    this.activeOperation.continueDriveAuth = null;
    this.driveAuthUrl = null;
    this.appendLog('warn', '正在取消当前 Colab 操作…');
    return this.emit();
  }
}
