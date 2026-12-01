/**
 * 总设置 sections backed by preferences or real services:
 * 基础, 外观, Prompt / Token, 视频模型, ComfyUI, 作品集, 角色库.
 */
import { useCallback, useEffect, useState } from 'react';
import { CHARACTER_TAG_PRESET_MODE_LABELS } from '@hairuibo/shared-types';
import type { ColabStateView } from '@hairuibo/ipc-contracts';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import { DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID } from '../../shared/prompt-planning';
import { useApiSettings } from '../api-settings/ApiSettingsProvider';
import { ApiStatus } from '../api-settings/ApiStatus';
import { VideoProviderDialog } from '../api-settings/VideoProviderDialog';
import { Icon } from '../shell/Icon';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import {
  ASSISTANT_PROVIDER_EVENT,
  FLOATING_ORB_EVENT,
  STARTUP_MODULE_LABELS,
  STARTUP_MODULE_MODES,
  readDefaultAssistantProvider,
  readFloatingOrbVisible,
  readStartupModuleMode,
  resetFloatingOrbPosition,
  resetU1Order,
  writeDefaultAssistantProvider,
  writeFloatingOrbVisible,
  writeStartupModuleMode,
  type AssistantEngineProvider,
  type StartupModuleMode,
} from '../shell/shell-preferences';
import { useTheme } from '../shell/ThemeProvider';
import type { ShellModuleId } from '../shell/shell-types';
import { u2Collapse } from '../shell/u2-collapse';
import { SettingsEmptyState, SettingsSectionHeader } from './SettingsPrimitives';
import {
  ANTIGRAVITY_PLANNING_MODEL_EVENT,
  CHARACTER_LIST_DENSITIES,
  CHARACTER_LIST_DENSITY_LABELS,
  CHARACTER_LIST_GROUP_LABELS,
  CHARACTER_LIST_GROUP_MODES,
  CHARACTER_TAG_PRESET_MODES,
  EXISTING_SEGMENT_POLICIES,
  EXISTING_SEGMENT_POLICY_LABELS,
  PROMPT_SEGMENTATION_MODES,
  PROMPT_SEGMENTATION_MODE_LABELS,
  TOKEN_MODES,
  TOKEN_MODE_LABELS,
  readAntigravityPlanningModel,
  readCharacterPrefs,
  readPromptSegmentationPrefs,
  readTokenMode,
  subscribePromptSegmentationPrefs,
  writeAntigravityPlanningModel,
  writeCharacterPrefs,
  writePromptSegmentationPrefs,
  writeTokenMode,
} from './settings-preferences';
import type {
  CharacterPrefs,
  ExistingSegmentPolicy,
  PromptSegmentationMode,
  PromptSegmentationPrefs,
  TokenMode,
} from './settings-preferences';

