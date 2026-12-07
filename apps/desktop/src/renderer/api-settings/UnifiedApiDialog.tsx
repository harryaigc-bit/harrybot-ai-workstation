/**
 * Unified API Configuration Dialog: single entry to add/edit Video, Image, Assistant, Prompt, or Ollama APIs
 * with automatic model-based classification and manual override.
 */
import { useEffect, useMemo, useState } from 'react';
import type { AgentStatus, AssistantApiTestResult } from '../../shared/agent';
import type { CodexView } from '../../shared/codex';
import { Dialog } from '../shell/Dialog';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useOptionalApiSettings } from './ApiSettingsProvider';
import { defaultModelOf, isLocalAddress, sameApiOrigin } from './api-status';
import {
  API_PLATFORM_PRESETS,
  classifyApiModel,
  inferAssistantProvider,
  inferPresetFromUrl,
  type ApiPlatformPresetId,
  type ApiTargetKind,
} from './api-model-classifier';

const TARGET_KIND_LABELS: readonly { readonly id: ApiTargetKind; readonly label: string }[] = [
  { id: 'assistant', label: '助手 API' },
  { id: 'prompt', label: '提示词 API' },
  { id: 'image', label: '生图 API' },
  { id: 'video', label: '视频 API' },
];

export interface UnifiedApiDialogProps {
  readonly initialKind?: ApiTargetKind;
  readonly initialPreset?: ApiPlatformPresetId;
  readonly lockInitialKind?: boolean;
  readonly agentStatus: AgentStatus | null;
  readonly onAgentStatus: (status: AgentStatus) => void;
  readonly onClose: () => void;
}

function initialValuesFor(
  kind: ApiTargetKind,
  preset: ApiPlatformPresetId | undefined,
  agentStatus: AgentStatus | null,
  promptBaseUrl: string,
  promptModel: string,
): { baseUrl: string; model: string; presetId: ApiPlatformPresetId } {
  if (preset === 'ollama') {
    return {
      baseUrl: API_PLATFORM_PRESETS.ollama.baseUrl,
      model:
        agentStatus?.assistantApi?.baseUrl.includes('11434') && agentStatus.assistantApi.model
          ? agentStatus.assistantApi.model
          : '',
      presetId: 'ollama',
    };
  }
  if (kind === 'image') {
    const baseUrl = agentStatus?.image.baseUrl || API_PLATFORM_PRESETS.openai.baseUrl;
    return {
      baseUrl,
      model: agentStatus?.image.model ?? '',
      presetId: inferPresetFromUrl(baseUrl),
    };
  }
  if (kind === 'prompt') {
    const baseUrl = promptBaseUrl || API_PLATFORM_PRESETS.openai.baseUrl;
    return {
      baseUrl,
      model: promptModel,
      presetId: inferPresetFromUrl(baseUrl),
    };
  }
  if (kind === 'video') {
    const chosenPreset = preset ?? 'custom';
    return {
      baseUrl: chosenPreset === 'custom' ? '' : API_PLATFORM_PRESETS[chosenPreset].baseUrl,
      model: '',
      presetId: chosenPreset,
    };
  }
  const baseUrl = agentStatus?.assistantApi?.baseUrl || API_PLATFORM_PRESETS.openai.baseUrl;
  return {
    baseUrl,
    model: agentStatus?.assistantApi?.model ?? '',
    presetId: inferPresetFromUrl(baseUrl),
  };
}

