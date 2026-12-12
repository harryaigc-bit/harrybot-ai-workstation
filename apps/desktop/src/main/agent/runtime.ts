import { app, BrowserWindow, ipcMain, safeStorage, shell } from 'electron';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { AppSettingRepository, SETTING_KEYS } from '@hairuibo/database';
import { getRegistryDatabase, getActiveProjectRef } from '../ipc/project-session-access';
import { registerProjectCloseHook } from '../ipc/project-close-hooks';
import { createCredentialVault } from '../settings/credential-vault';
import type { VoiceEngineCredentials } from '../voice-engine/types';
import { AgentSettings, type GeminiMcpSettings } from './settings';
import { AgentError, commandSchema, safeAgentError } from './contracts';
import { agentProject, createDesktopAgentServices } from './desktop-services';
import { agentHosts, startAgentHttp, type AgentInvoke } from './server';
import { createGeminiOAuth, geminiHttpsOrigin } from './gemini-oauth';
import { GeminiMcpActivityLog } from './gemini-mcp-activity';
import { probeGeminiMcp } from './gemini-mcp-connectivity';
import { detectTailscale, enableTailscaleFunnel, installTailscale, loginTailscale } from './tailscale-funnel';
import { controlCreativeRun, invokeCreativeRun, listCreativeRuns } from './gemini-creative-run';
import { CreativeAutoRunner } from './creative-auto-runner';
import { createCreativeAutoInference } from './creative-auto-drivers';
import { getReferenceLibraryHost } from '../ipc/reference-library-handlers';
export { agentHosts } from './server';
import { startLocalAgent } from './local-pipe';
import { clearDoubao, currentDoubao, prepareDoubao } from './doubao-plugin';
import {
  AGENT_CHANNEL,
  AGENT_SETTINGS_CHANGED,
  GEMINI_CREATIVE_TOOLS,
  GEMINI_MCP_LOCAL_PORT,
  GEMINI_PRODUCTION_TOOLS,
  type AgentSettingsChange,
  type AgentCliEntry,
  type AgentCliStatus,
  type AgentStatus,
  type AssistantApiTestResult,
  type CliProviderId,
  type InstallCliResult,
  type TailscaleEnvStatus,
} from '../../shared/agent';
import { isNanoCliAvailable } from './antigravity-image-refiner';
import { findCodexCommand } from './codex-rpc';
import { findGeminiCommand } from './gemini-rpc';
import { registerCodexAssistant } from './codex-runtime';
import { registerGeminiAssistant } from './gemini-runtime';
import { registerOllamaAssistant } from './ollama-runtime';
import {
  getVoiceprintEngineStatus,
  installVoiceprintEngine,
  resolveVoiceprintTtsRoot,
} from './voiceprint-tts-manager';
import { testVolcengineConnection } from '../voice-engine/volcengine-voice-provider';
import { testOpenSourceVoiceConnection } from '../voice-engine/opensource-zeroshot-provider';
import { testCloudVoiceDesignConnection } from './voice-design-provider';
import { configureImageTaskHistory, listImageTaskFeed, onImageTasksChanged } from './workflow-image-tasks';
import { IMAGE_TASKS_CHANGED } from '../../shared/workflow-image-task';
import { GEMINI_ACTIVITY_CHANGED, type GeminiMcpActivity } from '../../shared/gemini-mcp-activity';
function hasBinary(names: readonly string[], extraDirs: readonly string[] = []): boolean {
  const dirs = [
    ...(process.env['PATH'] ?? process.env['Path'] ?? '').split(delimiter).filter(Boolean),
    ...extraDirs.filter(Boolean),
  ];
  for (const dir of dirs) {
    for (const name of names) {
      if (existsSync(join(dir, name))) return true;
    }
  }
  return false;
}
export function detectCliStatus(): AgentCliStatus {
  let codex: AgentCliStatus['codex'];
  try {
    const found = findCodexCommand(process.execPath);
    const cmdLower = found.command.toLowerCase();
    const usesNpm =
      found.args.some((arg) => arg.toLowerCase().includes('codex.js')) ||
      cmdLower.includes('\\npm\\') ||
      cmdLower.includes('/npm/');
    const source: 'path' | 'desktop' | 'npm' = usesNpm
      ? 'npm'
      : cmdLower.includes('openai\\codex\\bin')
        ? 'desktop'
        : 'path';
    codex = {
      installed: true,
      source,
      label:
        source === 'desktop'
          ? '已检测到桌面版 Codex CLI'
          : source === 'npm'
            ? '已检测到本机 Codex CLI（npm）'
            : '已检测到本机 Codex CLI',
    };
  } catch {
    codex = { installed: false, source: null, label: '未检测到本机 Codex CLI' };
  }
  let antigravity: AgentCliStatus['antigravity'];
  try {
    findGeminiCommand();
    antigravity = { installed: true, label: '已检测到本机反重力 Antigravity CLI（agy）' };
  } catch {
    antigravity = { installed: false, label: '未检测到本机反重力 Antigravity CLI（agy）' };
  }
  const programFiles = process.env['ProgramFiles'] ?? '';
  const localAppData = process.env['LOCALAPPDATA'] ?? '';
  const appData = process.env['APPDATA'] ?? '';
  const userHome = process.env['USERPROFILE'] || process.env['HOME'] || homedir();
  const npmDir = appData ? join(appData, 'npm') : '';
  const localBin = join(userHome, '.local', 'bin');
  const detectGenericCli = (bin: string, displayName: string, extraDirs: string[] = []): AgentCliEntry => {
    const names = process.platform === 'win32' ? [`${bin}.exe`, `${bin}.cmd`, bin] : [bin];
    const installed = hasBinary(names, [npmDir, localBin, ...extraDirs]);
    return {
      installed,
      label: installed ? `已检测到本机 ${displayName}` : `未检测到本机 ${displayName}`,
    };
  };
  const claude = detectGenericCli(
    'claude',
    'Claude Code CLI',
    localAppData ? [join(localAppData, 'AnthropicClaude')] : [],
  );
  const qwen = detectGenericCli('qwen', 'Qwen Code CLI');
  const opencode = detectGenericCli('opencode', 'OpenCode CLI');
  const cursor = detectGenericCli(
    'cursor-agent',
    'Cursor CLI',
    localAppData
      ? [
          join(localAppData, 'Programs', 'cursor', 'resources', 'app', 'bin'),
          join(localAppData, 'cursor-agent'),
        ]
      : [],
  );
  const kimi = detectGenericCli('kimi', 'Kimi CLI');
  const npmAvailable = hasBinary(
    process.platform === 'win32' ? ['npm.cmd', 'npm'] : ['npm'],
    programFiles ? [join(programFiles, 'nodejs')] : [],
  );
  const wingetAvailable =
    process.platform === 'win32' &&
    hasBinary(['winget.exe'], localAppData ? [join(localAppData, 'Microsoft', 'WindowsApps')] : []);
  return { codex, antigravity, claude, qwen, opencode, cursor, kimi, npmAvailable, wingetAvailable };
}
async function launchTerminalCommand(script: string): Promise<void> {
  const child = spawn('powershell.exe', ['-NoProfile', '-NoExit', '-Command', script], {
    cwd: app.getPath('home'),
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    env: {
      ...process.env,
      NODE_OPTIONS: undefined,
      ELECTRON_RUN_AS_NODE: undefined,
    },
  });
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.unref();
}
const NPM_CLI_META: Readonly<
  Record<
    Extract<CliProviderId, 'codex' | 'claude' | 'qwen' | 'opencode'>,
    {
      readonly title: string;
      readonly pkg: string;
      readonly loginCmd: string;
      readonly docsUrl: string;
    }
  >