export function BaseSection(): React.ReactElement {
  const { toast } = useFeedback();
  const [startupMode, setStartupMode] = useState<StartupModuleMode>(readStartupModuleMode);
  const [assistantProvider, setAssistantProvider] = useState<AssistantEngineProvider>(
    readDefaultAssistantProvider,
  );
  const [orbVisible, setOrbVisible] = useState<boolean>(readFloatingOrbVisible);

  useEffect(() => {
    const syncAssistant = (): void => setAssistantProvider(readDefaultAssistantProvider());
    const syncOrb = (): void => setOrbVisible(readFloatingOrbVisible());
    window.addEventListener(ASSISTANT_PROVIDER_EVENT, syncAssistant);
    window.addEventListener(FLOATING_ORB_EVENT, syncOrb);
    return () => {
      window.removeEventListener(ASSISTANT_PROVIDER_EVENT, syncAssistant);
      window.removeEventListener(FLOATING_ORB_EVENT, syncOrb);
    };
  }, []);

  return (
    <section className="sec is-group-start" id="s-base" data-od-id="set-basic">
      <SettingsSectionHeader
        icon="sliders"
        groupEyebrow="工作站与外观"
        title="基础"
      />
      <div className="group">
        <div className="item">
          <span className="t">
            <b>启动默认进入页面</b>
            <small>打开工作站且未指定特定路由时，优先打开该模块（默认恢复上次离开位置）。</small>
          </span>
          <span className="select-wrap" style={{ width: 224 }}>
            <select
              className="select"
              aria-label="启动默认进入页面"
              data-od-id="set-base-startup-module"
              value={startupMode}
              onChange={(event) => {
                const next = STARTUP_MODULE_MODES.find((item) => item === event.target.value);
                if (!next) return;
                setStartupMode(next);
                toast(
                  writeStartupModuleMode(next)
                    ? `已设为启动进入：${STARTUP_MODULE_LABELS[next]}`
                    : '无法在本机保存，本次有效',
                );
              }}
            >
              {STARTUP_MODULE_MODES.map((item) => (
                <option key={item} value={item}>
                  {STARTUP_MODULE_LABELS[item]}
                </option>
              ))}
            </select>
          </span>
        </div>

        <div className="item">
          <span className="t">
            <b>AI 助手默认引擎</b>
            <small>工作流主对话与悬浮助手球优先使用的本机智能助手内核。</small>
          </span>
          <div
            className="seg"
            style={{ width: 'auto', flex: 'none' }}
            role="group"
            aria-label="AI 助手默认引擎"
            data-od-id="set-base-assistant-provider"
          >
            <button
              type="button"
              data-assistant-provider="codex"
              aria-pressed={assistantProvider === 'codex'}
              onClick={() => {
                setAssistantProvider('codex');
                writeDefaultAssistantProvider('codex');
                toast('已切换默认 AI 助手引擎为 OpenAI Codex');
              }}
            >
              OpenAI Codex
            </button>
            <button
              type="button"
              data-assistant-provider="gemini"
              aria-pressed={assistantProvider === 'gemini'}
              onClick={() => {
                setAssistantProvider('gemini');
                writeDefaultAssistantProvider('gemini');
                toast('已切换默认 AI 助手引擎为反重力 Antigravity');
              }}
            >
              反重力 Antigravity
            </button>
            <button
              type="button"
              data-assistant-provider="ollama"
              aria-pressed={assistantProvider === 'ollama'}
              onClick={() => {
                setAssistantProvider('ollama');
                writeDefaultAssistantProvider('ollama');
                toast('已切换为 Ollama 本机助手');
              }}
            >
              Ollama 本机
            </button>
          </div>
        </div>

        <div className="item">
          <span className="t">
            <b>右下角悬浮助手球</b>
            <small>在非“工作流 / 总设置”页面是否显示右侧快捷悬浮球（隐藏后仍可在工作流页使用助手）。</small>
          </span>
          <div className="set-inline-actions">
            <label className="switch" title="显示 / 隐藏悬浮助手球">
              <input
                type="checkbox"
                aria-label="显示右下角悬浮助手球"
                data-od-id="set-base-floating-orb"
                checked={orbVisible}
                onChange={(event) => {
                  const next = event.target.checked;
                  setOrbVisible(next);
                  writeFloatingOrbVisible(next);
                  toast(next ? '已显示右下角悬浮助手球' : '已隐藏其他页面的悬浮助手球');
                }}
              />
              <i />
            </label>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="set-base-reset-orb"
              onClick={() => {
                resetFloatingOrbPosition();
                toast('已将悬浮助手球复位到右下角默认位置');
              }}
            >
              重置位置
            </button>
          </div>
        </div>

        <div className="item">
          <span className="t">
            <b>导航栏与侧边栏布局复位</b>
            <small>左侧模块图标可长按拖拽排序；若顺序错乱或二级侧边栏被折叠，可在此一键还原。</small>
          </span>
          <div className="set-inline-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="set-base-reset-u1"
              onClick={() => {
                resetU1Order();
                toast('已恢复左侧导航默认模块顺序');
              }}
            >
              恢复导航排序
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="set-base-expand-u2"
              onClick={() => {
                u2Collapse.expandAll();
                toast('已全部展开二级侧边栏');
              }}
            >
              全部展开侧栏
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function AppearanceSection(): React.ReactElement {
  const { theme, setTheme } = useTheme();
  const cards = [
    { id: 'light', label: '浅色' },
    { id: 'dark', label: '深色' },
  ] as const;
  return (
    <section className="sec" id="s-look" data-od-id="set-appearance">
      <SettingsSectionHeader
        icon="layers"
        title="外观"
      />
      <div className="themes" role="radiogroup" aria-label="外观模式">
        {cards.map((card) => {
          const selected = theme === card.id;
          return (
            <button
              key={card.id}
              type="button"
              className="tcard"
              role="radio"
              data-theme-pick={card.id}
              aria-checked={selected}
              onClick={() => setTheme(card.id)}
            >
              <div className={`pv pv-${card.id}`}>
                <div className="a" />
                <div className="b" />
                <div className="c">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
              <span className="tcard-meta">
                <span>{card.label}</span>
                <span className="tcard-check" aria-hidden="true">
                  {selected && <Icon name="check" size={11} />}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function TokenSection(): React.ReactElement {
  const { toast } = useFeedback();
  const [mode, setMode] = useState<TokenMode>(readTokenMode);
  const [segPrefs, setSegPrefs] = useState<PromptSegmentationPrefs>(readPromptSegmentationPrefs);
  const [agyModel, setAgyModel] = useState<string>(readAntigravityPlanningModel);

  useEffect(() => subscribePromptSegmentationPrefs(setSegPrefs), []);
  useEffect(() => {
    const sync = (): void => setAgyModel(readAntigravityPlanningModel());
    window.addEventListener(ANTIGRAVITY_PLANNING_MODEL_EVENT, sync);
    return () => window.removeEventListener(ANTIGRAVITY_PLANNING_MODEL_EVENT, sync);
  }, []);

  const updateSegPrefs = (patch: Partial<PromptSegmentationPrefs>, message: string): void => {
    const saved = writePromptSegmentationPrefs(patch);
    setSegPrefs(readPromptSegmentationPrefs());
    toast(saved ? message : '无法在本机保存，本次有效');
  };

  return (
    <section className="sec is-group-start" id="s-token" data-od-id="set-token">
      <SettingsSectionHeader
        icon="prompt"
        groupEyebrow="创作流程与算力"
        title="Prompt / Token"
        lead="提示词生成的默认 Token 策略与剧本自动分段方式（与提示词页“设置”实时同步）。"
      />
      <div className="group">
        <div className="item">
          <span className="t">
            <b>Prompt 默认 Token 策略</b>
          </span>
          <span className="select-wrap" style={{ width: 150 }}>
            <select
              className="select"
              aria-label="Prompt 默认 Token 策略"
              value={mode}
              onChange={(event) => {
                const next = TOKEN_MODES.find((item) => item === event.target.value);
                if (!next) return;
                setMode(next);
                toast(writeTokenMode(next) ? '已保存默认 Token 策略' : '无法在本机保存，本次有效');
              }}
            >
              {TOKEN_MODES.map((item) => (
                <option key={item} value={item}>
                  {TOKEN_MODE_LABELS[item]}
                </option>
              ))}
            </select>
          </span>
        </div>
        <div className="item">
          <span className="t">
            <b>剧本自动分段模式</b>
            <small>选定场点击生成后，自动按该模式返回分段并同步创建作品集制作段。</small>
          </span>
          <span className="select-wrap" style={{ width: 204 }}>
            <select
              className="select"
              aria-label="剧本自动分段模式"
              data-od-id="set-seg-mode"
              value={segPrefs.segmentationMode}
              onChange={(event) => {
                const next = PROMPT_SEGMENTATION_MODES.find((item) => item === event.target.value) as
                  | PromptSegmentationMode
                  | undefined;
                if (!next) return;
                updateSegPrefs({ segmentationMode: next }, '已保存剧本分段模式');
              }}
            >
              {PROMPT_SEGMENTATION_MODES.map((item) => (
                <option key={item} value={item}>
                  {PROMPT_SEGMENTATION_MODE_LABELS[item]}
                </option>
              ))}
            </select>
          </span>
        </div>
        <div className="item">
          <span className="t">
            <b>单段时长上限（5–30 秒）</b>
            <small>默认跟随所选视频模型能力上限，也可手动固定为自定义秒数。</small>
          </span>
          <div className="row-flex" style={{ gap: 8 }}>
            <div className="seg" style={{ width: 'auto', flex: 'none' }} role="group" aria-label="单段时长上限模式">
              <button
                type="button"
                data-seg-cap-mode="model"
                aria-pressed={segPrefs.maxSegmentSecondsMode === 'model'}
                onClick={() => updateSegPrefs({ maxSegmentSecondsMode: 'model' }, '单段上限已设为跟随模型')}
              >
                跟随模型
              </button>
              <button
                type="button"
                data-seg-cap-mode="custom"
                aria-pressed={segPrefs.maxSegmentSecondsMode === 'custom'}
                onClick={() => updateSegPrefs({ maxSegmentSecondsMode: 'custom' }, '已切换为自定义单段上限')}
              >
                自定义
              </button>
            </div>
            {segPrefs.maxSegmentSecondsMode === 'custom' && (
              <input
                type="number"
                className="input"
                min={5}
                max={30}
                step={1}
                style={{ width: 72 }}
                aria-label="自定义单段时长上限"
                data-od-id="set-seg-cap-seconds"
                value={segPrefs.customMaxSegmentSeconds}
                onChange={(event) => {
                  const val = Number(event.target.value);
                  if (!Number.isFinite(val)) return;
                  updateSegPrefs({ customMaxSegmentSeconds: val }, '已保存自定义单段上限');
                }}
              />
            )}
          </div>
        </div>
        <div className="item">
          <span className="t">
            <b>作品集已有分段时</b>
            <small>选择“覆盖重分”或“可选覆盖”时，系统会在覆盖前自动保存快照，支持作品集一键回退。</small>
          </span>
          <span className="select-wrap" style={{ width: 210 }}>
            <select
              className="select"
              aria-label="作品集已有分段处理方式"
              data-od-id="set-seg-existing-policy"
              value={segPrefs.existingSegmentPolicy}
              onChange={(event) => {
                const next = EXISTING_SEGMENT_POLICIES.find((item) => item === event.target.value) as
                  | ExistingSegmentPolicy
                  | undefined;
                if (!next) return;
                updateSegPrefs({ existingSegmentPolicy: next }, '已保存已有分段处理方式');
              }}
            >
              {EXISTING_SEGMENT_POLICIES.map((item) => (
                <option key={item} value={item}>
                  {EXISTING_SEGMENT_POLICY_LABELS[item]}
                </option>
              ))}
            </select>
          </span>
        </div>
        <div className="item">
          <span className="t">
            <b>反重力规划模型 ID（agy 通道）</b>
            <small>通过反重力 CLI 生成提示词与大纲规划时使用的默认模型标识。</small>
          </span>
          <div className="set-inline-actions">
            <input
              className="input mono"
              aria-label="反重力规划模型 ID"
              data-od-id="set-antigravity-model"
              style={{ width: 210 }}
              value={agyModel}
              onChange={(event) => setAgyModel(event.target.value)}
              onBlur={() => {
                const trimmed = agyModel.trim();
                if (!trimmed) {
                  setAgyModel(DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID);
                  writeAntigravityPlanningModel(DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID);
                  return;
                }
                writeAntigravityPlanningModel(trimmed);
                toast('已更新反重力规划默认模型');
              }}
            />
            <button
              type="button"
              className="btn btn-secondary sm"
              onClick={() => {
                setAgyModel(DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID);
                writeAntigravityPlanningModel(DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID);
                toast('已恢复默认规划模型');
              }}
            >
              默认
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function VideoModelsSection({
  navigate,
  onJumpSection,
}: {
  readonly navigate?: (target: ShellModuleId, subRoute?: string | null) => void;
  readonly onJumpSection?: (sectionId: string) => void;
} = {}): React.ReactElement {
  const { phase, video } = useApiSettings();
  const [dialogProviderId, setDialogProviderId] = useState<string | null | undefined>(undefined);
  const [colab, setColab] = useState<ColabStateView | null>(null);

  useEffect(() => {
    const fn = window.hairuiboAPI?.comfyui?.COLAB;
    if (typeof fn !== 'function') return undefined;
    let alive = true;
    void fn({ op: 'GET_STATE' })
      .then((state) => {
        if (alive) setColab(state);
      })
      .catch(() => {
        // Colab probe is optional when unavailable in isolated tests
      });
    return () => {
      alive = false;
    };
  }, []);

  const rows = video.flatMap((provider) =>
    provider.models.filter((model) => model.enabled).map((model) => ({ provider, model })),
  );

  return (
    <section className="sec" id="s-video" data-od-id="set-video-models">
      <SettingsSectionHeader
        icon="video"
        title="视频模型"
      />
      {colab && (
        <div className="wf-api-card" style={{ marginBottom: 12 }}>
          <div className="wf-api-card-head">
            <div>
              <h3>Colab 云端算力（Wan / ComfyUI 工作流）</h3>
              <small>
                {colab.environment.checked
                  ? `${colab.auth.loggedIn ? colab.auth.email || 'Google 已登录' : '尚未登录 Google'} · ${colab.config.gpu} · ${colab.stageLabel}`
                  : '可在工作流 Colab 算力台检测登录并启动远程 GPU 实例'}
              </small>
            </div>
            <div className="set-inline-actions">
              <span className={`wf-cli-badge ${colab.auth.loggedIn ? 'on' : 'off'}`}>
                {!colab.environment.checked ? '待检测' : colab.auth.loggedIn ? '已登录' : '未登录'}
              </span>
              {navigate && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  onClick={() => navigate('workflow')}
                >
                  前往工作流 Colab
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <div className="group">
        {phase === 'loading' ? (
          <div className="item">
            <span className="t muted">正在读取…</span>
          </div>
        ) : rows.length === 0 ? (
          <SettingsEmptyState
            icon="video"
            title="尚未接入视频模型"
            description="尚未接入视频模型。请在上方“API 管理”中配置 Video API。"
            action={
              onJumpSection && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  onClick={() => onJumpSection('s-api')}
                >
                  前往 API 管理
                </button>
              )
            }
          />
        ) : (
          rows.map(({ provider, model }) => (
            <div className="item" key={model.modelProfileId}>
              <span className="av md t1">
                <Icon name="video" size={18} />
              </span>
              <span className="t">
                <b>{model.displayName}</b>
                <small>
                  {provider.displayName} · {model.modelId}
                </small>
              </span>
              <ApiStatus status={provider.connection.status} label={provider.connection.label} />
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => setDialogProviderId(provider.providerId)}
              >
                管理
              </button>
            </div>
          ))
        )}
      </div>
      {dialogProviderId !== undefined && (
        <VideoProviderDialog
          providerId={dialogProviderId}
          onClose={() => setDialogProviderId(undefined)}
        />
      )}
    </section>
  );
}

const COMFY_STATUS_META: Readonly<
  Record<ComfyConnectionView['status'], { readonly label: string; readonly tone: 'ok' | 'warn' | 'bad' }>
> = {
  UNCONFIGURED: { label: '未配置', tone: 'warn' },
  CONNECTING: { label: '连接中', tone: 'warn' },
  CONNECTED: { label: '已连接', tone: 'ok' },
  UNREACHABLE: { label: '无法连接', tone: 'bad' },
  ACCESS_DENIED: { label: '需先登录', tone: 'bad' },
};

export function ComfySection({
  navigate,
}: {
  readonly navigate: (target: ShellModuleId) => void;
}): React.ReactElement {
  const { toast } = useFeedback();
  const [comfyState, setComfyState] = useState<ComfyConnectionView | null>(null);
  const [busy, setBusy] = useState(false);

  const readState = useCallback(async () => {
    const fn = window.hairuiboAPI?.comfyui?.STATE;
    if (typeof fn !== 'function') return;
    setBusy(true);
    try {
      setComfyState(await fn({}));
    } catch {
      // Keep graceful offline fallback
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void readState();
    const unsub = window.hairuiboAPI?.comfyui?.onStateChanged?.((next) => setComfyState(next));
    return () => unsub?.();
  }, [readState]);

  const reconnect = async (): Promise<void> => {
    const fn = window.hairuiboAPI?.comfyui?.RECONNECT;
    if (typeof fn !== 'function' || busy) return;
    setBusy(true);
    try {
      const next = await fn({});
      setComfyState(next);
      toast(next.status === 'CONNECTED' ? 'ComfyUI 已重新连接' : `当前状态：${COMFY_STATUS_META[next.status].label}`);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusy(false);
    }
  };

  const statusMeta = comfyState ? COMFY_STATUS_META[comfyState.status] : null;
  const canInspectComfy = typeof window.hairuiboAPI?.comfyui?.STATE === 'function';
  const canReconnectComfy =
    Boolean(comfyState?.endpoint) &&
    comfyState?.status !== 'CONNECTED' &&
    typeof window.hairuiboAPI?.comfyui?.RECONNECT === 'function';

  return (
    <section className="sec" id="s-comfy" data-od-id="set-comfyui">
      <SettingsSectionHeader
        icon="workflow"
        title="ComfyUI"
        lead="ComfyUI 的连接在 ComfyUI 页完成，地址仅在本次会话中使用，工作站不保存访问令牌。"
      />
      <div className="group">
        <div className="item">
          <span className="t">
            <b>当前会话状态</b>
            <small>
              {comfyState?.endpoint
                ? `本次会话地址：${comfyState.endpoint}${comfyState.message ? ` · ${comfyState.message}` : ''}`
                : '尚未建立会话连接。在左侧“ComfyUI”页或工作流 Colab 启动后将自动显示实时状态。'}
            </small>
          </span>
          <div className="set-inline-actions">
            {statusMeta && (
              <span className={`set-badge ${statusMeta.tone}`} data-od-id="set-comfyui-status">
                {statusMeta.label}
              </span>
            )}
            {canInspectComfy && (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={busy}
                onClick={() => void readState()}
              >
                刷新状态
              </button>
            )}
            {canReconnectComfy && (
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="set-comfyui-reconnect"
                disabled={busy}
                onClick={() => void reconnect()}
              >
                重新连接
              </button>
            )}
            <a
              className="btn btn-secondary sm"
              href="#comfyui"
              data-od-id="set-comfyui-goto"
              onClick={(event) => {
                event.preventDefault();
                navigate('comfyui');
              }}
            >
              前往 ComfyUI 页
            </a>
          </div>
        </div>
        <div className="set-card-footnote">
          仅限当前会话有效 · 若需登录验证请在 ComfyUI 页内完成，工作站不收集、不持久化 ComfyUI 凭据。
        </div>
      </div>
    </section>
  );
}

export function CharactersSection(): React.ReactElement {
  const { toast } = useFeedback();
  const [prefs, setPrefs] = useState<CharacterPrefs>(readCharacterPrefs);

  const updatePrefs = (patch: Partial<CharacterPrefs>): void => {
    const saved = writeCharacterPrefs(patch);
    setPrefs(readCharacterPrefs());
    toast(saved ? '已保存角色库偏好' : '无法在本机保存，本次有效');
  };

  return (
    <section className="sec" id="s-chars" data-od-id="set-characters">
      <SettingsSectionHeader
        icon="users"
        title="角色库"
      />
      <div className="group">
        <div className="item">
          <span className="t">
            <b>左侧列表默认分组</b>
            <small>进入角色列表时的默认组织方式，仍可在列表顶部随时切换。</small>
          </span>
          <div className="seg" style={{ width: 'auto', flex: 'none' }} role="group" aria-label="左侧列表默认分组">
            {CHARACTER_LIST_GROUP_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                data-char-group={mode}
                aria-pressed={prefs.listGroupMode === mode}
                onClick={() => updatePrefs({ listGroupMode: mode })}
              >
                {CHARACTER_LIST_GROUP_LABELS[mode]}
              </button>
            ))}
          </div>
        </div>
        <div className="item">
          <span className="t">
            <b>左侧列表行样式</b>
            <small>双行详显第二行展示身份与阵营；单行紧凑同屏容纳更多角色。</small>
          </span>
          <div className="seg" style={{ width: 'auto', flex: 'none' }} role="group" aria-label="左侧列表行样式">
            {CHARACTER_LIST_DENSITIES.map((density) => (
              <button
                key={density}
                type="button"
                data-char-density={density}
                aria-pressed={prefs.listDensity === density}
                onClick={() => updatePrefs({ listDensity: density })}
              >
                {CHARACTER_LIST_DENSITY_LABELS[density]}
              </button>
            ))}
          </div>
        </div>
        <div className="item">
          <span className="t">
            <b>标签编辑默认预设</b>
            <small>打开“编辑角色标签”弹窗时默认展开的常用词组，弹窗内也可随时切换。</small>
          </span>
          <div className="seg" style={{ width: 'auto', flex: 'none' }} role="group" aria-label="标签编辑默认预设">
            {CHARACTER_TAG_PRESET_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                data-char-preset={mode}
                aria-pressed={prefs.tagPresetMode === mode}
                onClick={() => updatePrefs({ tagPresetMode: mode })}
              >
                {CHARACTER_TAG_PRESET_MODE_LABELS[mode]}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