export function UnifiedApiDialog({
  initialKind = 'assistant',
  initialPreset,
  lockInitialKind = false,
  agentStatus,
  onAgentStatus,
  onClose,
}: UnifiedApiDialogProps): React.ReactElement {
  const feedback = useOptionalFeedback();
  const toast = feedback?.toast ?? (() => {});
  const apiSettings = useOptionalApiSettings();
  const promptConfig = apiSettings?.prompt ?? null;
  const promptModel = promptConfig ? (defaultModelOf(promptConfig)?.modelId ?? '') : '';

  const seed = useMemo(
    () =>
      initialValuesFor(
        initialKind,
        initialPreset,
        agentStatus,
        promptConfig?.baseUrl ?? '',
        promptModel,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [kind, setKind] = useState<ApiTargetKind>(initialKind);
  const [userLockedKind, setUserLockedKind] = useState<boolean>(lockInitialKind);
  const [preset, setPreset] = useState<ApiPlatformPresetId>(seed.presetId);
  const [baseUrl, setBaseUrl] = useState(seed.baseUrl);
  const [model, setModel] = useState(seed.model);
  const [displayName, setDisplayName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [syncPrompt, setSyncPrompt] = useState(() => !promptConfig);
  const [ollamaView, setOllamaView] = useState<CodexView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState<AssistantApiTestResult | null>(null);

  useEffect(() => {
    const readOllama = (
      globalThis as unknown as { hairuiboOllama?: { read?: () => Promise<CodexView> } }
    ).hairuiboOllama?.read;
    if (typeof readOllama !== 'function') return undefined;
    let alive = true;
    void readOllama()
      .then((view) => {
        if (alive) setOllamaView(view);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const classification = useMemo(() => classifyApiModel(model, baseUrl), [model, baseUrl]);

  const handleModelChange = (nextModel: string): void => {
    setModel(nextModel);
    if (!userLockedKind && nextModel.trim()) {
      const detected = classifyApiModel(nextModel, baseUrl);
      setKind(detected.kind);
    }
  };

  const handlePresetSelect = (id: ApiPlatformPresetId): void => {
    setPreset(id);
    setApiKey('');
    setTestResult(null);
    if (id === 'custom') {
      if (baseUrl === API_PLATFORM_PRESETS.ollama.baseUrl) setBaseUrl('');
      return;
    }
    const nextUrl = API_PLATFORM_PRESETS[id].baseUrl;
    setBaseUrl(nextUrl);
    if (!userLockedKind && id === 'ollama') {
      setKind('assistant');
    }
  };

  const localEndpoint = isLocalAddress(baseUrl) || preset === 'ollama';
  const hasSavedKey =
    (kind === 'image' &&
      agentStatus?.image.configured === true &&
      sameApiOrigin(agentStatus.image.baseUrl, baseUrl)) ||
    (kind === 'assistant' &&
      agentStatus?.assistantApi?.configured === true &&
      sameApiOrigin(agentStatus.assistantApi.baseUrl, baseUrl)) ||
    (kind === 'prompt' &&
      promptConfig?.credential.configured === true &&
      sameApiOrigin(promptConfig.baseUrl ?? undefined, baseUrl));

  const persist = async (runTest: boolean): Promise<boolean> => {
    const trimmedUrl = baseUrl.trim();
    const trimmedModel = model.trim();
    if (!trimmedUrl) {
      setError('请先填写 API 地址');
      return false;
    }
    if (!trimmedModel) {
      setError('请先填写模型名称');
      return false;
    }

    const agent = window.hairuiboAgent;
    const desktopApi = (
      globalThis as unknown as { hairuiboAPI?: Window['hairuiboAPI'] }
    ).hairuiboAPI;

    if (kind === 'image') {
      if (!agent?.saveImage) {
        setError('当前环境不支持保存生图 API。');
        return false;
      }
      const saved = await agent.saveImage(trimmedUrl, trimmedModel, apiKey || undefined);
      onAgentStatus(saved);
      setApiKey('');
      toast(`已保存生图 API（${trimmedModel}），上方「图片生成」已同步`);
      return true;
    }

    if (kind === 'video') {
      if (!desktopApi?.saveAiVideoProvider) {
        setError('当前环境不支持保存视频 API。');
        return false;
      }
      const local = isLocalAddress(trimmedUrl);
      const nameValue =
        displayName.trim() || `${API_PLATFORM_PRESETS[preset].label} · ${trimmedModel}`;
      const saved = await desktopApi.saveAiVideoProvider({
        providerType: local ? 'LOCAL_VIDEO' : 'CUSTOM_VIDEO',
        displayName: nameValue,
        baseUrl: trimmedUrl,
        providerMode: local ? 'LOCAL' : 'CUSTOM',
      });
      if (apiKey) {
        await desktopApi.setAiCredential({ providerId: saved.providerId, secret: apiKey });
      }
      const modelView = await desktopApi.saveAiModel({
        providerId: saved.providerId,
        modelId: trimmedModel,
        displayName: trimmedModel,
        capabilities: ['VIDEO_GENERATION'],
        enabled: true,
      });
      await desktopApi.setAiDefaultModel({
        providerId: saved.providerId,
        modelProfileId: modelView.modelProfileId,
      });
      if (runTest) {
        const tested = await desktopApi.testAiProvider({ providerId: saved.providerId });
        setTestResult({
          ok: tested.status === 'CONNECTED',
          status: null,
          message: tested.label,
        });
      }
      setApiKey('');
      await apiSettings?.reload();
      toast(`已保存视频 API：${nameValue}`);
      return true;
    }

    if (kind === 'prompt') {
      if (!desktopApi?.savePromptApiConfig) {
        setError('当前环境不支持保存提示词 API。');
        return false;
      }
      const saved = await desktopApi.savePromptApiConfig({
        baseUrl: trimmedUrl,
        modelName: trimmedModel,
        local: isLocalAddress(trimmedUrl),
      });
      if (apiKey) {
        await desktopApi.setAiCredential({ providerId: saved.providerId, secret: apiKey });
      }
      if (runTest) {
        const tested = await desktopApi.testAiProvider({ providerId: saved.providerId });
        setTestResult({
          ok: tested.status === 'CONNECTED',
          status: null,
          message: tested.label,
        });
      }
      setApiKey('');
      await apiSettings?.reload();
      toast(`已保存提示词 API（${trimmedModel}）`);
      return true;
    }

    // kind === 'assistant'
    if (!agent?.saveAssistantApi) {
      setError('当前环境不支持保存助手 API。');
      return false;
    }
    const provider = inferAssistantProvider(trimmedUrl);
    const saved = await agent.saveAssistantApi({
      provider,
      baseUrl: trimmedUrl,
      model: trimmedModel,
      ...(apiKey ? { apiKey } : {}),
    });
    onAgentStatus(saved);

    if (syncPrompt && desktopApi?.savePromptApiConfig) {
      const promptSaved = await desktopApi.savePromptApiConfig({
        baseUrl: trimmedUrl,
        modelName: trimmedModel,
        local: isLocalAddress(trimmedUrl),
      });
      if (apiKey) {
        await desktopApi.setAiCredential({ providerId: promptSaved.providerId, secret: apiKey });
      }
      await apiSettings?.reload();
    }
    setApiKey('');

    if (runTest && agent.testAssistantApi) {
      const tested = await agent.testAssistantApi();
      setTestResult(tested);
      toast(tested.message);
    } else {
      toast(`已保存助手 API（${trimmedModel}）`);
    }
    return true;
  };

  const handleSave = (runTest: boolean): void => {
    if (busy) return;
    setError('');
    setBusy(true);
    void persist(runTest)
      .then((ok) => {
        if (ok && !runTest) onClose();
      })
      .catch((reason: unknown) => setError(describeIpcError(reason)))
      .finally(() => setBusy(false));
  };

  const ollamaModels = ollamaView?.models ?? [];

  return (
    <Dialog
      title="添加 / 配置 API"
      lead="填写地址与模型后将自动识别归类，保存即可在上方「能力渠道」检索并切换。"
      busy={busy}
      onClose={onClose}
      backdropClass="api-dlg"
      dataOdId="api-dialog-unified"
      footer={
        <>
          <span className="left">
            <span className="wf-cli-badge on" data-od-id="ua-kind-badge">
              {classification.confidence === 'high' && !userLockedKind
                ? `自动识别：${TARGET_KIND_LABELS.find((k) => k.id === kind)?.label ?? kind}`
                : `归类为：${TARGET_KIND_LABELS.find((k) => k.id === kind)?.label ?? kind}`}
            </span>
          </span>
          <button type="button" className="btn btn-secondary sm" disabled={busy} onClick={onClose}>
            取消
          </button>
          {(kind === 'assistant' || kind === 'prompt' || kind === 'video') && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="ua-test"
              disabled={busy}
              onClick={() => handleSave(true)}
            >
              {busy ? '处理中…' : '保存并测试'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="ua-save"
            disabled={busy}
            onClick={() => handleSave(false)}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <div className="wf-ua-block">
        <div className="wf-ua-row-label">能力分类（按模型自动识别，可手动调整）</div>
        <div className="wf-preset-pills" role="group" aria-label="API 能力分类">
          {TARGET_KIND_LABELS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`btn sm ${kind === item.id ? 'btn-primary' : 'btn-secondary'}`}
              data-od-id={`ua-kind-${item.id}`}
              disabled={busy}
              onClick={() => {
                setKind(item.id);
                setUserLockedKind(true);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <small className="wf-ua-hint">{classification.reason}</small>
      </div>

      <div className="wf-ua-block">
        <div className="wf-ua-row-label">接口平台预设</div>
        <div className="wf-preset-pills" role="group" aria-label="接口平台预设">
          {(Object.entries(API_PLATFORM_PRESETS) as [ApiPlatformPresetId, (typeof API_PLATFORM_PRESETS)[ApiPlatformPresetId]][]).map(
            ([id, info]) => (
              <button
                key={id}
                type="button"
                className={`btn sm ${preset === id ? 'btn-primary' : 'btn-secondary'}`}
                data-od-id={`ua-preset-${id}`}
                disabled={busy}
                onClick={() => handlePresetSelect(id)}
              >
                {info.label}
              </button>
            ),
          )}
        </div>
      </div>

      <div className="wf-api-form-grid">
        {kind === 'video' && (
          <label>
            <span>配置名称</span>
            <input
              id="ua-name"
              aria-label="配置名称"
              value={displayName}
              disabled={busy}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="留空则按平台与模型自动命名"
            />
          </label>
        )}
        <label>
          <span>API 地址</span>
          <input
            id="ua-base"
            aria-label="统一 API 地址"
            value={baseUrl}
            disabled={busy}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder={API_PLATFORM_PRESETS[preset].baseUrl}
          />
        </label>
        <label>
          <span>模型名称</span>
          <input
            id="ua-model"
            aria-label="统一 API 模型名称"
            value={model}
            disabled={busy}
            onChange={(event) => handleModelChange(event.target.value)}
            placeholder={API_PLATFORM_PRESETS[preset].modelHint}
          />
        </label>
        <label>
          <span>API Key</span>
          <input
            id="ua-key"
            aria-label="统一 API Key"
            type="password"
            autoComplete="new-password"
            value={apiKey}
            disabled={busy}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={
              hasSavedKey
                ? '已保存密钥；留空保持不变'
                : localEndpoint
                  ? '本机 Ollama / 本地服务可留空'
                  : '粘贴 API Key'
            }
          />
        </label>
      </div>

      {(preset === 'ollama' || isLocalAddress(baseUrl)) && ollamaModels.length > 0 && (
        <div className="wf-ua-block">
          <div className="wf-ua-row-label">本机已安装的 Ollama 模型（点击选用）</div>
          <div className="wf-preset-pills">
            {ollamaModels.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`btn sm ${model === item.id ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => handleModelChange(item.id)}
              >
                {item.label || item.id}
              </button>
            ))}
          </div>
        </div>
      )}

      {kind === 'assistant' && apiSettings && (
        <label className="wf-mcp-tool-check" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            checked={syncPrompt}
            disabled={busy}
            onChange={(event) => setSyncPrompt(event.target.checked)}
          />
          <span>同时同步保存为提示词 API</span>
        </label>
      )}

      {error && (
        <p className="wf-cli-feedback bad" role="alert" style={{ marginTop: 10 }}>
          {error}
        </p>
      )}
      {testResult && (
        <p
          className={`wf-cli-feedback ${testResult.ok ? 'ok' : 'bad'}`}
          role="status"
          style={{ marginTop: 10 }}
        >
          {testResult.status ? `${testResult.status} · ` : ''}
          {testResult.message}
        </p>
      )}
    </Dialog>
  );
}
