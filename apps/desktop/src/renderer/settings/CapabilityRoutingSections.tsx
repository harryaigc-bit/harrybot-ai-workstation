import { useCallback, useEffect, useState } from 'react';
import type { ColabStateView } from '@hairuibo/ipc-contracts';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import type { AgentStatus } from '../../shared/agent';
import {
  ANTIGRAVITY_PLANNING_MODEL_ID,
  CODEX_PLANNING_MODEL_ID,
} from '../../shared/prompt-planning';
import { useOptionalApiSettings } from '../api-settings/ApiSettingsProvider';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import type { IconName } from '../shell/icons.data';
import {
  ASSISTANT_PROVIDER_EVENT,
  readDefaultAssistantProvider,
  writeDefaultAssistantProvider,
} from '../shell/shell-preferences';
import { SettingsSectionHeader } from './SettingsPrimitives';
import {
  buildCapabilityRouteGroups,
  decodeCapabilityRouteValue,
  readCapabilityRouting,
  resolveSelectedRouteValue,
  subscribeCapabilityRouting,
  writeCapabilityRoute,
  type CapabilityDomainId,
  type CapabilityRouteSelection,
  type CapabilityRouteSources,
  type CapabilityRoutingPrefs,
} from './capability-routing';
const PROMPT_SOURCE_PREFIX = 'hairuibo.prompt.source.';
interface DomainSectionMeta {
  readonly id: CapabilityDomainId;
  readonly sectionId: string;
  readonly odId: string;
  readonly icon: IconName;
  readonly title: string;
  readonly lead: string;
  readonly controlLabel: string;
  readonly controlHelp: string;
  readonly ariaLabel: string;
}
const DOMAIN_SECTIONS: readonly DomainSectionMeta[] = [
  {
    id: 'assistant',
    sectionId: 's-cap-assistant',
    odId: 'set-cap-assistant',
    icon: 'chat',
    title: 'AI 助手',
    lead: '剧本设计、作品资料填充与日常对话所使用的默认渠道。',
    controlLabel: 'AI 助手调用渠道（CLI / API / MCP）',
    controlHelp: '下拉选择已配置好的本机 CLI、直连 API 或外部 MCP 客户端。',
    ariaLabel: 'AI 助手默认渠道',
  },
  {
    id: 'portfolio',
    sectionId: 's-cap-portfolio',
    odId: 'set-cap-portfolio',
    icon: 'layers',
    title: '作品集分镜规划',
    lead: '作品集按剧本自动拆解镜头与生成分镜提示词时使用的规划模型渠道。',
    controlLabel: '作品集规划渠道（默认跟随 AI 助手）',
    controlHelp: '默认跟随当前「AI 助手」渠道；也可单独指定为本机 CLI、直连 API 或外部 MCP。',
    ariaLabel: '作品集规划默认渠道',
  },
  {
    id: 'prompt',
    sectionId: 's-cap-prompt',
    odId: 'set-cap-prompt',
    icon: 'prompt',
    title: '提示词',
    lead: '提示词生成与剧本规划所使用的语言模型或外部渠道。',
    controlLabel: '提示词调用渠道（CLI / API / MCP）',
    controlHelp: '可在 Prompt API、本机 CLI 与外部 MCP 之间切换（提示词页实时同步）。',
    ariaLabel: '提示词默认渠道',
  },
  {
    id: 'video',
    sectionId: 's-cap-video',
    odId: 'set-cap-video',
    icon: 'video',
    title: '视频生成',
    lead: '分镜出片、整场视频渲染所使用的默认生成渠道。',
    controlLabel: '视频生成调用渠道（CLI / API / MCP）',
    controlHelp: '可切换已启用的默认 Video API、Colab / ComfyUI 或外部 MCP。',
    ariaLabel: '视频生成默认渠道',
  },
  {
    id: 'image',
    sectionId: 's-cap-image',
    odId: 'set-cap-image',
    icon: 'image',
    title: '图片生成',
    lead: '角色四视图、场景参考与 Nano 精修所使用的默认生图渠道。',
    controlLabel: '图片生成调用渠道（CLI / API / MCP）',
    controlHelp: '可选 Codex GPT Image、反重力 Nano 精修、本机 ComfyUI、生图 API 或 MCP。',
    ariaLabel: '图片生成默认渠道',
  },
];
export function useCapabilityRouteSources(
  projectId: string | null = null,
  externalAgentStatus?: AgentStatus | null,
  externalColab?: ColabStateView | null,
): {
  readonly sources: CapabilityRouteSources;
  readonly routing: CapabilityRoutingPrefs;
  readonly selectRoute: (domain: CapabilityDomainId, rawValue: string) => Promise<void>;
} {
  const feedback = useOptionalFeedback();
  const apiSettings = useOptionalApiSettings();
  const [routing, setRouting] = useState<CapabilityRoutingPrefs>(readCapabilityRouting);
  const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null);
  const [colab, setColab] = useState<ColabStateView | null>(null);
  const [comfy, setComfy] = useState<ComfyConnectionView | null>(null);
  useEffect(() => subscribeCapabilityRouting(setRouting), []);
  useEffect(() => {
    const onAssistantProvider = (): void => {
      const current = readCapabilityRouting().assistant;
      if (current.channel !== 'cli') return;
      const engine = readDefaultAssistantProvider();
      const targetId = engine === 'gemini' ? 'antigravity' : engine;
      if (current.targetId !== targetId) {
        writeCapabilityRoute('assistant', { channel: 'cli', targetId });
      }
    };
    window.addEventListener(ASSISTANT_PROVIDER_EVENT, onAssistantProvider);
    return () => window.removeEventListener(ASSISTANT_PROVIDER_EVENT, onAssistantProvider);
  }, []);
  useEffect(() => {
    if (externalAgentStatus !== undefined) return undefined;
    const agent = (
      globalThis as unknown as {
        hairuiboAgent?: {
          status?: () => Promise<AgentStatus>;
          onSettingsChanged?: (
            listener: (change: Partial<AgentStatus>) => void,
          ) => (() => void) | undefined;
        };
      }
    ).hairuiboAgent;
    if (typeof agent?.status !== 'function') return undefined;
    let alive = true;
    void agent
      .status()
      .then((next) => {
        if (alive) setAgentStatus(next);
      })
      .catch(() => {});
    const unsub = agent.onSettingsChanged?.((change) => {
      setAgentStatus((prev) => (prev ? { ...prev, ...change } : prev));
    });
    return () => {
      alive = false;
      unsub?.();
    };
  }, [externalAgentStatus]);
  useEffect(() => {
    const comfyApi = (
      globalThis as unknown as {
        hairuiboAPI?: {
          comfyui?: {
            COLAB?: (req: { op: 'GET_STATE' }) => Promise<ColabStateView>;
            STATE?: () => Promise<ComfyConnectionView>;
          };
        };
      }
    ).hairuiboAPI?.comfyui;
    let alive = true;
    if (externalColab === undefined && typeof comfyApi?.COLAB === 'function') {
      void comfyApi
        .COLAB({ op: 'GET_STATE' })
        .then((next) => {
          if (alive) setColab(next);
        })
        .catch(() => {});
    }
    if (typeof comfyApi?.STATE === 'function') {
      void comfyApi
        .STATE()
        .then((next) => {
          if (alive) setComfy(next);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [externalColab]);
  const effectiveStatus =
    externalAgentStatus !== undefined ? externalAgentStatus : agentStatus;
  const effectiveColab = externalColab !== undefined ? externalColab : colab;
  const sources: CapabilityRouteSources = {
    agentStatus: effectiveStatus,
    promptProvider: apiSettings?.prompt ?? null,
    videoProviders: apiSettings?.video ?? [],
    colab: effectiveColab,
    comfy,
    hasOllama: Boolean(
      (globalThis as unknown as { hairuiboOllama?: unknown }).hairuiboOllama,
    ),
  };
  const selectRoute = useCallback(
    async (domain: CapabilityDomainId, rawValue: string): Promise<void> => {
      const parsed: CapabilityRouteSelection | null = decodeCapabilityRouteValue(rawValue);
      if (!parsed) return;
      writeCapabilityRoute(domain, parsed);
      setRouting(readCapabilityRouting());
      if (domain === 'assistant') {
        if (parsed.channel === 'cli') {
          if (parsed.targetId === 'codex') writeDefaultAssistantProvider('codex');
          else if (parsed.targetId === 'antigravity') writeDefaultAssistantProvider('gemini');
          else if (parsed.targetId === 'ollama') writeDefaultAssistantProvider('ollama');
        } else if (parsed.channel === 'api' && parsed.targetId === 'ollama') {
          writeDefaultAssistantProvider('ollama');
        }
      }
      if (domain === 'prompt' && projectId) {
        try {
          if (parsed.channel === 'cli' && parsed.targetId === 'codex') {
            window.localStorage.setItem(
              `${PROMPT_SOURCE_PREFIX}${projectId}`,
              CODEX_PLANNING_MODEL_ID,
            );
          } else if (parsed.channel === 'cli' && parsed.targetId === 'antigravity') {
            window.localStorage.setItem(
              `${PROMPT_SOURCE_PREFIX}${projectId}`,
              ANTIGRAVITY_PLANNING_MODEL_ID,
            );
          } else if (parsed.channel === 'api' && parsed.targetId === 'prompt') {
            window.localStorage.setItem(`${PROMPT_SOURCE_PREFIX}${projectId}`, 'api');
          }
        } catch {
          // ignore storage unavailability
        }
      }
      if (
        domain === 'video' &&
        parsed.channel === 'api' &&
        parsed.targetId.startsWith('video:') &&
        typeof (
          globalThis as unknown as {
            hairuiboAPI?: { setAiDefaultVideoProvider?: (req: { providerId: string }) => Promise<unknown> };
          }
        ).hairuiboAPI?.setAiDefaultVideoProvider === 'function'
      ) {
        const providerId = parsed.targetId.slice('video:'.length);
        const match = (apiSettings?.video ?? []).find(
          (p) => p.providerId === providerId && p.enabled,
        );
        if (match && !match.isDefault) {
          try {
            await window.hairuiboAPI.setAiDefaultVideoProvider({ providerId });
            await apiSettings?.reload();
          } catch (error) {
            feedback?.toast(describeIpcError(error));
            return;
          }
        }
      }
      const title = DOMAIN_SECTIONS.find((item) => item.id === domain)?.title ?? domain;
      feedback?.toast(`已更新${title}默认渠道`);
    },
    [apiSettings, feedback, projectId],
  );
  return { sources, routing, selectRoute };
}
export function CapabilityRouteSelect({
  domain,
  ariaLabel,
  odId,
  sources,
  selection,
  onSelect,
}: {
  readonly domain: CapabilityDomainId;
  readonly ariaLabel: string;
  readonly odId?: string;
  readonly sources: CapabilityRouteSources;
  readonly selection: CapabilityRouteSelection;
  readonly onSelect: (domain: CapabilityDomainId, rawValue: string) => Promise<void> | void;
}): React.ReactElement {
  const groups = buildCapabilityRouteGroups(domain, sources);
  const selectedValue = resolveSelectedRouteValue(selection, groups);
  return (
    <span className="select-wrap" style={{ width: 'min(290px, 100%)', maxWidth: '100%' }}>
      <select
        className="select"
        aria-label={ariaLabel}
        data-od-id={odId}
        value={selectedValue}
        onChange={(event) => {
          void onSelect(domain, event.target.value);
        }}
      >
        {groups.map((group) => (
          <optgroup key={group.channel} label={group.label}>
            {group.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </span>
  );
}
export function CapabilityRoutingSections({
  projectId,
  onJumpSection,
}: {
  readonly projectId: string | null;
  readonly onJumpSection?: (sectionId: string) => void;
}): React.ReactElement {
  const { sources, routing, selectRoute } = useCapabilityRouteSources(projectId);
  return (
    <>
      {DOMAIN_SECTIONS.map((sec, index) => (
        <section
          key={sec.sectionId}
          className={`sec${index === 0 ? ' is-group-start' : ''}`}
          id={sec.sectionId}
          data-od-id={sec.odId}
        >
          <SettingsSectionHeader
            icon={sec.icon}
            groupEyebrow={index === 0 ? '能力渠道' : undefined}
            title={sec.title}
            lead={sec.lead}
            actions={
              onJumpSection && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => onJumpSection('s-api')}
                  >
                    配置 API
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => onJumpSection('s-agent-cli')}
                  >
                    配置 CLI / MCP
                  </button>
                </>
              )
            }
          />
          <div className="group">
            <div className="item">
              <span className="t">
                <b>{sec.controlLabel}</b>
                <small>{sec.controlHelp}</small>
              </span>
              <CapabilityRouteSelect
                domain={sec.id}
                ariaLabel={sec.ariaLabel}
                odId={`${sec.odId}-select`}
                sources={sources}
                selection={routing[sec.id]}
                onSelect={selectRoute}
              />
            </div>
          </div>
        </section>
      ))}
    </>
  );
}