> = {
  codex: {
    title: 'OpenAI Codex CLI',
    pkg: '@openai/codex',
    loginCmd: 'codex login',
    docsUrl: 'https://developers.openai.com/codex/cli/',
  },
  claude: {
    title: 'Anthropic Claude Code CLI',
    pkg: '@anthropic-ai/claude-code',
    loginCmd: 'claude',
    docsUrl: 'https://docs.anthropic.com/en/docs/claude-code/overview',
  },
  qwen: {
    title: 'Qwen Code（通义千问 CLI）',
    pkg: '@qwen-code/qwen-code',
    loginCmd: 'qwen',
    docsUrl: 'https://github.com/QwenLM/qwen-code',
  },
  opencode: {
    title: 'OpenCode CLI',
    pkg: 'opencode-ai',
    loginCmd: 'opencode',
    docsUrl: 'https://opencode.ai/docs',
  },
};
const DOCS_ONLY_CLI_META: Readonly<
  Record<
    Extract<CliProviderId, 'antigravity' | 'cursor' | 'kimi'>,
    { readonly title: string; readonly docsUrl: string }
  >
> = {
  antigravity: {
    title: 'Antigravity CLI',
    docsUrl: 'https://antigravity.google/docs/getting-started/',
  },
  cursor: {
    title: 'Cursor CLI',
    docsUrl: 'https://cursor.com/cli',
  },
  kimi: {
    title: 'Kimi CLI',
    docsUrl: 'https://github.com/MoonshotAI/kimi-cli',
  },
};
async function runInstallCli(provider: CliProviderId): Promise<InstallCliResult> {
  if (provider === 'antigravity' || provider === 'cursor' || provider === 'kimi') {
    const docs = DOCS_ONLY_CLI_META[provider];
    await shell.openExternal(docs.docsUrl);
    return {
      launched: true,
      method: 'browser',
      message: `已打开 ${docs.title} 官方安装页面。`,
    };
  }
  if (process.platform !== 'win32') {
    const url = NPM_CLI_META[provider].docsUrl;
    await shell.openExternal(url);
    return {
      launched: true,
      method: 'browser',
      message: `已打开 ${NPM_CLI_META[provider].title} 官方安装页面。`,
    };
  }
  const meta = NPM_CLI_META[provider];
  const cli = detectCliStatus();
  if (cli.npmAvailable) {
    await launchTerminalCommand(
      `Write-Host '正在通过 npm 安装 ${meta.title} (${meta.pkg})...'; npm install -g ${meta.pkg}; if ($LASTEXITCODE -eq 0) { Write-Host '${meta.title} 安装完成，正在启动登录引导...'; ${meta.loginCmd} } else { Write-Host '安装未完成，请查看上方日志。' }`,
    );
    return {
      launched: true,
      method: 'npm',
      message: `已打开安装终端，正在通过 npm 安装 ${meta.title}；完成后将引导登录，安装结束后请点击「重新检测环境」。`,
    };
  }
  if (cli.wingetAvailable) {
    await launchTerminalCommand(
      `Write-Host '未检测到 Node.js / npm，正在通过 winget 安装 Node.js LTS...'; winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements; Write-Host 'Node.js LTS 安装流程已执行。完成后请回到工作站点击「重新检测环境」并再次点击一键安装 ${meta.title}。'`,
    );
    return {
      launched: true,
      method: 'winget',
      message: `未检测到 Node.js / npm，已打开终端引导安装 Node.js LTS；装完后可再次一键安装 ${meta.title}。`,
    };
  }
  await shell.openExternal(meta.docsUrl);
  return {
    launched: true,
    method: 'browser',
    message: `未检测到 npm 或 winget，已打开 ${meta.title} 官方安装指南。`,
  };
}
async function runAssistantApiTest(settings: AgentSettings): Promise<AssistantApiTestResult> {
  const conn = settings.assistantApiConnection();
  const headers: Record<string, string> = {};
  if (conn.provider === 'anthropic') {
    if (conn.secret) headers['x-api-key'] = conn.secret;
    headers['anthropic-version'] = '2023-06-01';
  } else if (conn.secret) {
    headers['Authorization'] = `Bearer ${conn.secret}`;
  }
  try {
    const response = await fetch(`${conn.baseUrl}/models`, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.ok) {
      return { ok: true, status: response.status, message: '连接成功，接口鉴权与网络正常。' };
    }
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: response.status,
        message: `鉴权失败（HTTP ${response.status}），请检查 API Key 是否正确或已过期。`,
      };
    }
    return {
      ok: false,
      status: response.status,
      message: `接口返回 HTTP ${response.status}，请确认 API 地址是否为兼容路径。`,
    };
  } catch {
    return {
      ok: false,
      status: null,
      message: '无法连接到 AI 助手接口，请检查网络、代理或地址是否正确。',
    };
  }
}
let activeAgentSettings: AgentSettings | null = null;
export function getActiveVoiceEngineCredentials(): VoiceEngineCredentials | undefined {
  return activeAgentSettings?.voiceEngineCredentials();
}
export async function registerAgentEntry(): Promise<() => Promise<void>> {
  configureImageTaskHistory(join(app.getPath('userData'), 'workflow-image-tasks'));
  const repository = new AppSettingRepository(await getRegistryDatabase());
  const settings = new AgentSettings(
    {
      read: () => repository.get(SETTING_KEYS.AGENT_ENTRY),
      write: (v) => repository.set(SETTING_KEYS.AGENT_ENTRY, v),
    },
    createCredentialVault({ safeStorage, userDataPath: () => app.getPath('userData') }),
  );
  activeAgentSettings = settings;
  const voiceprintTtsRoot = (): string => resolveVoiceprintTtsRoot(app.getPath('userData'))!;
  const services = createDesktopAgentServices(settings, {
    nanoWorkRoot: () => join(app.getPath('userData'), 'gemini-assistant', 'refine-jobs'),
    voiceprintTtsRoot,
    userDataPath: () => app.getPath('userData'),
  });
  const active = new Map<AbortController, { owner: string; projectId?: string }>();
  const invoke: AgentInvoke = async (principal, tool, input, signal) => {
    const controller = new AbortController();
    active.set(controller, { owner: principal.id, projectId: principal.projectId });
    try {
      return await services.invoke(
        principal,
        tool,
        input,
        AbortSignal.any([signal, controller.signal]),
      );
    } finally {
      active.delete(controller);
    }
  };
  let http: Awaited<ReturnType<typeof startAgentHttp>> | null = null;
  let gemini: Awaited<ReturnType<typeof launchGeminiMcp>> | null = null;
  let geminiStartupError: string | undefined;
  let tailscale: TailscaleEnvStatus | undefined;
  let changingFunnel = false;
  let announceGemini = (): void => {};
  let changing = false;
  function notifyGeminiActivity(projectId: string): void {
    if (getActiveProjectRef()?.projectId !== projectId) return;
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed()) continue;
      try { window.webContents.send(GEMINI_ACTIVITY_CHANGED, projectId); } catch {
        // A closing renderer must not interrupt a Gemini request.
      }
    }
  }
  function notifyCreativeRun(projectId: string, storyId?: string): void {
    notifyGeminiActivity(projectId);
    if (!storyId || getActiveProjectRef()?.projectId !== projectId) return;
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed()) continue;
      try {
        window.webContents.send('hairuibo:agent:writing-changed', { projectId, storyId });
        window.webContents.send('hairuibo:agent:creative-changed', {
          projectId, storyId, module: 'writing', action: 'saveCreativeWork',
        });
      } catch { /* A closing renderer does not affect the committed draft. */ }
    }
  }
  const creativeAuto = new CreativeAutoRunner({
    infer: createCreativeAutoInference(settings, app.getPath('userData')),
    library: () => getReferenceLibraryHost().library(),
    changed: notifyCreativeRun,
  });
  const creativeRunViews = (db: ReturnType<typeof agentProject>['db'], projectId: string) =>
    listCreativeRuns(db, projectId, true).map((job) => {
      if (!job.driver || job.driver === 'gemini_mcp') return job;
      const autoRunning = creativeAuto.isRunning(projectId, job.id);
      return { ...job, autoRunning, status: job.status === 'active' && !autoRunning ? 'paused' as const : job.status };
    });
  const geminiAuditDirectory = join(app.getPath('userData'), 'gemini-assistant', 'activity');
  const offlineActivity = new GeminiMcpActivityLog(() => {}, geminiAuditDirectory);
  async function launchGeminiMcp(config: GeminiMcpSettings) {
    const activity = new GeminiMcpActivityLog(() => notifyGeminiActivity(config.projectId), geminiAuditDirectory);
    const oauth = createGeminiOAuth(geminiHttpsOrigin(config.origin), {
      id: config.id, projectId: config.projectId, creativeScope: 'gemini',
      tools: [...GEMINI_CREATIVE_TOOLS, ...(config.production ? GEMINI_PRODUCTION_TOOLS : [])],
    }, {
      previous: config.grants ?? (config.grant ? [config.grant] : []),
      onChanged: () => announceGemini(),
      onApprovalRequested: () => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed() && (!window.isFocused() || window.isMinimized())) {
            try { window.flashFrame(true); } catch { /* Window may be closing. */ }
          }
        }
      },
      save: (grants) => {
        const current = settings.geminiMcp();
        if (!current || current.id !== config.id) throw new Error('Gemini configuration changed');
        settings.setGeminiMcp({ ...current, grant: undefined, grants });
      },
    });
    const invokeWithActivity = activity.track(invoke);
    const listener = await startAgentHttp({
      host: '127.0.0.1', port: GEMINI_MCP_LOCAL_PORT, gemini: oauth, authenticate: oauth.authenticate,
      onToolValidationError: (principal, tool, error) =>
        activity.reportToolFailure(tool, error, principal.projectId, principal.id),
      invoke: async (principal, tool, input, signal) => {
        let project: ReturnType<typeof agentProject>;
        try {
          project = agentProject(principal.projectId);
          project.check();
        } catch (error) {
          activity.reportToolFailure(tool, error, principal.projectId, principal.id);
          throw error;
        }
        if (tool === 'gemini_creative_run') {
          signal.throwIfAborted();
          let result: Awaited<ReturnType<typeof invokeCreativeRun>>;
          try {
            result = await invokeCreativeRun(project.db, principal.projectId, principal.id, project.readOnly,
              input, getReferenceLibraryHost().library());
          } catch (error) {
            activity.reportRunFailure(error, principal.projectId, principal.id);
            throw error;
          }
          notifyCreativeRun(principal.projectId, input['action'] === 'submit' && !result.reused ? result.job?.storyId ?? undefined : undefined);
          return result;
        }
        return invokeWithActivity(principal, tool, input, signal);
      },
    });
    return { ...oauth, activity, close: listener.close };
  }
  const stopGemini = async () => {
    const old = gemini;
    gemini = null;
    old?.dispose?.();
    await old?.close();
  };
  const stdioArgs = [
    join(app.getAppPath(), 'dist/main/agent-stdio.cjs'),
    app.isPackaged ? process.execPath : app.getAppPath(),
  ];
  const status = (): AgentStatus => ({
    ...settings.view(),
    doubaoClientId: currentDoubao(app.getPath('userData'))?.id,
    nanoRefine: { available: isNanoCliAvailable(), ...settings.nanoRefine() },
    voiceprintEngine: getVoiceprintEngineStatus(voiceprintTtsRoot()),
    voiceEngine: settings.voiceEngineView(),
    cli: detectCliStatus(),
    hosts: agentHosts(),
    address: http?.address ?? null,
    ...(tailscale ? { tailscale, geminiSuggestedAddress: tailscale.funnelUrl } : {}),
    geminiMcp: (() => {
      const config = settings.geminiMcp();
      return config ? { address: config.origin + '/mcp', projectId: config.projectId,
        production: config.production, running: gemini !== null,
        ...(gemini?.authorizationStatus()),
        ...(geminiStartupError ? { startupError: geminiStartupError } : {}),
      } : undefined;
    })(),
    projectId: getActiveProjectRef()?.projectId ?? null,
    codexStdioConfig: [
      '[mcp_servers.hairuibo]',
      `command = ${JSON.stringify(process.execPath)}`,
      `args = ${JSON.stringify(stdioArgs)}`,
      'env_vars = ["HAIRUIBO_AGENT_TOKEN"]',
      'startup_timeout_sec = 45',
      'tool_timeout_sec = 900',
      '[mcp_servers.hairuibo.env]',
      'ELECTRON_RUN_AS_NODE = "1"',
      `HAIRUIBO_AGENT_USER_DATA = ${JSON.stringify(app.getPath('userData'))}`,
    ].join('\n'),
    antigravityMcpConfig: JSON.stringify(
      {
        mcpServers: {
          hairuibo: {
            command: process.execPath,
            args: stdioArgs,
            env: {
              ELECTRON_RUN_AS_NODE: '1',
              HAIRUIBO_AGENT_USER_DATA: app.getPath('userData'),
              HAIRUIBO_AGENT_TOKEN: '<在此填入创建的客户端令牌>',
            },
          },
        },
      },
      null,
      2,
    ),
    genericMcpConfig: JSON.stringify(
      {
        mcpServers: {
          hairuibo: {
            command: process.execPath,
            args: stdioArgs,
            env: {
              ELECTRON_RUN_AS_NODE: '1',
              HAIRUIBO_AGENT_USER_DATA: app.getPath('userData'),
              HAIRUIBO_AGENT_TOKEN: '<在此填入第1步生成的项目钥匙>',
            },
          },
        },
      },
      null,
      2,
    ),
  });
  const publishSettings = (section: keyof AgentSettingsChange): AgentStatus => {
    const next = status();
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(AGENT_SETTINGS_CHANGED, { [section]: next[section] });
    }
    return next;
  };
  announceGemini = () => { publishSettings('geminiMcp'); };
  const stop = async (): Promise<void> => {
    const old = http;
    http = null;
    await old?.close();
  };
  const closeLocal = await startLocalAgent(
    app.getPath('userData'),
    (matches) => settings.matchLocalCredential(matches),
    invoke,
  );
  const closeCodex = registerCodexAssistant(invoke, services);
  const closeGemini = registerGeminiAssistant(invoke);
  const closeOllama = registerOllamaAssistant(invoke, services);
  const unsubscribeImages = onImageTasksChanged((projectId) => {
    if (getActiveProjectRef()?.projectId !== projectId) return;
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(IMAGE_TASKS_CHANGED, projectId);
    }
  });
  const unhookClose = registerProjectCloseHook(() => {
    creativeAuto.stopAll();
    for (const [controller, meta] of active) {
      if (meta.projectId) controller.abort();
    }
  });
  const startupReady = (async () => {
    const funnel = detectTailscale();
    const savedGemini = settings.geminiMcp();
    if (savedGemini) {
      for (const wait of [0, 250, 750, 1_500]) {
        if (wait) await delay(wait);
        try {
          gemini = await launchGeminiMcp(savedGemini);
          geminiStartupError = undefined;
          break;
        } catch (error) {
          const occupied = (error as NodeJS.ErrnoException)?.code === 'EADDRINUSE';
          geminiStartupError = occupied
            ? `本机端口 ${GEMINI_MCP_LOCAL_PORT} 被占用。释放端口后可重新启用 Gemini MCP。`
            : '未能恢复 Gemini MCP，请在此重新启用。';
          if (!occupied) break;
        }
      }
      publishSettings('geminiMcp');
    }
    tailscale = await funnel;
    publishSettings('tailscale');
  })();
  ipcMain.handle(AGENT_CHANNEL, async (event, raw: unknown) => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (
        !window ||
        window.isDestroyed() ||
        window.webContents !== event.sender ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new AgentError('INVALID_SENDER', '请求来源无效。');
      const command = commandSchema.parse(raw);
      switch (command.action) {
        case 'geminiActivity': {
          await startupReady;
          const config = settings.geminiMcp();
          if (getActiveProjectRef()?.projectId !== command.projectId) return null;
          const { db } = agentProject(command.projectId);
          if (!config || config.projectId !== command.projectId) {
            const entries = offlineActivity.entriesForProject(db, command.projectId);
            return {
              state: 'offline',
              entries,
              totalEntries: entries.length,
              runs: creativeRunViews(db, command.projectId),
            } satisfies GeminiMcpActivity;
          }
          const state: GeminiMcpActivity['state'] = !gemini ? 'offline' :
            gemini.authorizationStatus().linked ? 'linked' : 'waiting-for-link';
          const entries = (gemini?.activity ?? offlineActivity).entries(db, config.projectId, config.id);
          return {
            state,
            entries,
            totalEntries: entries.length,
            runs: creativeRunViews(db, config.projectId),
          } satisfies GeminiMcpActivity;
        }
        case 'startAutoCreativeRun': {
          const { action: _action, projectId, driver, ...brief } = command;
          return creativeAuto.start(agentProject(projectId), driver, brief);
        }
        case 'resumeAutoCreativeRun':
          return creativeAuto.resume(agentProject(command.projectId), command.jobId, command.driver);
        case 'controlGeminiRun': {
          const project = agentProject(command.projectId);
          project.check();
          if (project.readOnly) throw new AgentError('PROJECT_READ_ONLY', '当前项目只读。');
          const result = controlCreativeRun(project.db, command.projectId, command.command);
          if (command.command.action === 'pause' || command.command.action === 'dismiss' || command.command.action === 'discard')
            creativeAuto.abort(command.projectId, command.command.jobId);
          notifyGeminiActivity(command.projectId);
          if (command.command.action === 'discard') {
            for (const window of BrowserWindow.getAllWindows()) {
              if (window.isDestroyed()) continue;
              window.webContents.send('hairuibo:agent:creative-changed', {
                projectId: command.projectId, storyId: result.storyId ?? undefined, module: 'writing', action: 'deleteWork',
              });
            }
          }
          return result;
        }
        case 'status': {
          await startupReady;
          return status();
        }
        case 'start': {
          if (changing) throw new AgentError('AGENT_BUSY', '服务状态正在切换。');
          if (!agentHosts().includes(command.host))
            throw new AgentError('HOST_NOT_ALLOWED', '只能选择本机或本机 Tailscale 地址。');
          changing = true;
          try {
            await stop();
            http = await startAgentHttp({
              host: command.host,
              port: command.port,
              authenticate: (t) => settings.authenticate(t),
              invoke,
            });
            settings.setPort(command.port);
          } finally {
            changing = false;
          }
          return status();
        }
        case 'stop':
          if (changing) throw new AgentError('AGENT_BUSY', '服务状态正在切换。');
          changing = true;
          try {
            await stop();
            return status();
          } finally {
            changing = false;
          }
        case 'refreshTailscale': {
          await startupReady;
          const next = await detectTailscale();
          tailscale = { ...next, ...(!next.funnelReady && tailscale?.funnelEnableUrl
            ? { funnelEnableUrl: tailscale.funnelEnableUrl } : {}) };
          return publishSettings('tailscale');
        }
        case 'installTailscale':
          return installTailscale();
        case 'loginTailscale':
          return loginTailscale();
        case 'enableTailscaleFunnel': {
          await startupReady;
          if (changingFunnel) throw new AgentError('AGENT_BUSY', '正在配置 HTTPS 通道。');
          changingFunnel = true;
          try {
            const { environment, ...result } = await enableTailscaleFunnel();
            tailscale = { ...environment, ...(result.enableUrl ? { funnelEnableUrl: result.enableUrl } : {}) };
            return { ...result, status: publishSettings('tailscale') };
          } finally { changingFunnel = false; }
        }
        case 'openTailscaleFunnelConsent':
          if (tailscale?.funnelEnableUrl) await shell.openExternal(tailscale.funnelEnableUrl);
          return;
        case 'testGeminiMcp': {
          await startupReady;
          const config = settings.geminiMcp();
          if (!config || !gemini || config.projectId !== getActiveProjectRef()?.projectId)
            return { ok: false, message: '请先为当前项目启用 Gemini MCP。' };
          return probeGeminiMcp(config.origin);
        }
        case 'startGeminiMcp': {
          await startupReady;
          if (changing) throw new AgentError('AGENT_BUSY', '服务状态正在切换。');
          agentProject(command.projectId);
          let origin: string;
          try { origin = geminiHttpsOrigin(command.origin); }
          catch { throw new AgentError('INVALID_GEMINI_ADDRESS', '请填写 Gemini 可访问的 HTTPS 地址。'); }
          changing = true;
          try {
            await stopGemini();
            const previous = settings.geminiMcp();
            const config: GeminiMcpSettings = previous?.origin === origin && previous.projectId === command.projectId &&
              previous.production === command.production ? previous : {
                origin, projectId: command.projectId, production: command.production, id: randomUUID(),
              };
            gemini = await launchGeminiMcp(config);
            try { settings.setGeminiMcp(config); }
            catch (error) { await stopGemini(); throw error; }
            geminiStartupError = undefined;
            return publishSettings('geminiMcp');
          } catch (error) {
            geminiStartupError = error instanceof Error ? error.message : '未能启动 Gemini MCP。';
            publishSettings('geminiMcp');
            throw error;
          } finally { changing = false; }
        }
        case 'approveGeminiMcp':
          if (changing) throw new AgentError('AGENT_BUSY', '服务状态正在切换。');
          if (!gemini || status().geminiMcp?.projectId !== getActiveProjectRef()?.projectId)
            throw new AgentError('GEMINI_PROJECT_REQUIRED', '请先打开已授权的项目并启用 Gemini MCP。');
          if (!gemini.approve(command.requestId)) throw new AgentError('GEMINI_APPROVAL_EXPIRED', '请求已失效，请回 Gemini 重新发起连接。');
          return publishSettings('geminiMcp');
        case 'stopGeminiMcp':
          await startupReady;
          if (changing) throw new AgentError('AGENT_BUSY', '服务状态正在切换。');
          changing = true;
          try {
            await stopGemini();
            settings.setGeminiMcp(undefined);
            geminiStartupError = undefined;
            return publishSettings('geminiMcp');
          } finally { changing = false; }
        case 'doubao': {
          agentProject(command.projectId);
          if (changing) throw new AgentError('AGENT_BUSY', '正在切换授权，请稍候。');
          changing = true;
          try {
            const archive = await prepareDoubao(settings, app.getPath('userData'), command.projectId, command.mode);
            shell.showItemInFolder(archive);
            return status();
          } finally {
            changing = false;
          }
        }
        case 'issue':
          agentProject(command.projectId);
          return {
            token: settings.issue(command.name, command.tools, command.projectId),
            status: status(),
          };
        case 'revoke':
          settings.revoke(command.id);
          for (const [controller, meta] of active) if (meta.owner === command.id) controller.abort();
          await clearDoubao(app.getPath('userData'), command.id).catch(() => undefined);
          return status();
        case 'image': {
          settings.saveImage({
            baseUrl: command.baseUrl,
            model: command.model,
            ...(command.apiKey ? { apiKey: command.apiKey } : {}),
          });
          return publishSettings('image');
        }
        case 'saveAssistantApi': {
          settings.saveAssistantApi({
            provider: command.provider,
            baseUrl: command.baseUrl,
            model: command.model,
            ...(command.apiKey ? { apiKey: command.apiKey } : {}),
          });
          return publishSettings('assistantApi');
        }
        case 'testAssistantApi':
          return await runAssistantApiTest(settings);
        case 'imageTasks': {
          const before = getActiveProjectRef();
          if (before?.projectId !== command.projectId)
            throw new AgentError('PROJECT_CHANGED', '当前项目已切换。');
          const tasks = await listImageTaskFeed(command.projectId, app.getPath('userData'));
          if (getActiveProjectRef()?.sessionId !== before.sessionId)
            throw new AgentError('PROJECT_CHANGED', '当前项目已切换。');
          return tasks;
        }
        case 'generate': {
          const controller = new AbortController();
          active.set(controller, { owner: 'ui', projectId: command.input.projectId });
          try {
            return await services.generate(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'nanoRefineSettings': {
          settings.saveNanoRefine({ autoAfterSheet: command.autoAfterSheet, mode: command.mode });
          return publishSettings('nanoRefine');
        }
        case 'refineSheet': {
          const controller = new AbortController();
          active.set(controller, { owner: 'ui-refine', projectId: command.input.projectId });
          try {
            return await services.refineSheet(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'cancelRefineSheet': {
          for (const [controller, meta] of active) {
            if (meta.owner === 'ui-refine') controller.abort();
          }
          return undefined;
        }
        case 'revertRefinedSheet':
          return await services.revertRefinedSheet(command.projectId, command.stateId);
        case 'generateVoiceprint': {
          const controller = new AbortController();
          active.set(controller, { owner: 'ui-voiceprint', projectId: command.input.projectId });
          try {
            return await services.generateVoiceprint(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'voiceDesignPreview': {
          const controller = new AbortController();
          active.set(controller, { owner: 'ui-voice-design', projectId: command.input.projectId });
          try {
            return await services.voiceDesignPreview(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'voiceLockCharacterSeed': {
          const controller = new AbortController();
          active.set(controller, { owner: 'ui-voice-lock', projectId: command.input.projectId });
          try {
            return await services.voiceLockCharacterSeed(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'exportVoiceSample': {
          const controller = new AbortController();
          active.set(controller, { owner: 'ui-voice-export', projectId: command.input.projectId });
          try {
            return await services.exportVoiceSample(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'saveVoiceEngine': {
          const { action: _action, ...payload } = command;
          settings.saveVoiceEngine(payload);
          return publishSettings('voiceEngine');
        }
        case 'testVoiceEngine': {
          const creds = settings.voiceEngineCredentials();
          if (command.target === 'cloud_design') {
            const res = await testCloudVoiceDesignConnection(creds.cloudVoiceDesign);
            return { target: 'cloud_design', ...res };
          }
          if (command.target === 'volcengine') {
            const res = await testVolcengineConnection(creds.volcengine);
            return { target: 'volcengine', ...res };
          }
          const res = await testOpenSourceVoiceConnection(creds.openSource);
          return { target: 'opensource', ...res };
        }
        case 'voiceprintEngineStatus':
          return getVoiceprintEngineStatus(voiceprintTtsRoot());
        case 'installVoiceprintEngine': {
          const controller = new AbortController();
          active.set(controller, { owner: 'ui-voiceprint-engine' });
          try {
            await installVoiceprintEngine(voiceprintTtsRoot(), controller.signal);
            return status();
          } catch (error) {
            if (error instanceof AgentError) throw error;
            throw new AgentError(
              'VOICEPRINT_ENGINE_INSTALL_FAILED',
              error instanceof Error ? error.message : '开源语音包安装失败。',
            );
          } finally {
            active.delete(controller);
          }
        }
        case 'installCli':
          return await runInstallCli(command.provider);
      }
    } catch (error) {
      const safe = safeAgentError(error);
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`${safe.code}：${safe.message}`);
    }
  });
  return async () => {
    activeAgentSettings = null;
    unhookClose();
    creativeAuto.stopAll();
    for (const controller of active.keys()) controller.abort();
    unsubscribeImages();
    closeOllama();
    await closeGemini();
    await closeCodex();
    ipcMain.removeHandler(AGENT_CHANNEL);
    await stop();
    await stopGemini();
    await closeLocal();
  };
}
