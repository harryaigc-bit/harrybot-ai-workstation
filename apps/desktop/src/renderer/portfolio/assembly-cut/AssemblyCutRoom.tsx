import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  splitClipAt,
  suggestArtifactCutaways,
  switchSetupOnClip,
  trimClipEdge,
  type AssemblyClip,
  type AssemblyTrackId,
  type DailiesSeedTake,
} from '@hairuibo/assembly-domain';
import type {
  AssemblyClipDto,
  AssemblyCutDto,
  AssemblyDiPresetDto,
  BuiltinLutDto,
  DailiesTakeDto,
  FfmpegRuntimeStatusDto,
  FilmProductionApi,
  FilmRenderProgressEvent,
  ReplaceAssemblyClipInputDto,
} from '@hairuibo/ipc-contracts';
import { useOptionalFeedback } from '../../shell/FeedbackProvider';
import { describeIpcError } from '../../shell/ipc-error';
import type { PortfolioViewProps } from '../portfolio-view-props';
import { portfolioDisabled } from '../portfolio-view-props';
import { DiLookDrawer } from './DiLookDrawer';
import { SwitchSetupPopover } from './SwitchSetupPopover';
import './assembly-cut.css';

export interface AssemblyCutRoomProps {
  readonly state: PortfolioViewProps['state'];
}

function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

function dtoToDomainClip(dto: AssemblyClipDto): AssemblyClip {
  return {
    id: dto.id,
    trackId: dto.trackId,
    clipOrder: dto.clipOrder,
    sourceTakeId: dto.sourceTakeId,
    assetId: dto.assetId,
    assetVersionId: dto.assetVersionId,
    divisionId: dto.divisionId,
    segmentId: dto.segmentId,
    shotId: dto.shotId,
    label: dto.label,
    timelineStartMs: dto.timelineStartMs,
    sourceInMs: dto.sourceInMs,
    sourceOutMs: dto.sourceOutMs,
    audioInMs: dto.audioInMs,
    audioOutMs: dto.audioOutMs,
    audioUnlinked: dto.audioUnlinked,
    muted: dto.muted,
    volumeDb: dto.volumeDb,
    fadeInMs: dto.fadeInMs,
    fadeOutMs: dto.fadeOutMs,
    transitionIn: dto.transitionIn,
    transitionMs: dto.transitionMs,
    hasAudio: dto.hasAudio,
    metadata: dto.metadata,
  };
}

function domainClipToReplaceDto(clip: AssemblyClip): ReplaceAssemblyClipInputDto {
  return {
    id: clip.id,
    trackId: clip.trackId,
    clipOrder: clip.clipOrder,
    sourceTakeId: clip.sourceTakeId,
    assetId: clip.assetId,
    assetVersionId: clip.assetVersionId,
    divisionId: clip.divisionId,
    segmentId: clip.segmentId,
    shotId: clip.shotId,
    label: clip.label,
    timelineStartMs: clip.timelineStartMs,
    sourceInMs: clip.sourceInMs,
    sourceOutMs: clip.sourceOutMs,
    audioInMs: clip.audioInMs,
    audioOutMs: clip.audioOutMs,
    audioUnlinked: clip.audioUnlinked,
    muted: clip.muted,
    volumeDb: clip.volumeDb,
    fadeInMs: clip.fadeInMs,
    fadeOutMs: clip.fadeOutMs,
    transitionIn: clip.transitionIn,
    transitionMs: clip.transitionMs,
    hasAudio: clip.hasAudio,
    ...(clip.metadata ? { metadata: clip.metadata } : {}),
  };
}

const TRACKS: readonly { readonly id: AssemblyTrackId; readonly label: string }[] = [
  { id: 'V2', label: 'V2 遮盖 / 特写' },
  { id: 'V1', label: 'V1 主画面轨' },
  { id: 'A1', label: 'A1 对白轨' },
  { id: 'A2', label: 'A2 音效 / 配乐' },
];

