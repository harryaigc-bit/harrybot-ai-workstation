import { useEffect, useMemo, useState } from 'react';
import type { FilmProductionApi } from '@hairuibo/ipc-contracts';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import type { DuplicateChoice, DuplicateQuestion } from '../characters/use-state-assets';
import { Icon } from '../shell/Icon';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { SegmentRangeTilePicker, SegmentTilePicker } from '../shell/SegmentTilePicker';
import { describeIpcError } from '../shell/ipc-error';
import { DuplicateDialog } from '../writing-desk/tabs/AssetsTab';
import { PortfolioModal } from './portfolio-modal';
import {
  buildSceneSegmentFramesMap,
  type SceneSegmentFramesMap,
} from './portfolio-segment-frames';
import { portfolioDisabled } from './portfolio-view-props';
import type { PortfolioViewProps } from './portfolio-view-props';
import { buildVideoPreview, defaultVideoAspectRatio, VideoRequestPreview, type VideoAspectRatio, type VideoPreview } from './portfolio-video-preview';
import type {
  PortfolioVideoClipEntry,
  PortfolioVideoClipScope,
  SceneVideoPlaylistItem,
} from './portfolio-video-clips';
import {
  buildVideoTaskLabel,
  videoTaskDedupeKey,
  type PortfolioVideoTaskDraftInput,
  type PortfolioVideoTaskScope,
} from './portfolio-video-tasks';
function sliceRangeSegments(
  segments: readonly PortfolioSegment[],
  startId: string,
  endId: string,
  fallbackId = '',
): PortfolioSegment[] {
  const idxA = segments.findIndex((item) => item.id === startId);
  const idxB = segments.findIndex((item) => item.id === endId);
  if (idxA < 0 || idxB < 0) {
    const fallback = segments.find((item) => item.id === fallbackId);
    return fallback ? [fallback] : [];
  }
  const lo = Math.min(idxA, idxB);
  const hi = Math.max(idxA, idxB);
  return segments.slice(lo, hi + 1);
}
function summarizeTaskDraft(
  scope: PortfolioVideoTaskScope,
  allSegments: readonly PortfolioSegment[],
  pickedSegments: readonly PortfolioSegment[],
  framesMap: SceneSegmentFramesMap,
  customTitle?: string,
  note?: string,
): PortfolioVideoTaskDraftInput {
  const segmentIds = pickedSegments.map((item) => item.id);
  const durationSeconds =
    Math.round(pickedSegments.reduce((sum, item) => sum + item.durationSeconds, 0) * 10) / 10;
  const promptReadyCount = pickedSegments.filter((item) =>
    Boolean(item.adoptedPromptBindingId),
  ).length;
  const firstSegId = pickedSegments[0]?.id ?? '';
  const lastSegId = pickedSegments.at(-1)?.id ?? '';
  const hasStartFrame = Boolean(firstSegId && framesMap[firstSegId]?.first);
  const hasEndFrame = Boolean(lastSegId && framesMap[lastSegId]?.last);
  return {
    scope,
    segmentIds,
    label: buildVideoTaskLabel(scope, allSegments, segmentIds, customTitle),
    durationSeconds,
    promptReadyCount,
    totalSegmentCount: pickedSegments.length,
    hasStartFrame,
    hasEndFrame,
    ...(note?.trim() ? { note: note.trim() } : {}),
  };
}
export function PortfolioVideoImportModal({
  state,
  projectId,
  segments,
  defaultSegmentId,
  onImported,
  onRefreshSources,
  onClose,
}: {
  state: PortfolioViewProps['state'];
  projectId: string;
  segments: readonly PortfolioSegment[];
  defaultSegmentId: string | null;
  onImported: (clip: PortfolioVideoClipEntry) => void;
  onRefreshSources: () => Promise<void>;
  onClose: () => void;
}): React.ReactElement {
  const feedback = useOptionalFeedback();
  const toast = (message: string): void => {
    feedback?.toast(message);
  };
  const fallbackSegId = defaultSegmentId ?? segments[0]?.id ?? '';
  const [scope, setScope] = useState<PortfolioVideoClipScope>(
    segments.length > 0 ? 'SEGMENT' : 'SCENE',
  );
  const [singleSegId, setSingleSegId] = useState(fallbackSegId);
  const [rangeStartId, setRangeStartId] = useState(segments[0]?.id ?? '');
  const [rangeEndId, setRangeEndId] = useState(
    segments[Math.min(2, Math.max(0, segments.length - 1))]?.id ?? segments[0]?.id ?? '',
  );
  const [customTitle, setCustomTitle] = useState('');
  const [selectedExistingId, setSelectedExistingId] = useState('');
  const [busyImport, setBusyImport] = useState(false);
  const [duplicate, setDuplicate] = useState<{
    question: DuplicateQuestion;
    answer: (choice: DuplicateChoice | null) => void;
  } | null>(null);
  const videoAssets = useMemo(
    () => (state.sources?.assets ?? []).filter((item) => item.type === 'VIDEO'),
    [state.sources?.assets],
  );
  const askDuplicate = (question: DuplicateQuestion): Promise<DuplicateChoice | null> =>
    new Promise((resolve) => setDuplicate({ question, answer: resolve }));
  const resolvedRangeSegmentIds = useMemo(() => {
    if (scope === 'SCENE') return [];
    if (scope === 'SEGMENT') return singleSegId ? [singleSegId] : [];
    return sliceRangeSegments(segments, rangeStartId, rangeEndId, singleSegId).map((s) => s.id);
  }, [scope, singleSegId, rangeStartId, rangeEndId, segments]);
  const buildDefaultLabel = (): string => {
    if (customTitle.trim()) return customTitle.trim();
    if (scope === 'SCENE') return '本场完整视频';
    if (scope === 'SEGMENT') {
      const seg = segments.find((item) => item.id === singleSegId);
      return seg ? `第${seg.order + 1}段视频` : '单段视频';
    }
    const covered = resolvedRangeSegmentIds
      .map((id) => segments.find((s) => s.id === id))
      .filter((s): s is PortfolioSegment => Boolean(s));
    if (covered.length >= 2) {
      return `第${covered[0]!.order + 1}–${covered.at(-1)!.order + 1}段合并视频`;
    }
    if (covered.length === 1) return `第${covered[0]!.order + 1}段视频`;
    return '多段合并视频';
  };
  const commitClip = (
    assetId: string,
    assetVersionId: string | undefined,
    mimeType: string,
  ): void => {
    onImported({
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `clip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      scope,
      segmentIds: resolvedRangeSegmentIds,
      label: buildDefaultLabel(),
      assetId,
      ...(assetVersionId ? { assetVersionId } : {}),
      mimeType: mimeType || 'video/mp4',
      source: 'IMPORTED',
      createdAt: new Date().toISOString(),
    });
    onClose();
  };
  const handleImportFromDisk = async (): Promise<void> => {
    const api = (window as Partial<Pick<Window, 'hairuiboAPI'>>).hairuiboAPI;
    if (!projectId || typeof api?.importAsset !== 'function') return;
    setBusyImport(true);
    try {
      let result = await api.importAsset({ projectId });
      if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
        const choice = await askDuplicate({
          originalName: result.originalName,
          existingAssetName: result.duplicateInfo.existingAssetName,
        });
        if (!choice) return;
        result = await window.hairuiboAPI.importAsset({
          projectId,
          stagingId: result.stagingId,
          duplicateDecision: choice,
        });
      }
      if (result.status === 'CANCELLED') return;
      if (
        result.status !== 'IMPORTED' &&
        result.status !== 'REPLACED_DUPLICATE' &&
        result.status !== 'SKIPPED_DUPLICATE'
      ) {
        return;
      }
      const storedFile = 'storedFile' in result ? result.storedFile : undefined;
      const importedMime = storedFile?.mimeType ?? (result.type === 'VIDEO' ? 'video/mp4' : '');
      if (result.type !== 'VIDEO' && !importedMime.startsWith('video/')) {
        toast('请选择视频文件（如 .mp4 / .mov / .webm）');
        return;
      }
      await onRefreshSources();
      commitClip(result.assetId, storedFile?.versionId, importedMime);
      toast('视频已导入并显示在预览区');
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusyImport(false);
    }
  };
  const handleAttachExistingAsset = (): void => {
    const asset = videoAssets.find((item) => item.id === selectedExistingId);
    if (!asset) return;
    const latestVersionId = asset.versionIds.at(-1);
    commitClip(asset.id, latestVersionId, asset.mimeType || 'video/mp4');
    toast('已关联项目视频');
  };
  const scopeMissingTarget = scope !== 'SCENE' && resolvedRangeSegmentIds.length === 0;
  const disabled = portfolioDisabled(state) || busyImport;
  return (
    <PortfolioModal title="导入视频到作品集" onClose={onClose}>
      <div className="pf-video-modal-body">
        <div className="pf-import-section">
          <span className="pf-field-label">归属范围</span>
          <div className="pf-import-scope-grid" role="group" aria-label="导入视频归属范围">
            {[
              { id: 'SEGMENT' as const, label: '单段视频', disabled: segments.length === 0 },
              { id: 'RANGE' as const, label: '部分段合并', disabled: segments.length < 2 },
              { id: 'SCENE' as const, label: '整场完整视频', disabled: false },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className="pf-scope-option"
                data-od-id={`pf-import-scope-${item.id.toLowerCase()}`}
                disabled={item.disabled}
                aria-pressed={scope === item.id}
                onClick={() => setScope(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {scope === 'SEGMENT' && segments.length > 0 && (
          <div className="pf-field">
            <span className="pf-field-label">目标段次</span>
            <SegmentTilePicker
              ariaLabel="导入目标段次"
              dataOdId="pf-import-target-segment"
              value={singleSegId}
              options={segments.map((seg) => ({
                value: seg.id,
                label: String(seg.order + 1),
                title: `第 ${seg.order + 1} 段`,
              }))}
              onChange={setSingleSegId}
            />
          </div>
        )}
        {scope === 'RANGE' && segments.length >= 2 && (
          <div className="pf-field">
            <span className="pf-field-label">选择合并区间</span>
            <SegmentRangeTilePicker
              startAriaLabel="合并起始段"
              endAriaLabel="合并结束段"
              dataOdId="pf-import-range-segments"
              startValue={rangeStartId}
              endValue={rangeEndId}
              options={segments.map((seg) => ({
                value: seg.id,
                label: String(seg.order + 1),
                title: `第 ${seg.order + 1} 段`,
              }))}
              onChange={(nextStart, nextEnd) => {
                setRangeStartId(nextStart);
                setRangeEndId(nextEnd);
              }}
            />
          </div>
        )}
        {scope === 'SCENE' && (
          <p className="muted pf-import-hint">
            将绑定为当前场次的「整场成片」，导入后可在右侧顶部切换到「整场成片」随时对比各段情绪曲线预览。
          </p>
        )}
        <label>
          显示名称（可选）
          <input
            aria-label="视频显示名称"
            value={customTitle}
            placeholder={
              scope === 'SCENE'
                ? '例如：第1场完整精剪版'
                : scope === 'RANGE'
                  ? '例如：第1-3段联合生成'
                  : '留空则自动按段号命名'
            }
            onChange={(event) => setCustomTitle(event.target.value)}
          />
        </label>
        {videoAssets.length > 0 && (
          <div className="pf-import-existing-box">
            <label>
              或从项目已有视频中选择
              <div className="pf-import-existing-row">
                <select
                  aria-label="项目已有视频资产"
                  value={selectedExistingId}
                  onChange={(event) => setSelectedExistingId(event.target.value)}
                >
                  <option value="">选择项目库中已有视频…</option>
                  {videoAssets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="pf-video-import-existing"
                  disabled={disabled || scopeMissingTarget || !selectedExistingId}
                  onClick={handleAttachExistingAsset}
                >
                  关联所选视频
                </button>
              </div>
            </label>
          </div>
        )}
        <div className="foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="pf-video-import-local"
            disabled={
              disabled ||
              scopeMissingTarget ||
              !projectId ||
              typeof (window as Partial<Pick<Window, 'hairuiboAPI'>>).hairuiboAPI?.importAsset !==
                'function'
            }
            onClick={() => void handleImportFromDisk()}
          >
            {busyImport ? '正在导入…' : '从本地选择视频文件'}
          </button>
        </div>
      </div>
      {duplicate && (
        <DuplicateDialog
          question={duplicate.question}
          onAnswer={(choice) => {
            duplicate.answer(choice);
            setDuplicate(null);
          }}
        />
      )}
    </PortfolioModal>
  );
}
export function PortfolioVideoComposeModal({
  projectId,
  workId,
  divisionId,
  segments,
  readySegmentIds,
  playlist,
  onStartPlaylistPreview,
  onComposed,
  onClose,
}: {
  projectId?: string;
  workId?: string;
  divisionId?: string;
  segments: readonly PortfolioSegment[];
  readySegmentIds: ReadonlySet<string>;
  playlist: readonly SceneVideoPlaylistItem[];
  onStartPlaylistPreview: (scopedPlaylist: readonly SceneVideoPlaylistItem[]) => void;
  onComposed?: (clip: PortfolioVideoClipEntry) => void;
  onClose: () => void;
}): React.ReactElement {
  const [rangeMode, setRangeMode] = useState<'ALL' | 'CUSTOM'>('ALL');
  const [startId, setStartId] = useState(segments[0]?.id ?? '');
  const [endId, setEndId] = useState(segments.at(-1)?.id ?? '');
  const [transition, setTransition] = useState<'cut' | 'fade' | 'black'>('cut');
  const [quality, setQuality] = useState<'source' | '1080p'>('source');
  const [composeNotice, setComposeNotice] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  useEffect(() => {
    const filmApi = (
      globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } }
    ).hairuiboAPI?.film;
    if (!divisionId || typeof filmApi?.onRenderProgress !== 'function') return;
    return filmApi.onRenderProgress((evt) => {
      if (evt.renderKey === `compose:${divisionId}`) {
        setProgressPct(evt.pct);
      }
    });
  }, [divisionId]);
  const scopedSegments = useMemo(() => {
    if (rangeMode === 'ALL' || segments.length === 0) return segments;
    const idxA = segments.findIndex((item) => item.id === startId);
    const idxB = segments.findIndex((item) => item.id === endId);
    if (idxA < 0 || idxB < 0) return segments;
    return segments.slice(Math.min(idxA, idxB), Math.max(idxA, idxB) + 1);
  }, [rangeMode, segments, startId, endId]);
  const scopedIdSet = useMemo(() => new Set(scopedSegments.map((s) => s.id)), [scopedSegments]);
  const readyInScopeCount = useMemo(
    () => scopedSegments.filter((seg) => readySegmentIds.has(seg.id)).length,
    [scopedSegments, readySegmentIds],
  );
  const scopedPlaylist = useMemo(
    () => playlist.filter((item) => item.segmentIds.some((id) => scopedIdSet.has(id))),
    [playlist, scopedIdSet],
  );
  return (
    <PortfolioModal title="一键合成场景片段" onClose={onClose}>
      <div className="pf-video-modal-body">
        <div className="pf-import-section">
          <span className="pf-field-label">合成范围</span>
          <div className="pf-import-scope-grid" role="group" aria-label="合成片段范围">
            <button
              type="button"
              className="pf-scope-option"
              aria-pressed={rangeMode === 'ALL'}
              onClick={() => setRangeMode('ALL')}
            >
              全部片段（共 {segments.length} 段）
            </button>
            <button
              type="button"
              className="pf-scope-option"
              disabled={segments.length < 2}
              aria-pressed={rangeMode === 'CUSTOM'}
              onClick={() => setRangeMode('CUSTOM')}
            >
              自定义起止段
            </button>
          </div>
        </div>
        {rangeMode === 'CUSTOM' && segments.length >= 2 && (
          <div className="pf-field">
            <span className="pf-field-label">选择合成区间</span>
            <SegmentRangeTilePicker
              startAriaLabel="合成起始段"
              endAriaLabel="合成结束段"
              dataOdId="pf-compose-range-segments"
              startValue={startId}
              endValue={endId}
              options={segments.map((seg) => {
                const ready = readySegmentIds.has(seg.id);
                return {
                  value: seg.id,
                  label: String(seg.order + 1),
                  ...(ready ? { status: 'ready' as const } : {}),
                  title: `第 ${seg.order + 1} 段${ready ? ' · 已就绪' : ''}`,
                };
              })}
              onChange={(nextStart, nextEnd) => {
                setStartId(nextStart);
                setEndId(nextEnd);
              }}
            />
          </div>
        )}
        <div className="pf-compose-summary-bar">
          <span>
            已就绪 <b>{readyInScopeCount}</b> / {scopedSegments.length} 段
          </span>
          <span className="muted">合成后自动输出到「整场成片」预览区</span>
        </div>
        <div className="pf-compose-segment-list" aria-label="片段就绪清单">
          {scopedSegments.map((seg) => {
            const ready = readySegmentIds.has(seg.id);
            return (
              <div key={seg.id} className="pf-compose-segment-row">
                <span>
                  第{seg.order + 1}段 · {seg.durationSeconds}秒
                </span>
                <span className={`pf-compose-badge ${ready ? 'is-ready' : 'is-pending'}`}>
                  {ready ? '已就绪' : '待导入/生成'}
                </span>
              </div>
            );
          })}
        </div>
        <div className="pf-range-row pf-compose-options">
          <label>
            衔接方式
            <select
              aria-label="衔接方式"
              value={transition}
              onChange={(event) => setTransition(event.target.value as 'cut' | 'fade' | 'black')}
            >
              <option value="cut">硬切（无转场）</option>
              <option value="fade">柔和淡入淡出 (0.3s)</option>
              <option value="black">黑场过渡 (0.4s)</option>
            </select>
          </label>
          <label>
            输出画质
            <select
              aria-label="输出画质"
              value={quality}
              onChange={(event) => setQuality(event.target.value as 'source' | '1080p')}
            >
              <option value="source">原画直出</option>
              <option value="1080p">1080P 标准</option>
            </select>
          </label>
        </div>
        {composeNotice && (
          <div className="pf-video-status-note" role="status">
            {composeNotice}
          </div>
        )}
        <div className="foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            data-od-id="pf-video-playlist-preview"
            disabled={scopedPlaylist.length === 0}
            onClick={() => {
              onStartPlaylistPreview(scopedPlaylist);
              onClose();
            }}
          >
            顺序连播预览 ({scopedPlaylist.length})
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="pf-video-compose-run"
            disabled={composing}
            onClick={() => {
              const filmApi = (
                globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } }
              ).hairuiboAPI?.film;
              if (
                projectId &&
                workId &&
                divisionId &&
                scopedPlaylist.length > 0 &&
                typeof filmApi?.composeSceneVideo === 'function'
              ) {
                setComposing(true);
                setProgressPct(0);
                setComposeNotice('正在启动本地 FFmpeg DI 一键合成…');
                void filmApi
                  .composeSceneVideo({
                    projectId,
                    workId,
                    divisionId,
                    renderKey: `compose:${divisionId}`,
                    transition,
                    quality,
                    clips: scopedPlaylist.map((item) => ({
                      assetId: item.assetId,
                      ...(item.assetVersionId ? { assetVersionId: item.assetVersionId } : {}),
                      label: item.label,
                    })),
                  })
                  .then((res) => {
                    const composedClip: PortfolioVideoClipEntry = {
                      id: `composed-${res.takeId}`,
                      scope: 'SCENE',
                      segmentIds: scopedSegments.map((s) => s.id),
                      label: `整场合成成片 (${scopedPlaylist.length}段)`,
                      assetId: res.assetId,
                      ...(res.assetVersionId ? { assetVersionId: res.assetVersionId } : {}),
                      mimeType: 'video/mp4',
                      source: 'COMPOSED',
                      createdAt: new Date().toISOString(),
                    };
                    onComposed?.(composedClip);
                    setComposeNotice(
                      `整场一键合成完成（${res.width}×${res.height} · ${(res.durationMs / 1000).toFixed(1)}s），已写入选片室与成片库。`,
                    );
                  })
                  .catch((err) => {
                    setComposeNotice(describeIpcError(err));
                  })
                  .finally(() => {
                    setComposing(false);
                    setProgressPct(null);
                  });
                return;
              }
              setComposeNotice(
                readyInScopeCount === 0
                  ? '合成配置已就绪。请先生成或导入至少 1 段视频，待后台合成服务（FFmpeg）接入后即可在此一键合并成片。'
                  : `合成配置已保存（${readyInScopeCount}/${scopedSegments.length} 段已就绪，${transition === 'cut' ? '硬切' : transition === 'fade' ? '淡入淡出' : '黑场过渡'}）。若当前环境未检测到 FFmpeg 可执行文件，可先点击左侧「顺序连播预览」连续观看已就绪片段。`,
              );
            }}
          >
            {composing
              ? `合成中${progressPct !== null ? ` (${progressPct}%)` : '…'}`
              : '开始一键合成'}
          </button>
        </div>
      </div>
    </PortfolioModal>
  );
}
export function PortfolioVideoGenerateModal({
  state,
  projectId,
  divisionId,
  segments,
  defaultSegmentId,
  onEnqueue,
  connected = false,
  preset,
  onClose,
}: {
  state: PortfolioViewProps['state'];
  projectId: string;
  divisionId: string;
  segments: readonly PortfolioSegment[];
  defaultSegmentId: string | null;
  onEnqueue: (draft: PortfolioVideoTaskDraftInput, preview: VideoPreview | null) => void;
  connected?: boolean;
  preset: VideoPreview['preset'];
  onClose: () => void;
}): React.ReactElement {
  const fallbackSegId = defaultSegmentId ?? segments[0]?.id ?? '';
  const [scope, setScope] = useState<PortfolioVideoTaskScope>(
    segments.length > 0 ? 'SEGMENT' : 'SCENE',
  );
  const [singleSegId, setSingleSegId] = useState(fallbackSegId);
  const [rangeStartId, setRangeStartId] = useState(segments[0]?.id ?? '');
  const [rangeEndId, setRangeEndId] = useState(
    segments[Math.min(2, Math.max(0, segments.length - 1))]?.id ?? segments[0]?.id ?? '',
  );
  const [customTitle, setCustomTitle] = useState('');
  const [note, setNote] = useState('');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>(() => defaultVideoAspectRatio(state));
  const framesMap = useMemo(
    () =>
      buildSceneSegmentFramesMap(
        state.production?.state,
        divisionId,
        state.sources?.assets,
        projectId,
      ),
    [state.production?.state, divisionId, state.sources?.assets, projectId],
  );
  const pickedSegments = useMemo(() => {
    if (scope === 'SCENE') return [...segments];
    if (scope === 'SEGMENT') {
      const target = segments.find((item) => item.id === singleSegId);
      return target ? [target] : [];
    }
    return sliceRangeSegments(segments, rangeStartId, rangeEndId, singleSegId);
  }, [scope, segments, singleSegId, rangeStartId, rangeEndId]);
  const draftSummary = useMemo(
    () => summarizeTaskDraft(scope, segments, pickedSegments, framesMap, customTitle, note),
    [scope, segments, pickedSegments, framesMap, customTitle, note],
  );
  const disabled = portfolioDisabled(state);
  const preview = useMemo(
    () => buildVideoPreview(state, draftSummary, framesMap, aspectRatio, preset),
    [state, draftSummary, framesMap, aspectRatio, preset],
  );
  const missingTarget = pickedSegments.length === 0;
  return (
    <PortfolioModal title="生成视频" wide onClose={onClose}>
      <div className="pf-video-modal-body" data-od-id="pf-video-generate-modal">
        <div className="pf-import-section">
          <span className="pf-field-label">生成范围</span>
          <div className="pf-import-scope-grid" role="group" aria-label="视频生成范围">
            {[
              { id: 'SEGMENT' as const, label: '单段生成', disabled: segments.length === 0 },
              { id: 'RANGE' as const, label: '部分段合并', disabled: segments.length < 2 },
              { id: 'SCENE' as const, label: '整场生成', disabled: segments.length === 0 },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className="pf-scope-option"
                data-od-id={`pf-gen-scope-${item.id.toLowerCase()}`}
                disabled={item.disabled}
                aria-pressed={scope === item.id}
                onClick={() => setScope(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {scope === 'SEGMENT' && segments.length > 0 && (
          <div className="pf-field">
            <span className="pf-field-label">目标段次</span>
            <SegmentTilePicker
              ariaLabel="生成目标段次"
              dataOdId="pf-gen-target-segment"
              value={singleSegId}
              options={segments.map((seg) => ({
                value: seg.id,
                label: String(seg.order + 1),
                ...(seg.adoptedPromptBindingId ? { status: 'ready' as const } : {}),
                title: `第 ${seg.order + 1} 段 · ${seg.durationSeconds}s${
                  seg.adoptedPromptBindingId ? ' · 已有提示词' : ' · 待补提示词'
                }`,
              }))}
              onChange={setSingleSegId}
            />
          </div>
        )}
        {scope === 'RANGE' && segments.length >= 2 && (
          <div className="pf-field">
            <span className="pf-field-label">选择合并区间</span>
            <SegmentRangeTilePicker
              startAriaLabel="合并起始段"
              endAriaLabel="合并结束段"
              dataOdId="pf-gen-range-segments"
              startValue={rangeStartId}
              endValue={rangeEndId}
              options={segments.map((seg) => ({
                value: seg.id,
                label: String(seg.order + 1),
                ...(seg.adoptedPromptBindingId ? { status: 'ready' as const } : {}),
                title: `第 ${seg.order + 1} 段 · ${seg.durationSeconds}s`,
              }))}
              onChange={(nextStart, nextEnd) => {
                setRangeStartId(nextStart);
                setRangeEndId(nextEnd);
              }}
            />
          </div>
        )}
        <div className="pf-gen-summary-card" data-od-id="pf-gen-readiness-summary">
          <div>
            <strong>{draftSummary.label}</strong>
            <small>
              共 {draftSummary.totalSegmentCount} 段 · 合计 {draftSummary.durationSeconds}s
            </small>
          </div>
          <div className="pf-gen-summary-pills">
            <span
              className={`pf-compose-badge ${
                draftSummary.promptReadyCount === draftSummary.totalSegmentCount &&
                draftSummary.totalSegmentCount > 0
                  ? 'is-ready'
                  : 'is-pending'
              }`}
            >
              提示词 {draftSummary.promptReadyCount}/{draftSummary.totalSegmentCount}
            </span>
            <span
              className={`pf-compose-badge ${draftSummary.hasStartFrame ? 'is-ready' : 'is-pending'}`}
            >
              {draftSummary.hasStartFrame ? '已设首帧' : '未设首帧'}
            </span>
            <span
              className={`pf-compose-badge ${draftSummary.hasEndFrame ? 'is-ready' : 'is-pending'}`}
            >
              {draftSummary.hasEndFrame ? '已设尾帧' : '未设尾帧'}
            </span>
          </div>
        </div>
        <label>
          任务名称（可选）
          <input
            aria-label="生成任务名称"
            value={customTitle}
            placeholder={
              scope === 'SCENE'
                ? '例如：第1场整场视频'
                : scope === 'RANGE'
                  ? '例如：第1-3段联合生成'
                  : '留空则按段次自动命名'
            }
            onChange={(event) => setCustomTitle(event.target.value)}
          />
        </label>
        <label>
          补充说明（可选）
          <input
            aria-label="视频补充说明"
            value={note}
            placeholder="例如：保持连贯运动轨迹与胶片颗粒感…"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <label>
          视频画幅
          <select aria-label="视频画幅" value={aspectRatio}
            onChange={(event) => setAspectRatio(event.target.value as VideoAspectRatio)}>
            {(['16:9', '9:16', '21:9', '4:3', '3:4', '1:1'] as const).map((ratio) =>
              <option key={ratio} value={ratio}>{ratio}</option>)}
          </select>
        </label>
        <VideoRequestPreview preview={preview} />
        {!connected && <p className="muted">连接 ComfyUI 后，在队列中确认输入并开始。</p>}
        <div className="foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="pf-video-gen-enqueue"
            disabled={disabled || missingTarget || (connected && preview.issues.length > 0)}
            onClick={() => {
              onEnqueue({ ...draftSummary, aspectRatio }, connected ? preview : null);
              onClose();
            }}
          >
            {connected ? '开始生成' : '加入待生成'}
          </button>
        </div>
      </div>
    </PortfolioModal>
  );
}
interface CustomMergeDraft {
  readonly id: string;
  readonly segmentIds: readonly string[];
  readonly label: string;
}
export function PortfolioVideoCustomTaskModal({
  state,
  projectId,
  divisionId,
  segments,
  readySegmentIds,
  pendingKeys,
  onConfirm,
  onClose,
}: {
  state: PortfolioViewProps['state'];
  projectId: string;
  divisionId: string;
  segments: readonly PortfolioSegment[];
  readySegmentIds: ReadonlySet<string>;
  pendingKeys: ReadonlySet<string>;
  onConfirm: (inputs: readonly PortfolioVideoTaskDraftInput[]) => void;
  onClose: () => void;
}): React.ReactElement {
  const framesMap = useMemo(
    () =>
      buildSceneSegmentFramesMap(
        state.production?.state,
        divisionId,
        state.sources?.assets,
        projectId,
      ),
    [state.production?.state, divisionId, state.sources?.assets, projectId],
  );
  const selectableSegIds = useMemo(
    () =>
      segments
        .filter((seg) => !pendingKeys.has(videoTaskDedupeKey('SEGMENT', [seg.id])))
        .map((seg) => seg.id),
    [segments, pendingKeys],
  );
  const unreadyVideoSegIds = useMemo(
    () => selectableSegIds.filter((id) => !readySegmentIds.has(id)),
    [selectableSegIds, readySegmentIds],
  );
  const [selectedSegIds, setSelectedSegIds] = useState<ReadonlySet<string>>(
    () => new Set(unreadyVideoSegIds.length > 0 ? unreadyVideoSegIds : selectableSegIds),
  );
  const [rangeStartId, setRangeStartId] = useState(segments[0]?.id ?? '');
  const [rangeEndId, setRangeEndId] = useState(
    segments[Math.min(2, Math.max(0, segments.length - 1))]?.id ?? segments[0]?.id ?? '',
  );
  const [rangeTitle, setRangeTitle] = useState('');
  const [mergeDrafts, setMergeDrafts] = useState<CustomMergeDraft[]>([]);
  const [note, setNote] = useState('');
  const allChecked =
    selectableSegIds.length > 0 && selectableSegIds.every((id) => selectedSegIds.has(id));
  const toggleSegment = (segId: string): void => {
    setSelectedSegIds((prev) => {
      const next = new Set(prev);
      if (next.has(segId)) next.delete(segId);
      else next.add(segId);
      return next;
    });
  };
  const pendingRangeSegments = useMemo(
    () => sliceRangeSegments(segments, rangeStartId, rangeEndId),
    [segments, rangeStartId, rangeEndId],
  );
  const pendingRangeIds = pendingRangeSegments.map((item) => item.id);
  const pendingRangeKey = videoTaskDedupeKey('RANGE', pendingRangeIds);
  const rangeDuplicate =
    pendingRangeIds.length < 2 ||
    pendingKeys.has(pendingRangeKey) ||
    mergeDrafts.some((item) => videoTaskDedupeKey('RANGE', item.segmentIds) === pendingRangeKey);
  const handleAddMergeDraft = (): void => {
    if (rangeDuplicate) return;
    const label = buildVideoTaskLabel('RANGE', segments, pendingRangeIds, rangeTitle);
    setMergeDrafts((prev) => [
      ...prev,
      {
        id: `merge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        segmentIds: pendingRangeIds,
        label,
      },
    ]);
    setRangeTitle('');
  };
  const segById = useMemo(() => new Map(segments.map((item) => [item.id, item])), [segments]);
  const buildInputs = (): PortfolioVideoTaskDraftInput[] => {
    const out: PortfolioVideoTaskDraftInput[] = [];
    for (const seg of segments) {
      if (!selectedSegIds.has(seg.id)) continue;
      if (pendingKeys.has(videoTaskDedupeKey('SEGMENT', [seg.id]))) continue;
      out.push(summarizeTaskDraft('SEGMENT', segments, [seg], framesMap, undefined, note));
    }
    for (const mergeItem of mergeDrafts) {
      const picked = mergeItem.segmentIds
        .map((id) => segById.get(id))
        .filter((item): item is PortfolioSegment => Boolean(item));
      if (picked.length === 0) continue;
      out.push(summarizeTaskDraft('RANGE', segments, picked, framesMap, mergeItem.label, note));
    }
    return out;
  };
  const totalCount =
    segments.filter(
      (seg) =>
        selectedSegIds.has(seg.id) && !pendingKeys.has(videoTaskDedupeKey('SEGMENT', [seg.id])),
    ).length + mergeDrafts.length;
  const disabled = portfolioDisabled(state);
  return (
    <PortfolioModal title="定制视频任务" wide onClose={onClose}>
      <div className="pf-video-modal-body pf-custom-task-body" data-od-id="pf-video-custom-modal">
        <div className="pf-custom-toolbar">
          <div className="pf-custom-quick-btns">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="pf-custom-select-unready"
              onClick={() => setSelectedSegIds(new Set(unreadyVideoSegIds))}
            >
              未生成 ({unreadyVideoSegIds.length})
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="pf-custom-select-all"
              disabled={selectableSegIds.length === 0}
              onClick={() => setSelectedSegIds(allChecked ? new Set() : new Set(selectableSegIds))}
            >
              {allChecked ? '取消全选' : `全选 (${selectableSegIds.length})`}
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="pf-custom-clear"
              disabled={selectedSegIds.size === 0 && mergeDrafts.length === 0}
              onClick={() => {
                setSelectedSegIds(new Set());
                setMergeDrafts([]);
              }}
            >
              清空
            </button>
          </div>
          <span className="muted pf-custom-count">
            已定制 <b>{totalCount}</b> 项任务
          </span>
        </div>
        <div className="pf-custom-section">
          <div className="pf-custom-section-head">
            <span className="pf-field-label">按段勾选单段任务</span>
            <small className="muted">自动过滤已排队项</small>
          </div>
          <div className="pf-custom-seg-list" role="list" aria-label="可选单段清单">
            {segments.map((seg) => {
              const queued = pendingKeys.has(videoTaskDedupeKey('SEGMENT', [seg.id]));
              const checked = !queued && selectedSegIds.has(seg.id);
              const hasPrompt = Boolean(seg.adoptedPromptBindingId);
              const pair = framesMap[seg.id];
              const frameText =
                pair?.first && pair.last
                  ? '首尾帧齐'
                  : pair?.first || pair?.last
                    ? '部分首尾帧'
                    : '未设首尾帧';
              const hasVideo = readySegmentIds.has(seg.id);
              return (
                <label
                  key={seg.id}
                  className={`pf-custom-seg-row${queued ? ' is-queued' : ''}${
                    checked ? ' is-checked' : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={queued || disabled}
                    checked={checked}
                    onChange={() => toggleSegment(seg.id)}
                  />
                  <span className="pf-custom-seg-title">
                    第{seg.order + 1}段 · {seg.durationSeconds}s
                  </span>
                  <span className="pf-custom-seg-badges">
                    <span className={`pf-compose-badge ${hasPrompt ? 'is-ready' : 'is-pending'}`}>
                      {hasPrompt ? '有提示词' : '缺提示词'}
                    </span>
                    <span
                      className={`pf-compose-badge ${pair?.first || pair?.last ? 'is-ready' : 'is-pending'}`}
                    >
                      {frameText}
                    </span>
                    <span className={`pf-compose-badge ${hasVideo ? 'is-ready' : 'is-pending'}`}>
                      {queued ? '已在待生成' : hasVideo ? '已有视频' : '未生成'}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
        {segments.length >= 2 && (
          <div className="pf-custom-merge-box">
            <div className="pf-custom-section-head">
              <span className="pf-field-label">添加多段合并任务</span>
              <small className="muted">像导入视频一样选择起止段合并生成</small>
            </div>
            <SegmentRangeTilePicker
              startAriaLabel="合并起始段"
              endAriaLabel="合并结束段"
              dataOdId="pf-custom-range-picker"
              startValue={rangeStartId}
              endValue={rangeEndId}
              options={segments.map((seg) => ({
                value: seg.id,
                label: String(seg.order + 1),
                ...(seg.adoptedPromptBindingId ? { status: 'ready' as const } : {}),
                title: `第 ${seg.order + 1} 段 · ${seg.durationSeconds}s`,
              }))}
              onChange={(nextStart, nextEnd) => {
                setRangeStartId(nextStart);
                setRangeEndId(nextEnd);
              }}
            />
            <div className="pf-custom-merge-add-row">
              <input
                aria-label="合并任务名称"
                value={rangeTitle}
                placeholder={`名称（留空则自动命名：${buildVideoTaskLabel('RANGE', segments, pendingRangeIds)}）`}
                onChange={(event) => setRangeTitle(event.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="pf-custom-add-range"
                disabled={disabled || rangeDuplicate}
                onClick={handleAddMergeDraft}
              >
                <Icon name="plus" size={13} />
                添加合并任务
              </button>
            </div>
            {mergeDrafts.length > 0 && (
              <div className="pf-custom-merge-chips" data-od-id="pf-custom-merge-list">
                {mergeDrafts.map((item) => (
                  <span key={item.id} className="pf-custom-merge-chip">
                    <span>{item.label}</span>
                    <button
                      type="button"
                      aria-label={`移除 ${item.label}`}
                      onClick={() =>
                        setMergeDrafts((prev) => prev.filter((row) => row.id !== item.id))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        <label>
          统一生成说明（可选）
          <input
            aria-label="批量生成补充说明"
            value={note}
            placeholder="例如：统一维持本场暖黄夜色基调与人物服装一致性…"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <div className="foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="pf-video-custom-enqueue"
            disabled={disabled || totalCount === 0}
            onClick={() => {
              onConfirm(buildInputs());
              onClose();
            }}
          >
            加入待生成（{totalCount}）
          </button>
        </div>
      </div>
    </PortfolioModal>
  );
}
