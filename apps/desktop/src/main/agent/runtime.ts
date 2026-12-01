import { app, BrowserWindow, ipcMain, safeStorage, shell } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { delimiter, join } from 'node:path';
import { AppSettingRepository, SETTING_KEYS } from '@hairuibo/database';
import { getRegistryDatabase, getActiveProjectRef } from '../ipc/project-session-access';
import { createCredentialVault } from '../settings/credential-vault';
import { AgentSettings } from './settings';
import { AgentError, commandSchema, safeAgentError } from './contracts';
import { agentProject, createDesktopAgentServices } from './desktop-services';
import { startAgentHttp, type AgentInvoke } from './server';
import { startLocalAgent } from './local-pipe';
import {
  AGENT_CHANNEL,
  type AgentCliEntry,
  type AgentCliStatus,
  type AgentStatus,
  type AssistantApiTestResult,
  type CliProviderId,
  type InstallCliResult,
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
import { configureImageTaskHistory, listImageTaskFeed, onImageTasksChanged } from './workflow-image-tasks';
import { IMAGE_TASKS_CHANGED } from '../../shared/workflow-image-task';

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

  const npmAvailable = hasBinary(
    process.platform === 'win32' ? ['npm.cmd', 'npm'] : ['npm'],
    programFiles ? [join(programFiles, 'nodejs')] : [],
  );
  const wingetAvailable =
    process.platform === 'win32' &&
    hasBinary(['winget.exe'], localAppData ? [join(localAppData, 'Microsoft', 'WindowsApps')] : []);

  return { codex, antigravity, claude, qwen, npmAvailable, wingetAvailable };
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
    Exclude<CliProviderId, 'antigravity'>,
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
};

async function runInstallCli(provider: CliProviderId): Promise<InstallCliResult> {
  if (process.platform !== 'win32') {
    const url =
      provider === 'antigravity'
        ? 'https://antigravity.google/docs/getting-started/'
        : NPM_CLI_META[provider].docsUrl;
    await shell.openExternal(url);
    return {
      launched: true,
      method: 'browser',
      message: `已打开 ${provider === 'antigravity' ? 'Antigravity CLI' : NPM_CLI_META[provider].title} 官方安装页面。`,
    };
  }

  if (provider === 'antigravity') {
    await launchTerminalCommand(
      "Write-Host '正在安装 Google Antigravity CLI (agy)...'; irm https://antigravity.google/cli/install.ps1 | iex; $env:Path = \"$env:LOCALAPPDATA\\agy\\bin;$env:Path\"; if (Get-Command agy -ErrorAction SilentlyContinue) { agy --version; Write-Host '反重力 CLI 安装完成，正在引导 Google 账号登录...'; agy acp --login } else { Write-Host '请重新打开终端验证 agy 安装结果，或查看上方日志。' }",
    );
    return {
      launched: true,
      method: 'powershell',
      message:
        '已打开安装终端，正在安装反重力 Antigravity CLI（agy）；完成后将自动引导 Google 账号登录，安装结束后请点击「重新检测环境」。',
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
  if (provider === 'claude') {
    await launchTerminalCommand(
      "Write-Host '正在运行 Claude Code 官方 Windows 安装脚本...'; irm https://claude.ai/install.ps1 | iex; Write-Host '安装完成后请重新检测环境或执行 claude 登录。'",
    );
    return {
      launched: true,
      method: 'powershell',
      message: '已打开安装终端，正在通过 Claude Code 官方脚本安装；完成后请点击「重新检测环境」。',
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

export function agentHosts(): string[] {
  const tailscale = Object.values(networkInterfaces())
    .flat()
    .filter((entry) => {
      if (!entry || entry.family !== 'IPv4') return false;
      const octets = entry.address.split('.').map(Number);
      return octets[0] === 100 && octets[1]! >= 64 && octets[1]! <= 127;
    })
    .map((entry) => entry!.address);
  return ['127.0.0.1', ...new Set(tailscale)];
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
  const voiceprintTtsRoot = (): string => resolveVoiceprintTtsRoot(app.getPath('userData'))!;
  const services = createDesktopAgentServices(settings, {
    nanoWorkRoot: () => join(app.getPath('userData'), 'gemini-assistant', 'refine-jobs'),
    voiceprintTtsRoot,
  });
  const active = new Map<AbortController, string>();
  const invoke: AgentInvoke = async (principal, tool, input, signal) => {
    const controller = new AbortController();
    active.set(controller, principal.id);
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
  let changing = false;
  const stdioArgs = [
    join(app.getAppPath(), 'dist/main/agent-stdio.cjs'),
    app.isPackaged ? process.execPath : app.getAppPath(),
  ];
  const status = (): AgentStatus => ({
    ...settings.view(),
    nanoRefine: { available: isNanoCliAvailable(), ...settings.nanoRefine() },
    voiceprintEngine: getVoiceprintEngineStatus(voiceprintTtsRoot()),
    cli: detectCliStatus(),
    hosts: agentHosts(),
    address: http?.address ?? null,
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
  const stop = async (): Promise<void> => {
    for (const controller of active.keys()) controller.abort();
    const old = http;
    http = null;
    await old?.close();
  };
  const closeLocal = await startLocalAgent(
    app.getPath('userData'),
    (t) => settings.authenticate(t),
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
        case 'status':
          return status();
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
          await stop();
          return status();
        case 'issue':
          agentProject(command.projectId);
          return {
            token: settings.issue(command.name, command.tools, command.projectId),
            status: status(),
          };
        case 'revoke':
          settings.revoke(command.id);
          for (const [controller, owner] of active) if (owner === command.id) controller.abort();
          return status();
        case 'image': {
          settings.saveImage({
            baseUrl: command.baseUrl,
            model: command.model,
            ...(command.apiKey ? { apiKey: command.apiKey } : {}),
          });
          return status();
        }
        case 'saveAssistantApi': {
          settings.saveAssistantApi({
            provider: command.provider,
            baseUrl: command.baseUrl,
            model: command.model,
            ...(command.apiKey ? { apiKey: command.apiKey } : {}),
          });
          return status();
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
          active.set(controller, 'ui');
          try {
            return await services.generate(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'nanoRefineSettings': {
          settings.saveNanoRefine({ autoAfterSheet: command.autoAfterSheet, mode: command.mode });
          return status();
        }
        case 'refineSheet': {
          const controller = new AbortController();
          active.set(controller, 'ui-refine');
          try {
            return await services.refineSheet(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'cancelRefineSheet': {
          for (const [controller, owner] of active) {
            if (owner === 'ui-refine') controller.abort();
          }
          return undefined;
        }
        case 'revertRefinedSheet':
          return await services.revertRefinedSheet(command.projectId, command.stateId);
        case 'generateVoiceprint': {
          const controller = new AbortController();
          active.set(controller, 'ui-voiceprint');
          try {
            return await services.generateVoiceprint(command.input, controller.signal);
          } finally {
            active.delete(controller);
          }
        }
        case 'voiceprintEngineStatus':
          return getVoiceprintEngineStatus(voiceprintTtsRoot());
        case 'installVoiceprintEngine': {
          const controller = new AbortController();
          active.set(controller, 'ui-voiceprint-engine');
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
      // Never attach raw provider/credential errors to an Electron IPC exception.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`${safe.code}：${safe.message}`);
    }
  });
  return async () => {
    unsubscribeImages();
    closeOllama();
    await closeGemini();
    await closeCodex();
    ipcMain.removeHandler(AGENT_CHANNEL);
    await stop();
    await closeLocal();
  };
}