export function AssemblyCutRoom({ state }: AssemblyCutRoomProps): React.ReactElement {
  const feedback = useOptionalFeedback();
  const projectId = state.project?.projectId ?? '';
  const workId = state.navigation?.workId ?? '';
  const divisionId = state.navigation?.actOrEpisodeId ?? '';
  const readOnly = portfolioDisabled(state);

  const [cuts, setCuts] = useState<readonly AssemblyCutDto[]>([]);
  const [activeCutId, setActiveCutId] = useState<string | null>(null);
  const [activeCut, setActiveCut] = useState<AssemblyCutDto | null>(null);
  const [clips, setClips] = useState<readonly AssemblyClip[]>([]);
  const [takes, setTakes] = useState<readonly DailiesTakeDto[]>([]);
  const [luts, setLuts] = useState<readonly BuiltinLutDto[]>([]);
  const [ffmpegStatus, setFfmpegStatus] = useState<FfmpegRuntimeStatusDto | null>(null);

  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [unlinkMode, setUnlinkMode] = useState(false);
  const [showSwitchPopover, setShowSwitchPopover] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [renderProgress, setRenderProgress] = useState<FilmRenderProgressEvent | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const loadCutDetails = useCallback(
    async (cutId: string): Promise<void> => {
      const filmApi = getOptionalFilmApi();
      if (!projectId || typeof filmApi?.getAssemblyCut !== 'function') return;
      const res = await filmApi.getAssemblyCut({ projectId, cutId });
      if (res.cut) {
        setActiveCut(res.cut);
        setClips(res.clips.map(dtoToDomainClip));
      }
    },
    [projectId],
  );

  const refreshAll = useCallback(async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !workId || typeof filmApi?.listAssemblyCuts !== 'function') return;
    setLoading(true);
    try {
      const [cutsRes, dailiesRes, lutsRes, ffRes] = await Promise.all([
        filmApi.listAssemblyCuts({ projectId, workId }),
        typeof filmApi.listDailies === 'function'
          ? filmApi.listDailies({ projectId, workId })
          : Promise.resolve({ takes: [] }),
        typeof filmApi.listLuts === 'function'
          ? filmApi.listLuts({ projectId })
          : Promise.resolve({ luts: [] }),
        typeof filmApi.getFfmpegStatus === 'function'
          ? filmApi.getFfmpegStatus({ projectId })
          : Promise.resolve({ found: false, source: 'missing' as const }),
      ]);
      setCuts(cutsRes.cuts);
      setTakes(dailiesRes.takes);
      setLuts(lutsRes.luts);
      setFfmpegStatus(ffRes);

      const preferred =
        cutsRes.cuts.find((c) => c.id === activeCutId) ??
        cutsRes.cuts.find((c) => divisionId && c.divisionId === divisionId) ??
        cutsRes.cuts[0] ??
        null;
      if (preferred) {
        setActiveCutId(preferred.id);
        await loadCutDetails(preferred.id);
      } else {
        setActiveCutId(null);
        setActiveCut(null);
        setClips([]);
      }
    } catch (err) {
      feedback?.toast(describeIpcError(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, workId, divisionId, activeCutId, loadCutDetails, feedback]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const filmApi = getOptionalFilmApi();
    if (typeof filmApi?.onRenderProgress !== 'function') return;
    return filmApi.onRenderProgress((evt) => {
      if (activeCut && (evt.renderKey === activeCut.id || evt.renderKey.endsWith(activeCut.id))) {
        setRenderProgress(evt);
      }
    });
  }, [activeCut]);

  const shotsById = useMemo(
    () => new Map((state.production?.state.shots ?? []).map((sh) => [sh.shotId, sh])),
    [state.production?.state.shots],
  );

  const seedTakes: readonly DailiesSeedTake[] = useMemo(
    () =>
      takes.map((t) => {
        const shot = t.shotId ? shotsById.get(t.shotId) : undefined;
        return {
          takeId: t.id,
          assetId: t.assetId,
          assetVersionId: t.assetVersionId,
          divisionId: t.divisionId,
          segmentId: t.segmentId,
          segmentIds: t.segmentIds,
          shotId: t.shotId,
          coverageRole: shot?.coverageRole ?? null,
          cameraSlot: shot?.cameraSlot ?? null,
          label: t.label,
          takeNumber: t.takeNumber,
          isCircleTake: t.isCircleTake,
          durationMs: Math.max(1000, t.durationMs ?? 5000),
          hasAudio: t.hasAudio === true,
          issueMarkers: t.issueMarkers,
        };
      }),
    [takes, shotsById],
  );

  const cutawaySuggestions = useMemo(
    () => suggestArtifactCutaways(clips, seedTakes),
    [clips, seedTakes],
  );

  const persistClips = async (nextClips: readonly AssemblyClip[]): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !activeCut || readOnly || typeof filmApi?.replaceAssemblyClips !== 'function') {
      return;
    }
    setClips(nextClips);
    setBusy(true);
    try {
      const saved = await filmApi.replaceAssemblyClips({
        projectId,
        cutId: activeCut.id,
        clips: nextClips.map(domainClipToReplaceDto),
      });
      setActiveCut(saved.cut);
      setClips(saved.clips.map(dtoToDomainClip));
    } catch (err) {
      feedback?.toast(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCut = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !workId || readOnly || typeof filmApi?.createAssemblyCut !== 'function') return;
    setBusy(true);
    try {
      const res = await filmApi.createAssemblyCut({
        projectId,
        workId,
        divisionId: divisionId || null,
        name: `粗剪序列 ${cuts.length + 1}`,
      });
      setCuts((prev) => [res.cut, ...prev]);
      setActiveCutId(res.cut.id);
      if (typeof filmApi.initAssemblyCutFromDailies === 'function') {
        const inited = await filmApi.initAssemblyCutFromDailies({
          projectId,
          cutId: res.cut.id,
          divisionId: divisionId || null,
        });
        setActiveCut(inited.cut);
        setClips(inited.clips.map(dtoToDomainClip));
      } else {
        setActiveCut(res.cut);
        setClips([]);
      }
      setStatusNotice(`已创建 ${res.cut.aspectRatio} (${res.cut.width}×${res.cut.height}) 粗剪序列`);
    } catch (err) {
      feedback?.toast(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAudioFirst = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (
      !projectId ||
      !workId ||
      !divisionId ||
      readOnly ||
      typeof filmApi?.synthesizeAudioFirst !== 'function'
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await filmApi.synthesizeAudioFirst({
        projectId,
        workId,
        divisionId,
        ...(activeCut ? { cutId: activeCut.id } : {}),
        pauseMs: 350,
        syncBeatDurations: true,
      });
      await loadCutDetails(res.cutId);
      setActiveCutId(res.cutId);
      setStatusNotice(
        `声音先行完成：已合成 ${res.lineCount} 句对白并铺入 A1 轨（总时长 ${(res.totalDialogueDurationMs / 1000).toFixed(1)}s，反推调整 ${res.updatedSegmentCount} 个分段时长）`,
      );
    } catch (err) {
      feedback?.toast(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBladeSplitSelected = (): void => {
    if (!selectedClipId || readOnly) return;
    const target = clips.find((c) => c.id === selectedClipId);
    if (!target) return;
    const midTimelineMs =
      target.timelineStartMs + Math.floor((target.sourceOutMs - target.sourceInMs) / 2);
    try {
      const next = splitClipAt(clips, target.id, midTimelineMs, () => crypto.randomUUID());
      void persistClips(next);
    } catch (err) {
      feedback?.toast(describeIpcError(err));
    }
  };

  const handleTrimSelected = (edge: 'IN' | 'OUT', deltaMs: number): void => {
    if (!selectedClipId || readOnly) return;
    const target = clips.find((c) => c.id === selectedClipId);
    const takeDur =
      target?.sourceTakeId !== null && target?.sourceTakeId !== undefined
        ? seedTakes.find((t) => t.takeId === target.sourceTakeId)?.durationMs
        : undefined;
    const maxSourceDurationMs =
      target && takeDur !== undefined ? Math.max(target.sourceOutMs, takeDur) : undefined;
    const next = trimClipEdge(clips, selectedClipId, {
      edge,
      deltaMs,
      unlinkAudio: unlinkMode,
      maxSourceDurationMs,
    });
    void persistClips(next);
  };

  const handleDiPresetChange = async (nextPreset: AssemblyDiPresetDto): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !activeCut || readOnly || typeof filmApi?.updateAssemblyCut !== 'function') {
      return;
    }
    setActiveCut({ ...activeCut, diPreset: nextPreset });
    try {
      const res = await filmApi.updateAssemblyCut({
        projectId,
        cutId: activeCut.id,
        diPreset: nextPreset,
      });
      setActiveCut(res.cut);
    } catch (err) {
      feedback?.toast(describeIpcError(err));
    }
  };

  const handleRenderMp4 = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !activeCut || typeof filmApi?.renderAssemblyCut !== 'function') return;
    setBusy(true);
    setRenderProgress({
      renderKey: activeCut.id,
      pct: 0,
      outTimeMs: 0,
      totalDurationMs: 1000,
      speed: null,
      phase: 'preparing',
      message: '选择导出位置并准备 FFmpeg DI 渲染…',
    });
    try {
      const res = await filmApi.renderAssemblyCut({
        projectId,
        cutId: activeCut.id,
        renderKey: activeCut.id,
      });
      if (res.cancelled) {
        setRenderProgress(null);
        setStatusNotice('已取消 DI 成片导出');
      } else {
        setStatusNotice(
          `DI 成片已导出：${res.fileName ?? ''} (${res.width}×${res.height}, 音频轨数 ${res.activeAudioStreamCount})`,
        );
      }
    } catch (err) {
      feedback?.toast(describeIpcError(err));
      setStatusNotice(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const selectedClip = clips.find((c) => c.id === selectedClipId) ?? null;

  return (
    <section
      className="ac-room"
      data-testid="assembly-cut-room"
      aria-label="站内四轨粗剪台"
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.key === 'b' || e.key === 'B') && !readOnly && selectedClipId) {
          handleBladeSplitSelected();
        }
      }}
    >
      <header className="ac-header">
        <div className="ac-title-group">
          <h3 style={{ margin: 0 }}>站内四轨粗剪台</h3>
          {activeCut && (
            <span className="ac-badge" data-testid="ac-canvas-badge">
              {activeCut.aspectRatio} · {activeCut.width}×{activeCut.height} · {activeCut.fps}fps
            </span>
          )}
          {ffmpegStatus && (
            <span className="ac-badge">
              {ffmpegStatus.found ? `FFmpeg 就绪 (${ffmpegStatus.source})` : 'FFmpeg 未安装/未配置'}
            </span>
          )}
        </div>

        <div className="ac-toolbar">
          {cuts.length > 0 && (
            <select
              aria-label="选择粗剪序列"
              value={activeCutId ?? ''}
              disabled={busy || loading}
              onChange={(e) => {
                setActiveCutId(e.target.value);
                void loadCutDetails(e.target.value);
              }}
            >
              {cuts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.aspectRatio})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="btn btn-secondary sm"
            data-testid="ac-create-cut-btn"
            disabled={readOnly || busy || !workId}
            onClick={() => void handleCreateCut()}
          >
            新建粗剪序列
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-testid="ac-audio-first-btn"
            disabled={readOnly || busy || !divisionId}
            onClick={() => void handleAudioFirst()}
          >
            声音先行合成 A1
          </button>
          <button
            type="button"
            className="btn btn-primary sm"
            data-testid="ac-render-mp4-btn"
            disabled={busy || !activeCut || clips.filter((c) => c.trackId === 'V1').length === 0}
            onClick={() => void handleRenderMp4()}
          >
            导出 DI 成片 (.mp4)
          </button>
        </div>
      </header>

      {statusNotice && (
        <div role="status" style={{ fontSize: 12, opacity: 0.9 }}>
          {statusNotice}
        </div>
      )}

      {renderProgress && (
        <div className="ac-progress" data-testid="ac-render-progress">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>
              {renderProgress.message} ({renderProgress.pct}%)
            </span>
            {busy && activeCut && (
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() =>
                  void getOptionalFilmApi()?.cancelAssemblyRender?.({
                    projectId,
                    renderKey: activeCut.id,
                  })
                }
              >
                取消渲染
              </button>
            )}
          </div>
          <progress value={renderProgress.pct} max={100} />
        </div>
      )}

      {!activeCut ? (
        <div style={{ padding: 20, fontSize: 12, opacity: 0.8 }}>
          {loading
            ? '正在加载粗剪时间线…'
            : '暂无粗剪序列。点击右上角「新建粗剪序列」，将自动按本场 DP Lock 原生画幅载入四轨时间线并填充 V1 保底条。'}
        </div>
      ) : (
        <div className="ac-body-grid">
          <div style={{ display: 'grid', gap: 10 }}>
            <div className="ac-toolbar">
              <button
                type="button"
                className={`btn sm ${unlinkMode ? 'btn-primary' : 'btn-secondary'}`}
                data-testid="ac-unlink-toggle"
                aria-pressed={unlinkMode}
                disabled={readOnly}
                onClick={() => setUnlinkMode((v) => !v)}
              >
                {unlinkMode ? '音画解耦中 (J/L-Cut)' : '音画联动 (点击启用 Alt J/L-Cut)'}
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-testid="ac-blade-btn"
                disabled={readOnly || !selectedClip}
                onClick={handleBladeSplitSelected}
              >
                中点切分 (B)
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-testid="ac-trim-out-btn"
                disabled={readOnly || !selectedClip}
                onClick={() => handleTrimSelected('OUT', 400)}
              >
                右边界 +400ms
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-testid="ac-switch-setup-btn"
                disabled={!selectedClip}
                onClick={() => setShowSwitchPopover((v) => !v)}
              >
                机位热切换
              </button>
            </div>

            <div className="ac-tracks" data-testid="ac-four-tracks">
              {TRACKS.map((track) => {
                const trackClips = clips
                  .filter((c) => c.trackId === track.id)
                  .slice()
                  .sort((a, b) => a.timelineStartMs - b.timelineStartMs);
                return (
                  <div key={track.id} className="ac-track-row" data-testid={`ac-track-${track.id}`}>
                    <div className="ac-track-label">{track.label}</div>
                    <div className="ac-track-lane">
                      {trackClips.length === 0 ? (
                        <span style={{ fontSize: 11, opacity: 0.5 }}>空闲轨道</span>
                      ) : (
                        trackClips.map((clip) => (
                          <button
                            key={clip.id}
                            type="button"
                            className={`ac-clip-btn ${clip.trackId === 'A1' || clip.trackId === 'A2' ? 'is-audio' : ''} ${clip.trackId === 'V2' ? 'is-v2' : ''} ${clip.id === selectedClipId ? 'is-selected' : ''}`}
                            onClick={() => setSelectedClipId(clip.id)}
                          >
                            <span>{clip.label || clip.id}</span>
                            <span className="ac-clip-meta">
                              {(clip.timelineStartMs / 1000).toFixed(1)}s ·{' '}
                              {((clip.sourceOutMs - clip.sourceInMs) / 1000).toFixed(1)}s
                              {clip.audioUnlinked ? ' · J/L-Cut' : ''}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {showSwitchPopover && selectedClip && (
              <SwitchSetupPopover
                clipLabel={selectedClip.label}
                segmentId={selectedClip.segmentId}
                currentTakeId={selectedClip.sourceTakeId}
                takes={takes}
                disabled={readOnly || busy}
                onSwitch={(take, mode) => {
                  const matchedSeed = seedTakes.find((s) => s.takeId === take.id);
                  if (!matchedSeed) return;
                  const next = switchSetupOnClip(
                    clips,
                    selectedClip.id,
                    matchedSeed,
                    mode,
                    () => crypto.randomUUID(),
                  );
                  setShowSwitchPopover(false);
                  void persistClips(next);
                }}
                onClose={() => setShowSwitchPopover(false)}
              />
            )}

            {cutawaySuggestions.length > 0 && (
              <div className="ac-card" data-testid="ac-cutaway-suggestions">
                <strong>穿帮自动特写遮盖建议 ({cutawaySuggestions.length})</strong>
                {cutawaySuggestions.map((sug) => (
                  <div
                    key={`${sug.v1ClipId}:${sug.markerId}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <span>
                      [{sug.markerCategory}] {sug.markerNote} → 建议在{' '}
                      {(sug.patchTimelineStartMs / 1000).toFixed(2)}s 叠放「
                      {sug.candidateTake.label}」({(sug.patchDurationMs / 1000).toFixed(2)}s)
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={readOnly || busy}
                      data-testid="ac-apply-cutaway-btn"
                      onClick={() => {
                        const next = switchSetupOnClip(
                          clips,
                          sug.v1ClipId,
                          sug.candidateTake,
                          'OVERLAY_V2',
                          () => crypto.randomUUID(),
                          {
                            timelineStartMs: sug.patchTimelineStartMs,
                            durationMs: sug.patchDurationMs,
                          },
                        );
                        void persistClips(next);
                      }}
                    >
                      一键铺上 V2 遮盖
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <aside className="ac-sidebar">
            <DiLookDrawer
              aspectRatio={activeCut.aspectRatio}
              width={activeCut.width}
              height={activeCut.height}
              preset={activeCut.diPreset}
              luts={luts}
              disabled={readOnly || busy}
              onChange={(preset) => void handleDiPresetChange(preset)}
              onImportCustomLut={() => {
                const filmApi = getOptionalFilmApi();
                if (typeof filmApi?.importCustomLut !== 'function') return;
                void filmApi.importCustomLut({ projectId }).then((res) => {
                  if (!res.cancelled && res.lut) {
                    setLuts((prev) => [...prev, res.lut!]);
                    void handleDiPresetChange({ ...activeCut.diPreset, lutPresetId: res.lut.id });
                  }
                });
              }}
            />
          </aside>
        </div>
      )}
    </section>
  );
}
