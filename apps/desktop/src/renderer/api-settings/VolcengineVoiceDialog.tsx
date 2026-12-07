import { useState } from 'react';
import type {
  AgentStatus,
  CloudVoiceDesignKind,
  OpenSourceVoiceApiMode,
  OpenSourceVoiceEngineKind,
} from '../../shared/agent';
import { Dialog } from '../shell/Dialog';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';

type EngineTab = 'cloud_design' | 'volcengine' | 'opensource';

const CLOUD_DEFAULT_ENDPOINTS: Readonly<Record<CloudVoiceDesignKind, string>> = {
  minimax_voice_design: 'https://api.minimaxi.com/v1/voice_design',
  elevenlabs_voice_design: 'https://api.elevenlabs.io/v1/text-to-voice/create-previews',
  openai_audio_cloud: 'https://api.openai.com/v1/audio/speech',
};

export function VolcengineVoiceDialog({
  agentStatus,
  onAgentStatus,
  onClose,
}: {
  readonly agentStatus: AgentStatus | null;
  readonly onAgentStatus: (status: AgentStatus) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const feedback = useOptionalFeedback();
  const toast = feedback?.toast ?? (() => {});
  const agent = window.hairuiboAgent;

  const savedCloud = agentStatus?.voiceEngine?.cloudVoiceDesign;
  const savedVolc = agentStatus?.voiceEngine?.volcengine;
  const savedOs = agentStatus?.voiceEngine?.openSource;

  const [tab, setTab] = useState<EngineTab>(
    savedVolc?.configured && !savedCloud?.configured
      ? 'volcengine'
      : savedOs?.enabled && !savedCloud?.configured
        ? 'opensource'
        : 'cloud_design',
  );

  // Cloud Voice Design state (MiniMax / ElevenLabs / OpenAI Audio)
  const [cloudEnabled, setCloudEnabled] = useState(savedCloud?.enabled ?? true);
  const [cloudKind, setCloudKind] = useState<CloudVoiceDesignKind>(
    savedCloud?.providerKind ?? 'minimax_voice_design',
  );
  const [cloudApiKey, setCloudApiKey] = useState('');
  const [cloudGroupId, setCloudGroupId] = useState(savedCloud?.groupId ?? '');
  const [cloudEndpoint, setCloudEndpoint] = useState(
    savedCloud?.endpoint || CLOUD_DEFAULT_ENDPOINTS[savedCloud?.providerKind ?? 'minimax_voice_design'],
  );
  const [cloudModel, setCloudModel] = useState(savedCloud?.model ?? '');

  // Volcengine Seed-TTS state
  const [volcEnabled, setVolcEnabled] = useState(savedVolc?.enabled ?? false);
  const [appId, setAppId] = useState(savedVolc?.appId ?? '');
  const [accessToken, setAccessToken] = useState('');
  const [cluster, setCluster] = useState(savedVolc?.cluster || 'volcano_tts');
  const [resourceId, setResourceId] = useState(savedVolc?.resourceId || 'volc.service_type.10029');
  const [endpoint, setEndpoint] = useState(
    savedVolc?.endpoint || 'https://openspeech.bytedance.com/api/v1/tts',
  );
  const [iclSpeakerId, setIclSpeakerId] = useState(savedVolc?.iclSpeakerId ?? '');

  // OpenSource zero-shot local state (CosyVoice 2 / IndexTTS / F5)
  const [osEnabled, setOsEnabled] = useState(savedOs?.enabled ?? false);
  const [osEngine, setOsEngine] = useState<OpenSourceVoiceEngineKind>(savedOs?.engine ?? 'cosyvoice2');
  const [osApiMode, setOsApiMode] = useState<OpenSourceVoiceApiMode>(savedOs?.apiMode ?? 'cosyvoice');
  const [osBaseUrl, setOsBaseUrl] = useState(savedOs?.baseUrl || 'http://127.0.0.1:50000');

  const [busy, setBusy] = useState(false);
  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buildPayload = (forceEnableCurrentTab = false) => ({
    cloudVoiceDesign: {
      enabled: forceEnableCurrentTab && tab === 'cloud_design' ? true : cloudEnabled,
      providerKind: cloudKind,
      ...(cloudApiKey.trim() ? { apiKey: cloudApiKey.trim() } : {}),
      ...(cloudGroupId.trim() ? { groupId: cloudGroupId.trim() } : {}),
      endpoint: cloudEndpoint.trim() || CLOUD_DEFAULT_ENDPOINTS[cloudKind],
      ...(cloudModel.trim() ? { model: cloudModel.trim() } : {}),
    },
    ...(appId.trim() || savedVolc?.configured || volcEnabled
      ? {
          volcengine: {
            enabled: forceEnableCurrentTab && tab === 'volcengine' ? true : volcEnabled,
            appId: appId.trim(),
            ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
            cluster: cluster.trim() || 'volcano_tts',
            resourceId: resourceId.trim() || 'volc.service_type.10029',
            endpoint: endpoint.trim() || 'https://openspeech.bytedance.com/api/v1/tts',
            iclSpeakerId: iclSpeakerId.trim(),
          },
        }
      : {}),
    openSource: {
      enabled: forceEnableCurrentTab && tab === 'opensource' ? true : osEnabled,
      engine: osEngine,
      baseUrl: osBaseUrl.trim() || 'http://127.0.0.1:50000',
      apiMode: osApiMode,
    },
  });

  const handleSave = async (): Promise<void> => {
    if (!agent?.saveVoiceEngine || busy) return;
    if (tab === 'cloud_design' && cloudEnabled && !savedCloud?.configured && !cloudApiKey.trim()) {
      setError('首次启用云端音色设计引擎请填写 API Key。');
      return;
    }
    if (tab === 'volcengine' && volcEnabled) {
      if (!appId.trim()) {
        setError('请填写火山引擎语音服务的 AppID。');
        return;
      }
      if (!savedVolc?.configured && !accessToken.trim()) {
        setError('首次启用火山语音请填写 Access Token。');
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      const next = await agent.saveVoiceEngine(buildPayload(false));
      onAgentStatus(next);
      toast('已保存角色音色设计引擎配置。');
      onClose();
    } catch (err) {
      setError(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (): Promise<void> => {
    if (!agent?.saveVoiceEngine || !agent.testVoiceEngine || busy) return;
    setBusy(true);
    setError(null);
    setTestNotice(null);
    try {
      const savedNext = await agent.saveVoiceEngine(buildPayload(true));
      onAgentStatus(savedNext);
      const res = await agent.testVoiceEngine(tab);
      setTestNotice(res.message);
      if (!res.ok) setError(res.message);
    } catch (err) {
      setError(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="配置角色音色设计引擎"
      lead="为角色库提供基于人设描述的 AI 捏声能力，生成独一无二、可用于电影参考音的纯净声纹样本。"
      busy={busy}
      onClose={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || !agent?.testVoiceEngine}
            onClick={() => void handleTest()}
          >
            {busy ? '测试中…' : '保存并测试连通性'}
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-od-id="volcengine-voice-save"
              disabled={busy}
              onClick={() => void handleSave()}
            >
              保存配置
            </button>
          </div>
        </div>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <div
          role="tablist"
          aria-label="音色引擎通道"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 4,
            padding: 3,
            borderRadius: 999,
            background: '#f2f2f5',
          }}
        >
          {(
            [
              { id: 'cloud_design', label: 'MiniMax / 云端捏声' },
              { id: 'volcengine', label: '字节火山（豆包）' },
              { id: 'opensource', label: '本地开源 CosyVoice 2' },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={busy}
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                  setTestNotice(null);
                }}
                style={{
                  border: 0,
                  borderRadius: 999,
                  padding: '6px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: active ? '#1d1d1f' : 'transparent',
                  color: active ? '#ffffff' : '#6e6e73',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {tab === 'cloud_design' && (
          <div style={{ display: 'grid', gap: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={cloudEnabled}
                onChange={(e) => setCloudEnabled(e.target.checked)}
              />
              <span>启用云端 AI 音色设计（首选推荐 · 一次凭空捏出 3 条专属角色候选干音）</span>
            </label>

            <div className="field">
              <label htmlFor="cloud-voice-kind">音色设计服务商</label>
              <select
                id="cloud-voice-kind"
                className="input"
                value={cloudKind}
                onChange={(e) => {
                  const next = e.target.value as CloudVoiceDesignKind;
                  setCloudKind(next);
                  setCloudEndpoint(CLOUD_DEFAULT_ENDPOINTS[next]);
                }}
              >
                <option value="minimax_voice_design">MiniMax Voice Design（推荐，支持中文捏声 + voice_id）</option>
                <option value="elevenlabs_voice_design">ElevenLabs Voice Design</option>
                <option value="openai_audio_cloud">OpenAI 兼容语音（gpt-4o-mini-tts 指令声线）</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="cloud-voice-key">
                API Key{savedCloud?.configured ? '（已安全保存，留空则保留原密钥）' : ''}
              </label>
              <input
                id="cloud-voice-key"
                className="input"
                type="password"
                autoComplete="off"
                placeholder={savedCloud?.configured ? '••••••••（留空保持不变）' : '填写对应平台 API Key'}
                value={cloudApiKey}
                onChange={(e) => setCloudApiKey(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="cloud-voice-endpoint">接口地址 (Endpoint)</label>
              <input
                id="cloud-voice-endpoint"
                className="input"
                value={cloudEndpoint}
                onChange={(e) => setCloudEndpoint(e.target.value)}
              />
              {cloudKind === 'minimax_voice_design' && (
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    onClick={() => setCloudEndpoint('https://api.minimaxi.com/v1/voice_design')}
                  >
                    国内节点 (minimaxi.com)
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    onClick={() => setCloudEndpoint('https://api.minimax.io/v1/voice_design')}
                  >
                    国际节点 (minimax.io)
                  </button>
                </div>
              )}
            </div>

            {cloudKind === 'minimax_voice_design' && (
              <div className="field">
                <label htmlFor="cloud-voice-group">Group ID（部分旧版 MiniMax 密钥需要，新版留空即可）</label>
                <input
                  id="cloud-voice-group"
                  className="input"
                  placeholder="可选"
                  value={cloudGroupId}
                  onChange={(e) => setCloudGroupId(e.target.value)}
                />
              </div>
            )}

            {cloudKind === 'openai_audio_cloud' && (
              <div className="field">
                <label htmlFor="cloud-voice-model">模型名称</label>
                <input
                  id="cloud-voice-model"
                  className="input"
                  placeholder="gpt-4o-mini-tts"
                  value={cloudModel}
                  onChange={(e) => setCloudModel(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        {tab === 'volcengine' && (
          <div style={{ display: 'grid', gap: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={volcEnabled}
                onChange={(e) => setVolcEnabled(e.target.checked)}
              />
              <span>启用字节跳动火山引擎豆包语音</span>
            </label>

            <div className="field">
              <label htmlFor="volc-appid">AppID</label>
              <input
                id="volc-appid"
                className="input"
                placeholder="例如 1234567890"
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="volc-token">
                Access Token{savedVolc?.configured ? '（已安全保存，留空则保留原密钥）' : ''}
              </label>
              <input
                id="volc-token"
                className="input"
                type="password"
                autoComplete="off"
                placeholder={savedVolc?.configured ? '••••••••（留空保持不变）' : '填写火山引擎 Access Token'}
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="field">
                <label htmlFor="volc-cluster">Cluster</label>
                <input
                  id="volc-cluster"
                  className="input"
                  placeholder="volcano_tts"
                  value={cluster}
                  onChange={(e) => setCluster(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="volc-resource">Resource ID</label>
                <input
                  id="volc-resource"
                  className="input"
                  placeholder="volc.service_type.10029"
                  value={resourceId}
                  onChange={(e) => setResourceId(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="volc-icl">默认 ICL 复刻 Speaker ID（可选）</label>
              <input
                id="volc-icl"
                className="input"
                placeholder="例如 S_xxxxxxxx"
                value={iclSpeakerId}
                onChange={(e) => setIclSpeakerId(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="volc-endpoint">语音合成接口地址</label>
              <input
                id="volc-endpoint"
                className="input"
                placeholder="https://openspeech.bytedance.com/api/v1/tts"
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
              />
            </div>
          </div>
        )}

        {tab === 'opensource' && (
          <div style={{ display: 'grid', gap: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={osEnabled}
                onChange={(e) => setOsEnabled(e.target.checked)}
              />
              <span>启用本地 / Colab 开源捏声与零样本克隆引擎（免费离线）</span>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="field">
                <label htmlFor="os-voice-engine">开源引擎</label>
                <select
                  id="os-voice-engine"
                  className="input"
                  value={osEngine}
                  onChange={(e) => setOsEngine(e.target.value as OpenSourceVoiceEngineKind)}
                >
                  <option value="cosyvoice2">CosyVoice 2-0.5B Instruct</option>
                  <option value="indextts">IndexTTS 1.5</option>
                  <option value="f5tts">F5-TTS</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="os-voice-mode">接口协议</label>
                <select
                  id="os-voice-mode"
                  className="input"
                  value={osApiMode}
                  onChange={(e) => setOsApiMode(e.target.value as OpenSourceVoiceApiMode)}
                >
                  <option value="cosyvoice">CosyVoice Instruct2 HTTP</option>
                  <option value="openai_audio">OpenAI Audio 兼容</option>
                  <option value="comfyui">ComfyUI 音频节点</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="os-voice-url">本地 / Colab 服务地址</label>
              <input
                id="os-voice-url"
                className="input"
                placeholder="http://127.0.0.1:50000"
                value={osBaseUrl}
                onChange={(e) => setOsBaseUrl(e.target.value)}
              />
            </div>
          </div>
        )}

        {testNotice && !error && (
          <div className="pstate ok" role="status">
            {testNotice}
          </div>
        )}
        {error && (
          <div className="pstate bad" role="alert">
            {error}
          </div>
        )}
      </div>
    </Dialog>
  );
}
