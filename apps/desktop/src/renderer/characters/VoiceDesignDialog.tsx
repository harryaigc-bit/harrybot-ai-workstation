import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  CharacterVoiceIdentity,
  VoiceAgeGroup,
  VoiceDesignPreviewCandidateDto,
  VoiceLockCharacterSeedResult,
} from '../../shared/agent';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import './voice-design.css';

export interface VoiceDesignDialogProps {
  readonly projectId: string;
  readonly characterId: string;
  readonly characterName?: string;
  readonly stateId?: string;
  readonly workId?: string;
  readonly initialVoiceIdentity?: CharacterVoiceIdentity | null;
  readonly initialProfilePrompt?: string;
  readonly initialGender?: 'male' | 'female';
  readonly initialAgeGroup?: VoiceAgeGroup;
  readonly initialSampleLine?: string;
  readonly initialAudioAssetId?: string | null;
  readonly onLocked?: (result: VoiceLockCharacterSeedResult) => void;
  readonly onClose: () => void;
}

interface AudioAssetChoice {
  readonly assetId: string;
  readonly name: string;
}

const DEFAULT_SAMPLE_LINE = '“雾港的船今晚出不去，账本交出来，我留你一条生路。”';

const AGE_OPTIONS: readonly { readonly id: VoiceAgeGroup; readonly label: string }[] = [
  { id: 'child', label: '幼童' },
  { id: 'teen', label: '少年' },
  { id: 'young', label: '青年' },
  { id: 'middle', label: '中年' },
  { id: 'elder', label: '老年' },
];

const TIMBRE_MODIFIERS: readonly { readonly label: string; readonly token: string }[] = [
  { label: '+ 沙哑烟嗓', token: '略带沙哑烟嗓颗粒' },
  { label: '+ 清冷疏离', token: '清冷疏离有克制感' },
  { label: '+ 温润醇厚', token: '温润醇厚有包裹感' },
  { label: '+ 阴鸷低语', token: '阴鸷低语带压迫感' },
];

