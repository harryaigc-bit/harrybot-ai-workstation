import { useCallback, useEffect, useState } from 'react';
import type {
  FilmProductionApi,
  InspectSceneDialogueResponse,
  SceneDialogueLineStatusDto,
} from '@hairuibo/ipc-contracts';
import { readMedia } from '../../characters/AssetMedia';
import { VoiceDesignWorkshopDialog } from '../../characters/VoiceDesignWorkshopDialog';
import { SceneDpLockCard } from '../../shared/SceneDpLockCard';
import { useOptionalFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';

interface MoodPreset {
  readonly id: string;
  readonly label: string;
  readonly keyLightDirection: string;
  readonly contrastRatio: string;
  readonly colorTempKelvin: number;
  readonly lutPresetId: string;
  readonly colorPaletteNotes: string;
  readonly defaultFocalMm: number;
  readonly dofStyle: 'SHALLOW' | 'MEDIUM' | 'DEEP';
}

const MOOD_PRESETS: readonly MoodPreset[] = [
  {
    id: 'noir-realism',
    label: '电影冷峻写实',
    keyLightDirection: '侧逆冷光 45°',
    contrastRatio: '1:4',
    colorTempKelvin: 4800,
    lutPresetId: 'teal-orange-noir',
    colorPaletteNotes: '冷青阴影与皮肤自然暖调对比，克制真实质感',
    defaultFocalMm: 35,
    dofStyle: 'SHALLOW',
  },
  {
    id: 'warm-film',
    label: '温暖胶片叙事',
    keyLightDirection: '窗户柔顺光',
    contrastRatio: '1:2',
    colorTempKelvin: 3600,
    lutPresetId: 'kodak-2383-warm',
    colorPaletteNotes: '柔和琥珀高光，细腻胶片颗粒与人文氛围',
    defaultFocalMm: 50,
    dofStyle: 'SHALLOW',
  },
  {
    id: 'cyber-suspense',
    label: '赛博霓虹悬疑',
    keyLightDirection: '霓虹轮廓双色光',
    contrastRatio: '1:8',
    colorTempKelvin: 5600,
    lutPresetId: 'cyber-cyan-magenta',
    colorPaletteNotes: '深黑暗部配品红/青蓝霓虹反射，湿润夜景张力',
    defaultFocalMm: 28,
    dofStyle: 'MEDIUM',
  },
  {
    id: 'mono-arthouse',
    label: '黑白文艺高反差',
    keyLightDirection: '硬质顶侧光',
    contrastRatio: '1:8',
    colorTempKelvin: 5500,
    lutPresetId: 'monochrome-silver',
    colorPaletteNotes: '银盐高反差黑白灰阶，突出人物眼神轮廓',
    defaultFocalMm: 50,
    dofStyle: 'DEEP',
  },
];

function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

export interface FilmAudioSetupStepProps {
  readonly projectId: string;
  readonly workId: string;
  readonly sceneId: string;
  readonly readOnly: boolean;
  readonly previousSceneId: string | null;
  readonly onNextStep: (summary: {
    readonly totalDurationMs: number;
    readonly recommendedShotCount: number;
  }) => void;
}

export function FilmAudioSetupStep({
  projectId,
  workId,
  sceneId,
  readOnly,
  previousSceneId,
  onNextStep,
}: FilmAudioSetupStepProps): React.ReactElement {
  const feedback = useOptionalFeedback();
  const [inspection, setInspection] = useState<InspectSceneDialogueResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speechRate, setSpeechRate] = useState<'slow' | 'medium' | 'fast'>('medium');
  const [activeMoodId, setActiveMoodId] = useState<string | null>(null);
  const [showAdvancedDp, setShowAdvancedDp] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [previewUrlByAsset, setPreviewUrlByAsset] = useState<Record<string, string>>({});
  const [workshopTarget, setWorkshopTarget] = useState<SceneDialogueLineStatusDto | null>(null);

  const loadInspection = useCallback(async () => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !workId || !sceneId || typeof filmApi?.inspectSceneDialogue !== 'function') {
      setInspection(null);
      return;
    }
    setLoading(true);
    try {
      const res = await filmApi.inspectSceneDialogue({
        projectId,
        workId,
        divisionId: sceneId,
      });
      setInspection(res);
    } catch (err) {
      setStatusMessage(describeIpcError(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, workId, sceneId]);

  useEffect(() => {
    void loadInspection();
  }, [loadInspection]);

  const handleApplyMoodPreset = async (preset: MoodPreset): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !sceneId || readOnly || typeof filmApi?.upsertDpLock !== 'function') return;
    setBusy(true);
    try {
      await filmApi.upsertDpLock({
        projectId,
        sceneId,
        enabled: true,
        keyLightDirection: preset.keyLightDirection,
        contrastRatio: preset.contrastRatio,
        colorTempKelvin: preset.colorTempKelvin,
        lutPresetId: preset.lutPresetId,
        colorPaletteNotes: preset.colorPaletteNotes,
        defaultFocalMm: preset.defaultFocalMm,
        dofStyle: preset.dofStyle,
        aspectRatio: '21:9',
      });
      setActiveMoodId(preset.id);
      setStatusMessage(`已为本场锁定「${preset.label}」摄影与调色基调。`);
      feedback?.toast(`已应用「${preset.label}」摄影基调`);
    } catch (err) {
      setStatusMessage(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSynthesizeAll = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !workId || !sceneId || readOnly || typeof filmApi?.synthesizeAudioFirst !== 'function') {
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await filmApi.synthesizeAudioFirst({
        projectId,
        workId,
        divisionId: sceneId,
        pauseMs: 350,
        speechRate,
        syncBeatDurations: true,
      });
      await loadInspection();
      setStatusMessage(
        `已完成全部 ${res.lineCount} 句台词配音（总时长 ${(res.totalDialogueDurationMs / 1000).toFixed(1)}s），已写入声音轨 A1。`,
      );
      feedback?.toast('全部台词配音完成，可用于按时长拆镜与后期混音。');
    } catch (err) {
      const msg = describeIpcError(err);
      setStatusMessage(msg);
      feedback?.toast(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleResynthesizeLine = async (line: SceneDialogueLineStatusDto): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (
      !inspection?.cutId ||
      !line.clipId ||
      readOnly ||
      typeof filmApi?.resynthesizeDialogueLine !== 'function'
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await filmApi.resynthesizeDialogueLine({
        projectId,
        workId,
        divisionId: sceneId,
        cutId: inspection.cutId,
        clipId: line.clipId,
        text: line.text,
        emotionInstruction: line.emotionInstruction,
      });
      await loadInspection();
      setStatusMessage(
        `已重配「${line.speakerName}」该句台词（${res.speakerLabel} · ${(res.durationMs / 1000).toFixed(1)}s）。`,
      );
    } catch (err) {
      feedback?.toast(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReplaceLineAudio = async (line: SceneDialogueLineStatusDto): Promise<void> => {
    const api = window.hairuiboAPI;
    const filmApi = getOptionalFilmApi();
    if (
      !inspection?.cutId ||
      !line.clipId ||
      readOnly ||
      typeof api?.importAsset !== 'function' ||
      typeof filmApi?.replaceDialogueLineAsset !== 'function'
    ) {
      return;
    }
    setBusy(true);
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
      const res = await filmApi.replaceDialogueLineAsset({
        projectId,
        workId,
        divisionId: sceneId,
        cutId: inspection.cutId,
        clipId: line.clipId,
        audioAssetId: imported.assetId,
      });
      await loadInspection();
      setStatusMessage(
        `已替换「${line.speakerName}」该句音频为外部导入干声（${(res.durationMs / 1000).toFixed(1)}s）。`,
      );
    } catch (err) {
      feedback?.toast(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadPreview = async (assetId: string): Promise<void> => {
    if (previewUrlByAsset[assetId]) return;
    const api = window.hairuiboAPI;
    try {
      if (api?.portfolio && typeof api.portfolio.MEDIA === 'function') {
        const media = await api.portfolio.MEDIA({
          projectId,
          sessionId: '',
          requestId: crypto.randomUUID(),
          revision: 0,
          assetId,
        });
        const src = media.data.startsWith('data:')
          ? media.data
          : `data:${media.mimeType};base64,${media.data}`;
        setPreviewUrlByAsset((prev) => ({ ...prev, [assetId]: src }));
        return;
      }
      if (typeof api?.getAsset === 'function') {
        const meta = await api.getAsset({ projectId, assetId });
        if (meta.currentVersionId) {
          const blob = await readMedia(projectId, assetId, meta.currentVersionId);
          const url = URL.createObjectURL(blob);
          setPreviewUrlByAsset((prev) => ({ ...prev, [assetId]: url }));
        }
      }
    } catch {
      feedback?.toast('音频试听加载失败');
    }
  };

  const totalSeconds = inspection ? (inspection.totalDurationMs / 1000).toFixed(1) : '0.0';

  return (
    <div className="film-step-panel" data-testid="film-audio-setup-step">
      <div className="film-card">
        <div className="film-card-header">
          <div>
            <strong>1. 一键定本场电影基调（DP Lock 摄影锁）</strong>
            <div className="muted" style={{ fontSize: 12 }}>
              点击预设即可自动锁定本场焦段、光比与 LUT，保证全场景画面统一。
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary sm"
            onClick={() => setShowAdvancedDp((v) => !v)}
          >
            {showAdvancedDp ? '收起详细摄影参数' : '展开高级摄影参数'}
          </button>
        </div>

        <div className="film-mood-chips">
          {MOOD_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`btn sm ${activeMoodId === preset.id ? 'btn-primary' : 'btn-secondary'}`}
              disabled={readOnly || busy}
              onClick={() => void handleApplyMoodPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {showAdvancedDp && (
          <SceneDpLockCard
            projectId={projectId}
            sceneId={sceneId}
            workCategory="MOVIE"
            readOnly={readOnly}
            previousSceneId={previousSceneId}
          />
        )}
      </div>

      <div className="film-card">
        <div className="film-card-header">
          <div>
            <strong>2. 角色声音绑定与台词配音定长（Audio-First）</strong>
            <div className="muted" style={{ fontSize: 12 }}>
              {loading
                ? '正在解析本场对白剧本…'
                : inspection
                  ? `共 ${inspection.lineCount} 句对白 · 当前配音总时长 ${totalSeconds}s · 建议拆镜约 ${inspection.recommendedShotCount} 段`
                  : '等待解析剧本对白'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <select
              aria-label="整体语速"
              value={speechRate}
              disabled={busy || readOnly}
              onChange={(e) => setSpeechRate(e.target.value as 'slow' | 'medium' | 'fast')}
            >
              <option value="slow">整体偏慢（抒情）</option>
              <option value="medium">标准语速</option>
              <option value="fast">整体偏快（紧张）</option>
            </select>
            <button
              type="button"
              className="btn btn-primary sm"
              data-testid="film-synthesize-all-audio-btn"
              disabled={readOnly || busy || !inspection || inspection.lineCount === 0}
              onClick={() => void handleSynthesizeAll()}
            >
              <Icon name="audio" size={14} />
              {busy ? '配音合成中…' : '一键生成全部台词配音'}
            </button>
          </div>
        </div>

        {statusMessage && (
          <div role="status" style={{ fontSize: 12, color: '#93c5fd' }}>
            {statusMessage}
          </div>
        )}

        {inspection && inspection.lines.length === 0 && (
          <div className="muted" style={{ fontSize: 12, padding: '8px 0' }}>
            本场剧本暂无对话块（如为纯动作/空镜场次），可直接点击右下角进入「② 分镜与提示词」。
          </div>
        )}

        {inspection && inspection.lines.length > 0 && (
          <div className="film-dialogue-table" data-testid="film-dialogue-lines">
            {inspection.lines.map((line) => (
              <div key={`${line.blockId}-${line.lineIndex}`} className="film-dialogue-row">
                <div style={{ display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong>{line.speakerName}</strong>
                    {line.emotionInstruction && (
                      <span className="muted">（{line.emotionInstruction}）</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`film-voice-tag${line.hasLockedVoice ? ' is-locked' : ''}`}>
                      {line.hasLockedVoice
                        ? `★ 专属声纹 · ${line.speakerLabel ?? '已锁定'}`
                        : `默认音色 · ${line.speakerLabel ?? '未锁定'}`}
                    </span>
                    {line.characterId && window.hairuiboAgent?.voiceDesignPreview && (
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        disabled={readOnly || busy}
                        onClick={() => setWorkshopTarget(line)}
                      >
                        {line.hasLockedVoice ? '调音' : '设计声纹'}
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ display: 'grid', gap: 6 }}>
                  <div>{line.text}</div>
                  {line.assetId && previewUrlByAsset[line.assetId] && (
                    <audio
                      controls
                      preload="metadata"
                      src={previewUrlByAsset[line.assetId]}
                      style={{ width: '100%', height: 28 }}
                    />
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {line.assetId && (
                    <>
                      <span className="muted">
                        {line.durationMs ? `${(line.durationMs / 1000).toFixed(1)}s` : ''}
                      </span>
                      {!previewUrlByAsset[line.assetId] && (
                        <button
                          type="button"
                          className="btn btn-secondary sm"
                          onClick={() => void handleLoadPreview(line.assetId!)}
                        >
                          试听
                        </button>
                      )}
                    </>
                  )}
                  {line.clipId && inspection.cutId && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        disabled={readOnly || busy}
                        onClick={() => void handleResynthesizeLine(line)}
                      >
                        重配这句
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        disabled={readOnly || busy}
                        onClick={() => void handleReplaceLineAudio(line)}
                      >
                        替换干声
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
          <button
            type="button"
            className="btn btn-primary sm"
            data-testid="film-goto-storyboard-btn"
            onClick={() =>
              onNextStep({
                totalDurationMs: inspection?.totalDurationMs ?? 0,
                recommendedShotCount: inspection?.recommendedShotCount ?? 4,
              })
            }
          >
            下一步：进入分镜与提示词 →
          </button>
        </div>
      </div>

      {workshopTarget?.characterId && (
        <VoiceDesignWorkshopDialog
          projectId={projectId}
          characterId={workshopTarget.characterId}
          characterName={workshopTarget.speakerName}
          workId={workId}
          onLocked={() => {
            void loadInspection();
          }}
          onClose={() => setWorkshopTarget(null)}
        />
      )}
    </div>
  );
}
