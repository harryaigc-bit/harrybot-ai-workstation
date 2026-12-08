import type {
  ColabStateView,
  PromptModelOptions,
  SettingsProviderView,
} from '@hairuibo/ipc-contracts';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import type { AgentStatus } from '../../shared/agent';
import {
  ANTIGRAVITY_PLANNING_MODEL_ID,
  CODEX_PLANNING_MODEL_ID,
  isCliPlanning,
} from '../../shared/prompt-planning';
import { defaultModelOf, hostOf } from '../api-settings/api-status';
import { readDefaultAssistantProvider } from '../shell/shell-preferences';
export type CapabilityDomainId = 'assistant' | 'portfolio' | 'prompt' | 'video' | 'image';
export const CAPABILITY_DOMAIN_IDS: readonly CapabilityDomainId[] = [
  'assistant',
  'portfolio',
  'prompt',
  'video',
  'image',
];
export type CapabilityChannelKind = 'cli' | 'api' | 'mcp' | 'follow';
export interface CapabilityRouteSelection {
  readonly channel: CapabilityChannelKind;
  readonly targetId: string;
}
export type CapabilityRoutingPrefs = Readonly<Record<CapabilityDomainId, CapabilityRouteSelection>>;
export interface CapabilityRouteOption {
  readonly channel: CapabilityChannelKind;
  readonly targetId: string;
  readonly value: string;
  readonly label: string;
  readonly configured: boolean;
}
export interface CapabilityRouteGroup {
  readonly channel: CapabilityChannelKind;
  readonly label: '跟随' | 'CLI' | 'API' | 'MCP';
  readonly options: readonly CapabilityRouteOption[];
}
export interface CapabilityRouteSources {
  readonly agentStatus: AgentStatus | null;
  readonly promptProvider: SettingsProviderView | null;
  readonly videoProviders: readonly SettingsProviderView[];
  readonly colab: ColabStateView | null;
  readonly comfy: ComfyConnectionView | null;
  readonly hasOllama: boolean;
}
export const CAPABILITY_ROUTING_KEY = 'hairuibo.settings.capabilityRouting';
export const CAPABILITY_ROUTING_EVENT = 'hairuibo:capability-routing-changed';
export function encodeCapabilityRouteValue(sel: CapabilityRouteSelection): string {
  return `${sel.channel}:${sel.targetId}`;
}
export function decodeCapabilityRouteValue(raw: string): CapabilityRouteSelection | null {
  const idx = raw.indexOf(':');
  if (idx <= 0) return null;
  const channel = raw.slice(0, idx);
  const targetId = raw.slice(idx + 1).trim();
  if (
    (channel !== 'cli' && channel !== 'api' && channel !== 'mcp' && channel !== 'follow') ||
    !targetId
  ) {
    return null;
  }
  return { channel, targetId };
}
function defaultAssistantSelection(): CapabilityRouteSelection {
  const provider = readDefaultAssistantProvider();
  if (provider === 'gemini') return { channel: 'cli', targetId: 'antigravity' };
  if (provider === 'ollama') return { channel: 'cli', targetId: 'ollama' };
  return { channel: 'cli', targetId: 'codex' };
}
export function defaultCapabilityRouting(): CapabilityRoutingPrefs {
  return {
    assistant: defaultAssistantSelection(),
    portfolio: { channel: 'follow', targetId: 'assistant' },
    prompt: { channel: 'api', targetId: 'prompt' },
    video: { channel: 'api', targetId: 'video-default' },
    image: { channel: 'cli', targetId: 'codex' },
  };
}
function parseSelection(raw: unknown): CapabilityRouteSelection | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const rec = raw as Record<string, unknown>;
  const channel = rec['channel'];
  const targetId = rec['targetId'];
  if (
    (channel !== 'cli' && channel !== 'api' && channel !== 'mcp' && channel !== 'follow') ||
    typeof targetId !== 'string' ||
    !targetId.trim()
  ) {
    return null;
  }
  return { channel, targetId: targetId.trim() };
}
export function readCapabilityRouting(): CapabilityRoutingPrefs {
  const defaults = defaultCapabilityRouting();
  try {
    const raw = window.localStorage.getItem(CAPABILITY_ROUTING_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return defaults;
    const rec = parsed as Record<string, unknown>;
    return {
      assistant: parseSelection(rec['assistant']) ?? defaults.assistant,
      portfolio: parseSelection(rec['portfolio']) ?? defaults.portfolio,
      prompt: parseSelection(rec['prompt']) ?? defaults.prompt,
      video: parseSelection(rec['video']) ?? defaults.video,
      image: parseSelection(rec['image']) ?? defaults.image,
    };
  } catch {
    return defaults;
  }
}
export function readCapabilityRoute(domain: CapabilityDomainId): CapabilityRouteSelection {
  return readCapabilityRouting()[domain];
}
export function writeCapabilityRoute(
  domain: CapabilityDomainId,
  selection: CapabilityRouteSelection,
): boolean {
  const current = readCapabilityRouting();
  const next: CapabilityRoutingPrefs = {
    ...current,
    [domain]: selection,
  };
  let ok = true;
  try {
    window.localStorage.setItem(CAPABILITY_ROUTING_KEY, JSON.stringify(next));
  } catch {
    ok = false;
  }
  try {
    window.dispatchEvent(new Event(CAPABILITY_ROUTING_EVENT));
  } catch {
    // ignore when window event dispatch is unavailable
  }
  return ok;
}
export function subscribeCapabilityRouting(
  listener: (prefs: CapabilityRoutingPrefs) => void,
): () => void {
  const onChange = (): void => {
    listener(readCapabilityRouting());
  };
  window.addEventListener(CAPABILITY_ROUTING_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CAPABILITY_ROUTING_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
function opt(
  channel: CapabilityChannelKind,
  targetId: string,
  label: string,
  configured: boolean,
): CapabilityRouteOption {
  return {
    channel,
    targetId,
    value: encodeCapabilityRouteValue({ channel, targetId }),
    label,
    configured,
  };
}
function buildMcpOptions(agentStatus: AgentStatus | null): readonly CapabilityRouteOption[] {
  const gemini = agentStatus?.geminiMcp;
  const geminiLabel = gemini?.running
    ? 'Gemini 桌面端 MCP（已运行）'
    : gemini?.address
      ? 'Gemini 桌面端 MCP（已配地址）'
      : 'Gemini 桌面端 MCP（未启用）';
  const clientOptions = (agentStatus?.clients ?? []).map((client) =>
    opt('mcp', `client:${client.id}`, `外部 MCP · ${client.name}（已签发）`, true),
  );
  const localLabel = agentStatus?.address
    ? `本机 MCP 服务（已启动 · ${agentStatus.address}）`
    : '本机 MCP 服务（待启动）';
  return [
    opt('mcp', 'gemini', geminiLabel, Boolean(gemini?.running || gemini?.address)),
    ...clientOptions,
    opt('mcp', 'local', localLabel, Boolean(agentStatus?.address)),
  ];
}
export function buildCapabilityRouteGroups(
  domain: CapabilityDomainId,
  sources: CapabilityRouteSources,
): readonly CapabilityRouteGroup[] {
  const { agentStatus, promptProvider, videoProviders, colab, comfy, hasOllama } = sources;
  const cli = agentStatus?.cli;
  const codexInstalled = cli?.codex.installed ?? false;
  const agyInstalled = cli?.antigravity.installed ?? agentStatus?.nanoRefine?.available ?? false;
  const claudeInstalled = cli?.claude.installed ?? false;
  const qwenInstalled = cli?.qwen.installed ?? false;
  const opencodeInstalled = cli?.opencode?.installed ?? false;
  const cursorInstalled = cli?.cursor?.installed ?? false;
  const kimiInstalled = cli?.kimi?.installed ?? false;
  const assistantApi = agentStatus?.assistantApi;
  const assistantApiModel = assistantApi?.model.trim() ?? '';
  const assistantApiConfigured = Boolean(assistantApi?.configured && assistantApiModel);
  const assistantApiLabel = assistantApiConfigured
    ? `助手直连 API · ${assistantApi?.provider ?? 'api'} / ${assistantApiModel}`
    : assistantApiModel
      ? `助手直连 API · ${assistantApiModel}（待测）`
      : '助手直连 API（未配置）';
  const ollamaActiveModel =
    assistantApi?.baseUrl.includes('11434') && assistantApiModel
      ? assistantApiModel
      : promptProvider?.baseUrl?.includes('11434') && defaultModelOf(promptProvider)?.modelId
        ? (defaultModelOf(promptProvider)?.modelId ?? '')
        : '';
  const ollamaApiConfigured = Boolean(ollamaActiveModel || hasOllama);
  const ollamaApiLabel = ollamaActiveModel
    ? `Ollama 本机 API · ${ollamaActiveModel}`
    : hasOllama
      ? 'Ollama 本机 API · 127.0.0.1:11434（已就绪）'
      : 'Ollama 本机 API（127.0.0.1:11434）';
  const promptDefaultModel = promptProvider ? defaultModelOf(promptProvider) : null;
  const promptApiConfigured = promptProvider !== null && promptDefaultModel !== null;
  const promptApiLabel = promptApiConfigured
    ? `Prompt API · ${hostOf(promptProvider.baseUrl)} / ${promptDefaultModel.modelId}`
    : 'Prompt API（未配置）';
  const mcpOptions = buildMcpOptions(agentStatus);
  if (domain === 'assistant') {
    return [
      {
        channel: 'cli',
        label: 'CLI',
        options: [
          opt('cli', 'codex', `OpenAI Codex CLI（${codexInstalled ? '已安装' : '未安装'}）`, codexInstalled),
          opt(
            'cli',
            'antigravity',
            `反重力 Antigravity CLI（${agyInstalled ? '已安装' : '未安装'}）`,
            agyInstalled,
          ),
          opt('cli', 'ollama', `Ollama 本机模型（${hasOllama ? '可用' : '本地服务'}）`, hasOllama),
          opt('cli', 'claude', `Claude Code CLI（${claudeInstalled ? '已安装' : '未安装'}）`, claudeInstalled),
          opt('cli', 'qwen', `Qwen Code CLI（${qwenInstalled ? '已安装' : '未安装'}）`, qwenInstalled),
          opt('cli', 'opencode', `OpenCode CLI（${opencodeInstalled ? '已安装' : '未安装'}）`, opencodeInstalled),
          opt('cli', 'cursor', `Cursor CLI（${cursorInstalled ? '已安装' : '未安装'}）`, cursorInstalled),
          opt('cli', 'kimi', `Kimi CLI（${kimiInstalled ? '已安装' : '未安装'}）`, kimiInstalled),
        ],
      },
      {
        channel: 'api',
        label: 'API',
        options: [
          opt('api', 'assistant', assistantApiLabel, assistantApiConfigured),
          opt('api', 'ollama', ollamaApiLabel, ollamaApiConfigured),
        ],
      },
      {
        channel: 'mcp',
        label: 'MCP',
        options: mcpOptions,
      },
    ];
  }
  if (domain === 'portfolio') {
    return [
      {
        channel: 'follow',
        label: '跟随',
        options: [opt('follow', 'assistant', '跟随当前 AI 助手（默认推荐）', true)],
      },
      {
        channel: 'cli',
        label: 'CLI',
        options: [
          opt('cli', 'codex', `OpenAI Codex CLI（${codexInstalled ? '已安装' : '未安装'}）`, codexInstalled),
          opt(
            'cli',
            'antigravity',
            `反重力 Antigravity CLI（${agyInstalled ? '已安装' : '未安装'}）`,
            agyInstalled,
          ),
          opt('cli', 'ollama', `Ollama 本机模型（${hasOllama ? '可用' : '本地服务'}）`, hasOllama),
          opt('cli', 'claude', `Claude Code CLI（${claudeInstalled ? '已安装' : '未安装'}）`, claudeInstalled),
          opt('cli', 'qwen', `Qwen Code CLI（${qwenInstalled ? '已安装' : '未安装'}）`, qwenInstalled),
          opt('cli', 'opencode', `OpenCode CLI（${opencodeInstalled ? '已安装' : '未安装'}）`, opencodeInstalled),
          opt('cli', 'cursor', `Cursor CLI（${cursorInstalled ? '已安装' : '未安装'}）`, cursorInstalled),
          opt('cli', 'kimi', `Kimi CLI（${kimiInstalled ? '已安装' : '未安装'}）`, kimiInstalled),
        ],
      },
      {
        channel: 'api',
        label: 'API',
        options: [
          opt('api', 'assistant', assistantApiLabel, assistantApiConfigured),
          opt('api', 'prompt', promptApiLabel, promptApiConfigured),
          opt('api', 'ollama', ollamaApiLabel, ollamaApiConfigured),
        ],
      },
      {
        channel: 'mcp',
        label: 'MCP',
        options: mcpOptions,
      },
    ];
  }
  if (domain === 'prompt') {
    return [
      {
        channel: 'cli',
        label: 'CLI',
        options: [
          opt('cli', 'codex', `OpenAI Codex CLI（${codexInstalled ? '已安装' : '未安装'}）`, codexInstalled),
          opt(
            'cli',
            'antigravity',
            `反重力 Antigravity CLI（${agyInstalled ? '已安装' : '未安装'}）`,
            agyInstalled,
          ),
          opt('cli', 'claude', `Claude Code CLI（${claudeInstalled ? '已安装' : '未安装'}）`, claudeInstalled),
          opt('cli', 'qwen', `Qwen Code CLI（${qwenInstalled ? '已安装' : '未安装'}）`, qwenInstalled),
          opt('cli', 'opencode', `OpenCode CLI（${opencodeInstalled ? '已安装' : '未安装'}）`, opencodeInstalled),
          opt('cli', 'cursor', `Cursor CLI（${cursorInstalled ? '已安装' : '未安装'}）`, cursorInstalled),
          opt('cli', 'kimi', `Kimi CLI（${kimiInstalled ? '已安装' : '未安装'}）`, kimiInstalled),
        ],
      },
      {
        channel: 'api',
        label: 'API',
        options: [
          opt('api', 'prompt', promptApiLabel, promptApiConfigured),
          opt('api', 'assistant', `${assistantApiLabel}（备选）`, assistantApiConfigured),
          opt('api', 'ollama', ollamaApiLabel, ollamaApiConfigured),
        ],
      },
      {
        channel: 'mcp',
        label: 'MCP',
        options: mcpOptions,
      },
    ];
  }
  if (domain === 'video') {
    const colabReady = Boolean(colab?.auth.loggedIn);
    const colabLabel = colab?.environment.checked
      ? `Google Colab 云端 ComfyUI（${colabReady ? colab.config.gpu : '待登录'}）`
      : 'Google Colab 云端 ComfyUI';
    const comfyConnected = comfy?.status === 'CONNECTED';
    const comfyLabel = `本机 ComfyUI 视频工作流（${comfyConnected ? '已连接' : '未连接'}）`;
    const enabledVideo = videoProviders.filter((p) => p.enabled);
    const videoApiOptions =
      enabledVideo.length > 0
        ? enabledVideo.map((p) => {
            const m = defaultModelOf(p);
            const suffix = p.isDefault ? '（默认）' : '';
            return opt(
              'api',
              `video:${p.providerId}`,
              `${p.displayName}${m ? ` · ${m.modelId}` : ''}${suffix}`,
              true,
            );
          })
        : [opt('api', 'video-default', 'Video API（尚未配置）', false)];
    return [
      {
        channel: 'cli',
        label: 'CLI',
        options: [
          opt('cli', 'colab', colabLabel, colabReady),
          opt('cli', 'comfyui', comfyLabel, comfyConnected),
          opt('cli', 'codex', `OpenAI Codex CLI（${codexInstalled ? '已安装' : '未安装'}）`, codexInstalled),
          opt(
            'cli',
            'antigravity',
            `反重力 Antigravity CLI（${agyInstalled ? '已安装' : '未安装'}）`,
            agyInstalled,
          ),
        ],
      },
      {
        channel: 'api',
        label: 'API',
        options: videoApiOptions,
      },
      {
        channel: 'mcp',
        label: 'MCP',
        options: mcpOptions,
      },
    ];
  }
  const comfyConnected = comfy?.status === 'CONNECTED';
  const imgModel = agentStatus?.image.model.trim() ?? '';
  const imgLocal = Boolean(agentStatus?.image.baseUrl && agentStatus.image.baseUrl.includes('127.0.0.1'));
  const imgConfigured = Boolean(imgModel && (agentStatus?.image.configured || imgLocal));
  const imgApiLabel = imgModel
    ? `Image API · ${imgModel}`
    : 'Image API（未配置）';
  return [
    {
      channel: 'cli',
      label: 'CLI',
      options: [
        opt(
          'cli',
          'codex',
          `OpenAI Codex CLI · GPT Image（${codexInstalled ? '已安装' : '未安装'}）`,
          codexInstalled,
        ),
        opt(
          'cli',
          'antigravity',
          `反重力 Antigravity CLI · Nano 精修/生图（${agyInstalled ? '已安装' : '未安装'}）`,
          agyInstalled,
        ),
        opt('cli', 'comfyui', `本机 ComfyUI 生图 / 超分（${comfyConnected ? '已连接' : '未连接'}）`, comfyConnected),
      ],
    },
    {
      channel: 'api',
      label: 'API',
      options: [opt('api', 'image', imgApiLabel, imgConfigured)],
    },
    {
      channel: 'mcp',
      label: 'MCP',
      options: mcpOptions,
    },
  ];
}
export function resolveSelectedRouteValue(
  selected: CapabilityRouteSelection,
  groups: readonly CapabilityRouteGroup[],
): string {
  const allOptions = groups.flatMap((g) => g.options);
  const encoded = encodeCapabilityRouteValue(selected);
  if (allOptions.some((o) => o.value === encoded)) return encoded;
  if (selected.channel === 'api' && selected.targetId === 'video-default') {
    const apiOpt =
      groups.find((g) => g.channel === 'api')?.options.find((o) => o.label.includes('（默认）')) ??
      groups.find((g) => g.channel === 'api')?.options[0];
    if (apiOpt) return apiOpt.value;
  }
  const sameChannel = allOptions.find((o) => o.channel === selected.channel);
  return sameChannel?.value ?? allOptions[0]?.value ?? encoded;
}
function resolvePlanningModelForSelection(
  route: CapabilityRouteSelection,
  models: PromptModelOptions | null,
): string {
  if (!models?.planning.length) return '';
  if (route.channel === 'cli') {
    const cliId =
      route.targetId === 'antigravity'
        ? ANTIGRAVITY_PLANNING_MODEL_ID
        : route.targetId === 'codex'
          ? CODEX_PLANNING_MODEL_ID
          : '';
    if (cliId) {
      const cliModel = models.planning.find((item) => item.id === cliId && item.available);
      if (cliModel) return cliModel.id;
    }
  }
  if (route.channel === 'api') {
    const apiModel = models.planning.find((item) => !isCliPlanning(item.id) && item.available);
    if (apiModel) return apiModel.id;
  }
  return '';
}
export function resolvePromptPlanningModelFromRoute(
  models: PromptModelOptions | null,
): string {
  return resolvePlanningModelForSelection(readCapabilityRoute('prompt'), models);
}
export function resolvePortfolioPlanningModelFromRoute(
  models: PromptModelOptions | null,
): string {
  if (!models?.planning.length) return '';
  const portfolioRoute = readCapabilityRoute('portfolio');
  const effectiveRoute =
    portfolioRoute.channel === 'follow' ? readCapabilityRoute('assistant') : portfolioRoute;
  const direct = resolvePlanningModelForSelection(effectiveRoute, models);
  if (direct) return direct;
  if (portfolioRoute.channel === 'follow') {
    return (
      resolvePromptPlanningModelFromRoute(models) ||
      models.planning.find((item) => !isCliPlanning(item.id) && item.available)?.id ||
      models.planning.find((item) => item.available)?.id ||
      ''
    );
  }
  return '';
}