export function VoiceDesignDialog({
  projectId,
  characterId,
  characterName,
  stateId,
  workId,
  initialVoiceIdentity = null,
  initialProfilePrompt = '',
  initialGender,
  initialAgeGroup = 'young',
  initialSampleLine = '',
  initialAudioAssetId = null,
  onLocked,
  onClose,
}: VoiceDesignDialogProps): React.ReactElement {
  const feedback = useOptionalFeedback();
  const toast = feedback?.toast ?? (() => {});
  const agent = window.hairuiboAgent;
  const api = window.hairuiboAPI;

  const [mode, setMode] = useState<'ai_design' | 'uploaded_seed'>(
    initialVoiceIdentity?.provider === 'uploaded_seed' ? 'uploaded_seed' : 'ai_design',
  );
  const [gender, setGender] = useState<'male' | 'female'>(
    initialVoiceIdentity?.voiceGender ?? initialGender ?? 'male',
  );
  const [ageGroup, setAgeGroup] = useState<VoiceAgeGroup>(
    (initialVoiceIdentity?.ageGroup as VoiceAgeGroup | undefined) ?? initialAgeGroup,
  );
  const [designPrompt, setDesignPrompt] = useState(
    initialVoiceIdentity?.designPrompt ||
      initialProfilePrompt ||
      '沉稳有磁性的电影质感人声，吐字清晰克制，带真实呼吸感',
  );
  const [sampleLine, setSampleLine] = useState(
    initialVoiceIdentity?.sampleLine || initialSampleLine.trim() || DEFAULT_SAMPLE_LINE,
  );

  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<readonly VoiceDesignPreviewCandidateDto[]>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string>('');
  const [playingId, setPlayingId] = useState<string | null>(null);

  const [audioChoices, setAudioChoices] = useState<readonly AudioAssetChoice[]>([]);
  const [uploadedAudioAssetId, setUploadedAudioAssetId] = useState<string>(
    initialAudioAssetId || initialVoiceIdentity?.seedAudioAssetId || '',
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const stopPlayback = (): void => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch {
        // ignore audio cleanup error
      }
      audioRef.current = null;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busyRef.current) {
        event.stopPropagation();
        stopPlayback();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      stopPlayback();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    if (typeof api?.listAssets !== 'function') return undefined;
    void (async () => {
      try {
        const res = await api.listAssets({
          projectId,
          filter: { type: 'AUDIO', lifecycleState: 'ACTIVE' },
          limit: 80,
        });
        if (!alive) return;
        setAudioChoices(res.assets.map((item) => ({ assetId: item.assetId, name: item.name })));
      } catch {
        // Optional helper list
      }
    })();
    return () => {
      alive = false;
    };
  }, [api, projectId]);

  const toggleModifier = (token: string): void => {
    setDesignPrompt((prev) => {
      const trimmed = prev.trim();
      if (trimmed.includes(token)) {
        return trimmed
          .replace(new RegExp(`[，、；;\\s]*${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'), '')
          .replace(/^[，、；;\s]+/, '')
          .trim();
      }
      return trimmed ? `${trimmed}，${token}` : token;
    });
  };

  const togglePlayCandidate = (cand: VoiceDesignPreviewCandidateDto): void => {
    if (playingId === cand.candidateId) {
      stopPlayback();
      return;
    }
    stopPlayback();
    try {
      const el = new Audio(`data:${cand.mimeType};base64,${cand.audioBase64}`);
      audioRef.current = el;
      setPlayingId(cand.candidateId);
      el.onended = () => setPlayingId((cur) => (cur === cand.candidateId ? null : cur));
      el.onerror = () => setPlayingId((cur) => (cur === cand.candidateId ? null : cur));
      void el.play().catch(() => setPlayingId(null));
    } catch {
      setPlayingId(null);
    }
  };

  const handleGenerateCandidates = async (): Promise<void> => {
    if (!agent?.voiceDesignPreview || busy) return;
    if (!designPrompt.trim()) {
      setError('请先填写专属音色描述（如音色质感、年龄与说话方式）。');
      return;
    }
    stopPlayback();
    setBusy(true);
    setError(null);
    try {
      const res = await agent.voiceDesignPreview({
        projectId,
        characterId,
        ...(stateId ? { stateId } : {}),
        gender,
        ageGroup,
        designPrompt: designPrompt.trim(),
        sampleLine: sampleLine.trim() || DEFAULT_SAMPLE_LINE,
      });
      setPreviewToken(res.previewToken);
      setCandidates(res.candidates);
      setSelectedCandidateId(res.candidates[0]?.candidateId ?? '');
      toast('已生成 3 组试听候选，试听对比后锁定为角色专属声纹。');
    } catch (err) {
      setError(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAudio = async (): Promise<void> => {
    if (typeof api?.importAsset !== 'function' || busy) return;
    setBusy(true);
    setError(null);
    try {
      let imported = await api.importAsset({ projectId });
      if (imported.status === 'DUPLICATE_DECISION_REQUIRED') {
        imported = await api.importAsset({
          projectId,
          stagingId: imported.stagingId,
          duplicateDecision: 'KEEP_BOTH',
        });
      }
      if (imported.status === 'CANCELLED' || imported.status === 'DUPLICATE_DECISION_REQUIRED') {
        return;
      }
      setUploadedAudioAssetId(imported.assetId);
      setAudioChoices((prev) => {
        if (prev.some((entry) => entry.assetId === imported.assetId)) return prev;
        return [{ assetId: imported.assetId, name: `新导入样本 (${imported.assetId.slice(-6)})` }, ...prev];
      });
      toast('已导入参考音频，锁定后将自动裁切静音并测算真实 F0 生成声纹卡。');
    } catch (err) {
      setError(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLockSeed = async (): Promise<void> => {
    if (!agent?.voiceLockCharacterSeed || busy) return;
    if (mode === 'ai_design' && (!previewToken || !selectedCandidateId)) {
      setError('请先生成并选中一组候选音色，再锁定为角色声纹与音色参考。');
      return;
    }
    if (mode === 'uploaded_seed' && !uploadedAudioAssetId.trim()) {
      setError('请先上传或选择一段 5～15 秒干净人声参考样本。');
      return;
    }
    stopPlayback();
    setBusy(true);
    setError(null);
    try {
      const locked = await agent.voiceLockCharacterSeed({
        projectId,
        characterId,
        ...(stateId ? { stateId } : {}),
        ...(workId ? { workId } : {}),
        ...(mode === 'ai_design'
          ? {
              previewToken: previewToken ?? undefined,
              candidateId: selectedCandidateId,
            }
          : {
              uploadedAudioAssetId: uploadedAudioAssetId.trim(),
            }),
        designPrompt: designPrompt.trim(),
        sampleLine: sampleLine.trim() || DEFAULT_SAMPLE_LINE,
        gender,
        ageGroup,
      });
      onLocked?.(locked);
      toast(
        characterName
          ? `已锁定「${characterName}」专属声纹与音色参考，并同步至声音库。`
          : '已锁定角色专属声纹与音色参考。',
      );
      onClose();
    } catch (err) {
      setError(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const hasPlaceholderCandidate = candidates.some((c) => c.isPlaceholder);
  const canLock =
    mode === 'ai_design'
      ? Boolean(previewToken && selectedCandidateId)
      : Boolean(uploadedAudioAssetId.trim());

  const modal = (
    <div
      className="voice-design-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="设计角色专属音色"
      data-od-id="voice-design-workshop-dialog"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          stopPlayback();
          onClose();
        }
      }}
    >
      <div className="voice-design-modal" data-od-id="voice-design-dialog">
        <div className="voice-design-head">
          <h3>{characterName ? `设计角色专属音色 · ${characterName}` : '设计角色专属音色'}</h3>
          <button
            type="button"
            className="voice-design-close"
            aria-label="关闭"
            disabled={busy}
            onClick={() => {
              stopPlayback();
              onClose();
            }}
          >
            ×
          </button>
        </div>

        <div className="voice-design-body">
          <div className="voice-seg-tabs" role="tablist" aria-label="音色获取方式">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'ai_design'}
              className={`voice-seg-tab${mode === 'ai_design' ? ' is-active' : ''}`}
              data-od-id="voice-workshop-tab-ai"
              disabled={busy}
              onClick={() => setMode('ai_design')}
            >
              AI 按人设捏音色
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'uploaded_seed'}
              className={`voice-seg-tab${mode === 'uploaded_seed' ? ' is-active' : ''}`}
              data-od-id="voice-workshop-tab-upload"
              disabled={busy}
              onClick={() => setMode('uploaded_seed')}
            >
              导入参考音频
            </button>
          </div>

          {mode === 'ai_design' ? (
            <>
              <div className="voice-field-group">
                <span className="voice-field-label">1. 基础声学锚点</span>
                <div className="voice-anchor-bar">
                  <div className="voice-pill-group" role="group" aria-label="性别">
                    {(
                      [
                        { id: 'male', label: '男' },
                        { id: 'female', label: '女' },
                      ] as const
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        className={`voice-pill-btn${gender === g.id ? ' is-active' : ''}`}
                        aria-pressed={gender === g.id}
                        disabled={busy}
                        onClick={() => setGender(g.id)}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>

                  <div className="voice-pill-group" role="group" aria-label="年龄段">
                    {AGE_OPTIONS.map((age) => (
                      <button
                        key={age.id}
                        type="button"
                        className={`voice-pill-btn${ageGroup === age.id ? ' is-active' : ''}`}
                        aria-pressed={ageGroup === age.id}
                        disabled={busy}
                        onClick={() => setAgeGroup(age.id)}
                      >
                        {age.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="voice-field-group">
                <span className="voice-field-label">2. 专属音色描述</span>
                <textarea
                  className="voice-textarea"
                  rows={2}
                  value={designPrompt}
                  onChange={(e) => setDesignPrompt(e.target.value)}
                  placeholder="例如：中年男性，嗓音低沉略带颗粒烟嗓，语速偏慢、吐字冷硬克制"
                  disabled={busy}
                />
                <div className="voice-chip-row">
                  {TIMBRE_MODIFIERS.map((mod) => {
                    const active = designPrompt.includes(mod.token);
                    return (
                      <button
                        key={mod.token}
                        type="button"
                        className={`voice-modifier-chip${active ? ' is-active' : ''}`}
                        disabled={busy}
                        onClick={() => toggleModifier(mod.token)}
                      >
                        {mod.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="voice-field-group">
                <span className="voice-field-label">3. 试音台词（建议 20～35 字）</span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }}>
                  <input
                    type="text"
                    className="voice-input"
                    value={sampleLine}
                    onChange={(e) => setSampleLine(e.target.value)}
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="voice-outline-btn"
                    data-od-id="voice-workshop-preview-btn"
                    disabled={busy || !agent?.voiceDesignPreview}
                    onClick={() => void handleGenerateCandidates()}
                  >
                    <Icon name="audio" size={14} />
                    {busy ? '生成中…' : '生成 3 组候选音色'}
                  </button>
                </div>
              </div>

              {hasPlaceholderCandidate && (
                <div className="voice-placeholder-banner" data-od-id="voice-placeholder-banner">
                  基础朗读占位 · 建议在「总设置 → API 管理 → 角色音色设计引擎」配置 MiniMax / 火山 / 本地 CosyVoice 2 生成专属声纹。
                </div>
              )}

              {candidates.length > 0 && (
                <div className="voice-candidates-list" data-od-id="voice-workshop-candidates">
                  {candidates.map((cand) => {
                    const selected = cand.candidateId === selectedCandidateId;
                    const playing = playingId === cand.candidateId;
                    return (
                      <div
                        key={cand.candidateId}
                        role="button"
                        tabIndex={0}
                        className={`voice-candidate-row${selected ? ' is-selected' : ''}`}
                        onClick={() => setSelectedCandidateId(cand.candidateId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedCandidateId(cand.candidateId);
                          }
                        }}
                      >
                        <div className="voice-candidate-main">
                          <span className="voice-radio-dot" aria-hidden="true" />
                          <span className="voice-candidate-label">{cand.label}</span>
                          <span className="voice-candidate-meta">
                            (F0 {Math.round(cand.baseFreqHz)}Hz)
                          </span>
                        </div>
                        <button
                          type="button"
                          className="voice-audition-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCandidateId(cand.candidateId);
                            togglePlayCandidate(cand);
                          }}
                        >
                          {playing ? '❚❚ 暂停' : '▶ 试听'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="voice-field-group" style={{ gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="voice-outline-btn"
                  disabled={busy || typeof api?.importAsset !== 'function'}
                  onClick={() => void handleUploadAudio()}
                >
                  <Icon name="upload" size={14} />
                  上传 5～15 秒干净人声样本 (.wav / .mp3 / .m4a)
                </button>
              </div>
              {audioChoices.length > 0 && (
                <label className="voice-field-group">
                  <span className="voice-field-label">或从当前项目音频素材中选择</span>
                  <select
                    className="voice-input"
                    value={uploadedAudioAssetId}
                    disabled={busy}
                    onChange={(e) => setUploadedAudioAssetId(e.target.value)}
                  >
                    <option value="">请选择项目内已有音频资产…</option>
                    {audioChoices.map((item) => (
                      <option key={item.assetId} value={item.assetId}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div style={{ fontSize: 12, color: '#6e6e73', lineHeight: 1.5 }}>
                系统将自动裁切首尾静音并归一化响度、测算真实基频 F0，并绘制配套声纹频谱卡存入声音库。
              </div>
            </div>
          )}

          {error && (
            <div className="pstate bad" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="voice-design-foot">
          <button
            type="button"
            className="voice-outline-btn"
            disabled={busy}
            onClick={() => {
              stopPlayback();
              onClose();
            }}
          >
            取消
          </button>
          <button
            type="button"
            className="voice-charcoal-btn"
            data-od-id="voice-workshop-lock-btn"
            disabled={busy || !canLock || !agent?.voiceLockCharacterSeed}
            onClick={() => void handleLockSeed()}
          >
            <Icon name="check" size={14} />
            {busy ? '锁定写入中…' : '锁定为角色声纹与音色参考'}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
