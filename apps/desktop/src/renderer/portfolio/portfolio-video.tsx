import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import { readMedia } from '../characters/AssetMedia';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { SegmentTilePicker } from '../shell/SegmentTilePicker';
import { usePortfolioMedia } from './portfolio-media';
import { PortfolioDirectorReference } from './portfolio-director-reference';
import { buildSceneSegmentFramesMap } from './portfolio-segment-frames';
import {
  addSceneVideoClip,
  buildSceneVideoCoverage,
  clipsForSegment,
  loadSceneVideoClips,
  removeSceneVideoClip,
  resolveSegmentBackendResult,
  sceneLevelClips,
  type PortfolioVideoClipEntry,
  type PortfolioVideoClipScope,
  type SceneVideoPlaylistItem,
} from './portfolio-video-clips';
import {
  PortfolioVideoComposeModal,
  PortfolioVideoCustomTaskModal,
  PortfolioVideoGenerateModal,
  PortfolioVideoImportModal,
} from './portfolio-video-modals';
import {
  clearDoneSceneVideoTasks,
  clearPendingSceneVideoTasks,
  enqueueSceneVideoTasks,
  loadSceneVideoTasks,
  markSceneVideoTaskStatus,
  moveSceneVideoTask,
  removeSceneVideoTask,
  updateSceneVideoTaskStage,
  videoTaskDedupeKey,
  type PortfolioVideoTask,
  type PortfolioVideoTaskDraftInput,
} from './portfolio-video-tasks';
import { PortfolioVideoTaskPanel, type VideoQueueTab } from './PortfolioVideoTaskPanel';
import { PortfolioModal } from './portfolio-modal';
import { applyPortfolioVideoStatus, pollPortfolioVideoTask, portfolioVideoResultsChanged } from './portfolio-video-recovery';
import { activeVideoPreset, buildVideoPreview, defaultVideoAspectRatio, VideoRequestPreview, type VideoPreview } from './portfolio-video-preview';
import { portfolioDisabled, type PortfolioViewProps } from './portfolio-view-props';
interface StageTake {
  readonly id: string;
  readonly kind: 'CLIP' | 'RESULT';
  readonly label: string;
  readonly assetId?: string;
  readonly assetVersionId?: string;
  readonly failedText?: string;
  readonly removableClipId?: string;
}
function getOptionalHairuiboApi(): Partial<Window['hairuiboAPI']> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: Partial<Window['hairuiboAPI']> }).hairuiboAPI;
}
function usePortfolioVideoSource(
  store: PortfolioViewProps['store'],
  projectId: string,
  assetId?: string,
  assetVersionId?: string,
): { url: string | null; missing: boolean } {
  const canStreamBytes = Boolean(
    typeof getOptionalHairuiboApi()?.readAssetVersionBytes === 'function' &&
    projectId &&
    assetId &&
    assetVersionId,
  );
  const legacyMedia = usePortfolioMedia(
    store,
    canStreamBytes ? undefined : assetId,
    canStreamBytes ? undefined : assetVersionId,
  );
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [blobMissing, setBlobMissing] = useState(false);
  useEffect(() => {
    if (!canStreamBytes || !projectId || !assetId || !assetVersionId) {
      setBlobUrl(null);
      setBlobMissing(false);
      return;
    }
    let alive = true;
    let createdUrl: string | null = null;
    setBlobUrl(null);
    setBlobMissing(false);
    void readMedia(projectId, assetId, assetVersionId)
      .then((blob) => {
        if (!alive) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (alive) setBlobMissing(true);
      });
    return () => {
      alive = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [canStreamBytes, projectId, assetId, assetVersionId]);
  if (canStreamBytes) {
    return { url: blobUrl, missing: blobMissing };
  }
  return {
    url: legacyMedia.value?.mimeType.startsWith('video/') ? legacyMedia.value.url : null,
    missing: legacyMedia.missing,
  };
}
export interface PortfolioVideoDirectorRefContext {
  readonly segmentId: string | null;
  readonly segmentLabel?: string;
  readonly isComparingOtherSegment: boolean;
}
export function PortfolioVideo({
  state,
  store,
  title = '视频区域',
  sceneMode = false,
  embedDirectorReference = true,
  onDirectorRefChange,
}: PortfolioViewProps & {
  title?: string;
  sceneMode?: boolean;
  embedDirectorReference?: boolean;
  onDirectorRefChange?: (context: PortfolioVideoDirectorRefContext) => void;
}): React.ReactElement {
  const projectId = state.project?.projectId ?? '';
  const divisionId = state.navigation?.actOrEpisodeId ?? '';
  const selectedSegmentId = state.navigation?.selectedSegmentId ?? null;
  const isMovieWork =
    state.production?.state.works.find((item) => item.id === state.navigation?.workId)?.kind ===
    'MOVIE';
  const disabled = portfolioDisabled(state);
  const feedback = useOptionalFeedback();
  const toast = (message: string): void => {
    feedback?.toast(message);
  };
  const segments = useMemo(
    () =>
      (state.production?.state.segments ?? [])
        .filter((item) => item.actOrEpisodeId === divisionId && item.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order),
    [state.production?.state.segments, divisionId],
  );
  const [viewMode, setViewMode] = useState<'SEGMENT' | 'SCENE'>('SEGMENT');
  const [previewSegmentId, setPreviewSegmentId] = useState<string | null>(selectedSegmentId);
  const [isLocked, setIsLocked] = useState(false);
  const [clips, setClips] = useState<PortfolioVideoClipEntry[]>(() =>
    loadSceneVideoClips(projectId, divisionId),
  );
  const [tasks, setTasks] = useState<PortfolioVideoTask[]>(() =>
    loadSceneVideoTasks(projectId, divisionId),
  );
  const [queueTab, setQueueTab] = useState<VideoQueueTab>('pending');
  const [selectedTakeId, setSelectedTakeId] = useState('');
  const [playlistQueue, setPlaylistQueue] = useState<readonly SceneVideoPlaylistItem[] | null>(
    null,
  );
  const [playlistIndex, setPlaylistIndex] = useState(0);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [customTaskOpen, setCustomTaskOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [comfyConnection, setComfyConnection] = useState<ComfyConnectionView | null>(null);
  const [videoPreset, setVideoPreset] = useState<VideoPreview['preset']>(null);
  const [previewTaskIds, setPreviewTaskIds] = useState<readonly string[]>([]);
  const [activeJobStage, setActiveJobStage] = useState<string | null>(null);
  const batchCancelRef = useRef(false);
  const mountedRef = useRef(true);
  const activeScopeRef = useRef({ projectId, divisionId });
  activeScopeRef.current = { projectId, divisionId };
  useEffect(() => {
    mountedRef.current = true;
    const comfyApi = getOptionalHairuiboApi()?.comfyui;
    if (!comfyApi || typeof comfyApi.STATE !== 'function') {
      return () => {
        mountedRef.current = false;
      };
    }
    void comfyApi
      .STATE({})
      .then((view) => {
        if (mountedRef.current) setComfyConnection(view);
      })
      .catch(() => undefined);
    const unsub =
      typeof comfyApi.onStateChanged === 'function'
        ? comfyApi.onStateChanged((view) => {
            if (mountedRef.current) setComfyConnection(view);
          })
        : () => undefined;
    let alive = true;
    if (typeof comfyApi.COLAB === 'function') {
      void comfyApi.COLAB({ op: 'GET_STATE' })
        .then((view) => { if (alive) setVideoPreset(activeVideoPreset(view)); })
        .catch(() => undefined);
    }
    const unlistenColab = typeof comfyApi.onColabChanged === 'function'
      ? comfyApi.onColabChanged((view) => setVideoPreset(activeVideoPreset(view)))
      : () => undefined;
    return () => {
      alive = false;
      mountedRef.current = false;
      unsub();
      unlistenColab();
    };
  }, []);
  const comfyConnected = comfyConnection?.status === 'CONNECTED';
  const comfyEndpointDisplay = comfyConnection?.endpoint ?? null;
  useEffect(() => {
    const sync = () => {
      setClips(loadSceneVideoClips(projectId, divisionId));
      setTasks(loadSceneVideoTasks(projectId, divisionId));
      void refreshSources();
    };
    portfolioVideoResultsChanged.addEventListener('change', sync);
    return () => portfolioVideoResultsChanged.removeEventListener('change', sync);
  }, [projectId, divisionId, store]);
  useEffect(() => {
    setClips(loadSceneVideoClips(projectId, divisionId));
    setTasks(loadSceneVideoTasks(projectId, divisionId));
    setPlaylistQueue(null);
    setPlaylistIndex(0);
    setSelectedTakeId('');
    setPreviewTaskIds([]);
  }, [projectId, divisionId]);
  useEffect(() => {
    if (segments.length === 0) {
      setPreviewSegmentId(selectedSegmentId);
      return;
    }
    if (!isLocked) {
      setPreviewSegmentId(selectedSegmentId ?? segments[0]?.id ?? null);
      return;
    }
    if (previewSegmentId && !segments.some((item) => item.id === previewSegmentId)) {
      setPreviewSegmentId(selectedSegmentId ?? segments[0]?.id ?? null);
      setIsLocked(false);
    }
  }, [isLocked, selectedSegmentId, previewSegmentId, segments]);
  const activePreviewSegment =
    segments.find((item) => item.id === previewSegmentId) ??
    segments.find((item) => item.id === selectedSegmentId) ??
    segments[0] ??
    null;
  const activePreviewId = activePreviewSegment?.id ?? selectedSegmentId ?? '';
  const coverage = useMemo(
    () => buildSceneVideoCoverage(segments, clips, state),
    [segments, clips, state],
  );
  const fullSceneClips = useMemo(() => sceneLevelClips(clips), [clips]);
  const segmentTakes = useMemo<StageTake[]>(() => {
    const takes: StageTake[] = [];
    if (!activePreviewId) return takes;
    for (const clip of clipsForSegment(clips, activePreviewId)) {
      takes.push({
        id: clip.id,
        kind: 'CLIP',
        label: clip.label,
        assetId: clip.assetId,
        ...(clip.assetVersionId ? { assetVersionId: clip.assetVersionId } : {}),
        removableClipId: clip.id,
      });
    }
    const backend = resolveSegmentBackendResult(state, activePreviewId);
    if (backend) {
      takes.push({
        id: backend.binding.resultId,
        kind: 'RESULT',
        label: backend.adopted ? '当前生成结果' : '生成结果',
        ...(backend.status === 'SUCCEEDED' && !backend.sourceGap && backend.binding.assetId
          ? {
              assetId: backend.binding.assetId,
              ...(backend.binding.assetVersionId
                ? { assetVersionId: backend.binding.assetVersionId }
                : {}),
            }
          : {}),
        ...(backend.status === 'FAILED'
          ? { failedText: backend.binding.failure || '生成失败记录' }
          : backend.sourceGap || backend.status === 'MISSING'
            ? { failedText: '视频文件已移除' }
            : {}),
      });
    }
    return takes;
  }, [activePreviewId, clips, state]);
  const activePlaylist = playlistQueue ?? coverage.playlist;
  const activePlaylistItem =
    viewMode === 'SCENE' && playlistQueue && activePlaylist.length > 0
      ? activePlaylist[Math.min(playlistIndex, activePlaylist.length - 1)]
      : undefined;
  const activeSceneTake = useMemo<StageTake | null>(() => {
    if (activePlaylistItem) {
      return {
        id: activePlaylistItem.id,
        kind: activePlaylistItem.sourceKind,
        label: activePlaylistItem.label,
        assetId: activePlaylistItem.assetId,
        ...(activePlaylistItem.assetVersionId
          ? { assetVersionId: activePlaylistItem.assetVersionId }
          : {}),
      };
    }
    if (fullSceneClips.length > 0) {
      const picked =
        fullSceneClips.find((item) => item.id === selectedTakeId) ?? fullSceneClips[0]!;
      return {
        id: picked.id,
        kind: 'CLIP',
        label: picked.label,
        assetId: picked.assetId,
        ...(picked.assetVersionId ? { assetVersionId: picked.assetVersionId } : {}),
        removableClipId: picked.id,
      };
    }
    return null;
  }, [activePlaylistItem, fullSceneClips, selectedTakeId]);
  const activeTake: StageTake | null =
    viewMode === 'SCENE'
      ? activeSceneTake
      : (segmentTakes.find((item) => item.id === selectedTakeId) ?? segmentTakes[0] ?? null);
  const stageVideo = usePortfolioVideoSource(
    store,
    projectId,
    activeTake?.assetId,
    activeTake?.assetVersionId,
  );
  const activePendingKeys = useMemo(
    () =>
      new Set(
        tasks
          .filter((item) => item.status === 'pending' || item.status === 'running')
          .map((item) => videoTaskDedupeKey(item.scope, item.segmentIds)),
      ),
    [tasks],
  );
  const refreshSources = async (): Promise<void> => {
    if (!projectId) return;
    try {
      const fresh = await store.api.portfolio.LOAD(store.scope());
      if (store.getState().project?.projectId === projectId) {
        store.update({ sources: fresh.sources });
      }
    } catch {
      /* Best-effort refresh after import. */
    }
  };
  const handleEnqueueTasks = (
    inputs: readonly PortfolioVideoTaskDraftInput[],
    preview: VideoPreview | null = null,
  ): void => {
    if (!projectId || !divisionId || inputs.length === 0) return;
    const res = enqueueSceneVideoTasks(projectId, divisionId, inputs.map((input) => ({
      ...input,
      aspectRatio: input.aspectRatio ?? defaultVideoAspectRatio(state),
    })));
    setTasks(res.tasks);
    setQueueTab('pending');
    if (preview && comfyConnected && res.addedCount === 1) {
      const task = res.tasks.at(-1);
      if (task) void runSingleTask(task.id, preview);
      return;
    }
    if (res.addedCount > 0) {
      toast(
        res.skippedCount > 0
          ? `已加入 ${res.addedCount} 个任务到「待生成」（跳过 ${res.skippedCount} 个已在队列中的任务）`
          : res.addedCount === 1
            ? `已加入待生成：${inputs[0]!.label ?? '视频任务'}`
            : `已加入 ${res.addedCount} 个任务到「待生成」`,
      );
    } else if (res.skippedCount > 0) {
      toast('所选范围已在「待生成」列表中');
    }
  };
  const handleLocateScope = (
    scope: PortfolioVideoClipScope,
    segmentIds: readonly string[],
    takeId?: string,
  ): void => {
    setPlaylistQueue(null);
    if (scope === 'SCENE') {
      setViewMode('SCENE');
      setSelectedTakeId(takeId ?? '');
      return;
    }
    setViewMode('SEGMENT');
    const targetId = segmentIds[0];
    if (targetId) {
      setPreviewSegmentId(targetId);
      setIsLocked(Boolean(selectedSegmentId && targetId !== selectedSegmentId));
    }
    setSelectedTakeId(takeId ?? '');
  };
  const runSingleTask = async (
    taskId: string,
    preview: VideoPreview,
  ): Promise<'SUCCEEDED' | 'FAILED' | 'CANCELLED'> => {
    const isMounted = (): boolean =>
      mountedRef.current &&
      activeScopeRef.current.projectId === projectId &&
      activeScopeRef.current.divisionId === divisionId;
    const comfyApi = getOptionalHairuiboApi()?.comfyui;
    if (!comfyApi || !projectId || !divisionId || !comfyConnected) {
      toast('请先连接 Colab 或 ComfyUI 服务后再生成视频');
      return 'FAILED';
    }
    const task = loadSceneVideoTasks(projectId, divisionId).find((item) => item.id === taskId);
    if (!task || task.status === 'running' || task.status === 'done') return 'FAILED';
    if (preview.issues.length || preview.request.projectId !== projectId) {
      toast(preview.issues[0] ?? '当前作品已切换，请重新预览。');
      return 'FAILED';
    }
    if (typeof comfyApi.COLAB === 'function') {
      try {
        const currentPreset = activeVideoPreset(await comfyApi.COLAB({ op: 'GET_STATE' }));
        if (currentPreset !== preview.preset) {
          if (isMounted()) setVideoPreset(currentPreset);
          toast('Colab 套餐已变化，请重新预览后再提交。');
          return 'FAILED';
        }
      } catch {
        toast('暂时无法核对 Colab 套餐，请重连后确认。');
        return 'FAILED';
      }
    }
    if (!isMounted()) return 'CANCELLED';
    if (loadSceneVideoTasks(projectId, divisionId).find((item) => item.id === taskId)?.status === 'running')
      return 'FAILED';
    let jobId: string = crypto.randomUUID();
    let running = { ...task, jobId };
    setTasks(markSceneVideoTaskStatus(projectId, divisionId, taskId, 'running', { jobId }));
    setActiveJobStage(`准备提交：${task.label}`);
    try {
      const job = await comfyApi.GENERATE_VIDEO({ ...preview.request, jobId });
      if (job.jobId !== jobId) {
        jobId = job.jobId;
        running = { ...task, jobId };
        markSceneVideoTaskStatus(projectId, divisionId, taskId, 'running', { jobId });
      }
      applyPortfolioVideoStatus(projectId, divisionId, running, job);
    } catch {
      updateSceneVideoTaskStage(projectId, divisionId, taskId, '提交连接中断，正在检查原任务…');
    }
    while (isMounted()) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (!isMounted()) break;
      const current = loadSceneVideoTasks(projectId, divisionId).find((item) => item.id === taskId);
      if (current?.status === 'done' && current.resultClipId) {
        setPlaylistQueue(null);
        setSelectedTakeId(current.resultClipId);
        if (task.scope === 'SCENE') setViewMode('SCENE');
        else {
          setViewMode('SEGMENT');
          const firstSegment = task.segmentIds[0];
          if (firstSegment) {
            setPreviewSegmentId(firstSegment);
            if (firstSegment !== selectedSegmentId) setIsLocked(true);
          }
        }
        setActiveJobStage(null);
        toast(`已生成成片：${task.label}`);
        return 'SUCCEEDED';
      }
      if (!current || current.jobId !== jobId || current.status !== 'running') {
        setActiveJobStage(null);
        if (current?.errorMessage) toast(current.errorMessage);
        return current?.status === 'failed' ? 'FAILED' : 'CANCELLED';
      }
      const job = await pollPortfolioVideoTask(comfyApi, projectId, divisionId, current);
      if (isMounted() && job) setActiveJobStage(job.stageLabel);
    }
    return 'CANCELLED';
  };
  const runReviewedTasks = async (
    entries: readonly { taskId: string; preview: VideoPreview }[],
  ): Promise<void> => {
    const shouldStopBatch = (): boolean => !mountedRef.current || batchCancelRef.current;
    batchCancelRef.current = false;
    for (const { taskId, preview } of entries) {
      if (shouldStopBatch()) break;
      const outcome = await runSingleTask(taskId, preview);
      if (outcome === 'CANCELLED') break;
    }
  };
  const queuedPreviews = useMemo(() => {
    if (!previewTaskIds.length) return [];
    const frames = buildSceneSegmentFramesMap(
      state.production?.state,
      divisionId,
      state.sources?.assets,
      projectId,
    );
    return previewTaskIds.flatMap((taskId) => {
      const task = tasks.find((item) => item.id === taskId);
      if (!task || task.status === 'running' || task.status === 'done') return [];
      const aspectRatio = task.aspectRatio ?? '16:9';
      return [{ taskId, preview: buildVideoPreview(state, task, frames, aspectRatio, videoPreset) }];
    });
  }, [previewTaskIds, tasks, projectId, divisionId, state, videoPreset]);
  const handleCancelRunningTask = async (taskId: string): Promise<void> => {
    batchCancelRef.current = true;
    const api = getOptionalHairuiboApi();
    const task = loadSceneVideoTasks(projectId, divisionId).find((item) => item.id === taskId);
    const cancel = task?.engine === 'TELA' ? api?.tela?.CANCEL_JOB : api?.comfyui?.CANCEL_VIDEO;
    if (!cancel || !task?.jobId) {
      toast('暂时无法取消任务，请检查原引擎的连接状态。');
      return;
    }
    try {
      const job = await cancel({ jobId: task.jobId, projectId });
      setActiveJobStage(applyPortfolioVideoStatus(projectId, divisionId, task, job).stageLabel);
    } catch (error) {
      toast(error instanceof Error ? error.message : '暂时无法取消原云端任务。');
    }
  };
  const isComparingOtherSegment = Boolean(
    viewMode === 'SEGMENT' &&
    selectedSegmentId &&
    activePreviewId &&
    activePreviewId !== selectedSegmentId,
  );
  const stageBadgeLabel =
    viewMode === 'SCENE'
      ? playlistQueue && activePlaylistItem
        ? `连播 ${Math.min(playlistIndex + 1, activePlaylist.length)}/${activePlaylist.length} · ${activePlaylistItem.label}`
        : activeTake?.label
      : activeTake?.kind === 'CLIP'
        ? activeTake.label
        : activePreviewSegment
          ? `第${activePreviewSegment.order + 1}段 · ${activePreviewSegment.durationSeconds}s`
          : undefined;
  const refSegmentId =
    viewMode === 'SCENE' && activePlaylistItem?.primarySegmentId
      ? activePlaylistItem.primarySegmentId
      : activePreviewId || selectedSegmentId;
  const refSegment = segments.find((item) => item.id === refSegmentId);
  const refSegmentLabel = refSegment
    ? `第${refSegment.order + 1}段 · ${refSegment.durationSeconds}s`
    : undefined;
  useEffect(() => {
    onDirectorRefChange?.({
      segmentId: refSegmentId ?? null,
      ...(refSegmentLabel ? { segmentLabel: refSegmentLabel } : {}),
      isComparingOtherSegment,
    });
  }, [onDirectorRefChange, refSegmentId, refSegmentLabel, isComparingOtherSegment]);
  const activeTakeList =
    viewMode === 'SCENE' && !playlistQueue
      ? fullSceneClips.map((c) => ({ id: c.id, label: c.label }))
      : viewMode === 'SEGMENT'
        ? segmentTakes.map((t) => ({ id: t.id, label: t.label }))
        : [];
  return (
    <section className="pf-video" aria-label="视频区域">
      <header className="pf-video-header">
        <div className="pf-video-title-group">
          <h3>{title}</h3>
          <span className="pf-video-readiness">
            {fullSceneClips.length > 0 && segments.length > 0
              ? `整场已导入 · ${coverage.readySegmentIds.size}/${segments.length} 段`
              : fullSceneClips.length > 0
                ? '整场已导入'
                : segments.length > 0
                  ? `已就绪 ${coverage.readySegmentIds.size}/${segments.length} 段`
                  : '暂无视频'}
          </span>
        </div>
        <div className="pf-seg-switch" role="group" aria-label="视频预览模式">
          <button
            type="button"
            data-od-id="pf-video-mode-segment"
            aria-pressed={viewMode === 'SEGMENT'}
            onClick={() => {
              setViewMode('SEGMENT');
              setPlaylistQueue(null);
            }}
          >
            单段对照
          </button>
          <button
            type="button"
            data-od-id="pf-video-mode-scene"
            aria-pressed={viewMode === 'SCENE'}
            onClick={() => {
              setViewMode('SCENE');
              setSelectedTakeId('');
            }}
          >
            整场成片
          </button>
        </div>
      </header>
      {viewMode === 'SEGMENT' && segments.length > 0 && (
        <div className="pf-video-compare-bar">
          <SegmentTilePicker
            compact
            ariaLabel="视频预览段次"
            dataOdId="pf-video-segment-select"
            value={activePreviewId}
            options={segments.map((seg) => {
              const ready = coverage.readySegmentIds.has(seg.id);
              return {
                value: seg.id,
                label: String(seg.order + 1),
                ...(ready ? { status: 'ready' as const } : {}),
                title: `第 ${seg.order + 1} 段${ready ? ' · 已有视频' : ''}`,
              };
            })}
            onChange={(nextId) => {
              setViewMode('SEGMENT');
              setPlaylistQueue(null);
              setIsLocked(Boolean(selectedSegmentId && nextId !== selectedSegmentId));
              setPreviewSegmentId(nextId);
              setSelectedTakeId('');
            }}
          />
        </div>
      )}
      <div className={stageVideo.url ? 'pf-video-preview' : 'pf-video-preview is-empty'}>
        {stageBadgeLabel && (
          <span className="pf-video-stage-badge" title={stageBadgeLabel}>
            {stageBadgeLabel}
          </span>
        )}
        {stageVideo.url ? (
          <video
            key={stageVideo.url}
            src={stageVideo.url}
            controls
            autoPlay={Boolean(playlistQueue)}
            preload="metadata"
            aria-label="视频结果预览"
            onEnded={() => {
              if (!playlistQueue) return;
              if (playlistIndex + 1 < playlistQueue.length) {
                setPlaylistIndex((cur) => cur + 1);
              } else {
                setPlaylistQueue(null);
                setPlaylistIndex(0);
              }
            }}
          />
        ) : (
          <div className="pf-video-empty-inner">
            <span className="pf-video-play-ring" aria-hidden="true">
              <Icon name="play" size={18} />
            </span>
            <p>
              {activeTake?.failedText
                ? activeTake.failedText
                : stageVideo.missing
                  ? '视频文件已移除'
                  : activeTake?.assetId
                    ? '视频载入中…'
                    : viewMode === 'SCENE' && coverage.playlist.length > 0
                      ? `暂无完整成片 · 已有 ${coverage.readySegmentIds.size} 段可连播`
                      : viewMode === 'SCENE'
                        ? '尚未导入整场成片'
                        : activePreviewSegment
                          ? `第${activePreviewSegment.order + 1}段尚无视频`
                          : '尚无视频结果'}
            </p>
            {viewMode === 'SCENE' && !playlistQueue && coverage.playlist.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => {
                  setPlaylistQueue(coverage.playlist);
                  setPlaylistIndex(0);
                }}
              >
                顺序连播 {coverage.playlist.length} 段
              </button>
            )}
          </div>
        )}
      </div>
      {(activeTakeList.length > 1 || activeTake?.removableClipId || playlistQueue) && (
        <div className="pf-video-clip-bar">
          {playlistQueue ? (
            <>
              <span className="muted">
                连播进度：{Math.min(playlistIndex + 1, playlistQueue.length)} /{' '}
                {playlistQueue.length}
              </span>
              <div className="pf-video-clip-bar-actions">
                <button
                  type="button"
                  disabled={playlistIndex <= 0}
                  onClick={() => setPlaylistIndex((cur) => Math.max(0, cur - 1))}
                >
                  上一段
                </button>
                <button
                  type="button"
                  disabled={playlistIndex + 1 >= playlistQueue.length}
                  onClick={() =>
                    setPlaylistIndex((cur) => Math.min(playlistQueue.length - 1, cur + 1))
                  }
                >
                  下一段
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaylistQueue(null);
                    setPlaylistIndex(0);
                  }}
                >
                  退出连播
                </button>
              </div>
            </>
          ) : (
            <>
              {activeTakeList.length > 1 ? (
                <select
                  aria-label="切换视频版本"
                  value={activeTake?.id ?? ''}
                  onChange={(event) => setSelectedTakeId(event.target.value)}
                >
                  {activeTakeList.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="muted pf-video-clip-name" title={activeTake?.label}>
                  {activeTake?.label}
                </span>
              )}
              {activeTake?.removableClipId && (
                <button
                  type="button"
                  className="pf-video-clip-remove"
                  title="仅从本场预览槽解绑，不删除项目资产库视频文件"
                  onClick={() => {
                    const next = removeSceneVideoClip(
                      projectId,
                      divisionId,
                      activeTake.removableClipId!,
                    );
                    setClips(next);
                    setSelectedTakeId('');
                  }}
                >
                  移除记录
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="pf-video-studio" data-od-id="pf-video-studio" aria-label="视频生成与合成控制">
        <div className="pf-video-action-grid">
          <button
            type="button"
            className="pf-primary-btn pf-video-gen-btn"
            data-od-id="pf-video-generate-btn"
            disabled={disabled || segments.length === 0}
            onClick={() => setGenerateOpen(true)}
          >
            <Icon name="video" size={14} />
            <span>生成视频</span>
          </button>
          <button
            type="button"
            className="pf-video-io-btn"
            data-od-id="pf-video-import-btn"
            disabled={disabled}
            onClick={() => setImportOpen(true)}
          >
            <Icon name="upload" size={14} />
            <span>导入视频</span>
          </button>
          <button
            type="button"
            className="pf-video-io-btn"
            data-od-id="pf-video-compose-btn"
            disabled={disabled || segments.length === 0}
            onClick={() => setComposeOpen(true)}
          >
            <Icon name="film" size={14} />
            <span>
              一键合成
              {segments.length > 0 ? ` (${coverage.readySegmentIds.size}/${segments.length})` : ''}
            </span>
          </button>
        </div>
      </div>
      <PortfolioVideoTaskPanel
        state={state}
        segments={segments}
        tasks={tasks}
        clips={clips}
        activeTab={queueTab}
        disabled={disabled}
        comfyConnected={comfyConnected}
        comfyEndpointDisplay={comfyEndpointDisplay}
        activeJobStage={activeJobStage}
        onTabChange={setQueueTab}
        onOpenCustomTask={() => setCustomTaskOpen(true)}
        onRunTask={(taskId) => setPreviewTaskIds([taskId])}
        onRunAllPending={() => setPreviewTaskIds(tasks
          .filter((item) => item.status === 'pending').map((item) => item.id))}
        onCancelTask={(taskId) => void handleCancelRunningTask(taskId)}
        onLocateScope={handleLocateScope}
        onMoveTask={(taskId, direction) =>
          setTasks(moveSceneVideoTask(projectId, divisionId, taskId, direction))
        }
        onRemoveTask={(taskId) => setTasks(removeSceneVideoTask(projectId, divisionId, taskId))}
        onClearPending={() => setTasks(clearPendingSceneVideoTasks(projectId, divisionId))}
        onClearDoneTasks={() => setTasks(clearDoneSceneVideoTasks(projectId, divisionId))}
        onRemoveClip={(clipId) => {
          const next = removeSceneVideoClip(projectId, divisionId, clipId);
          setClips(next);
          setSelectedTakeId('');
        }}
      />
      {sceneMode && embedDirectorReference && (
        <PortfolioDirectorReference
          state={state}
          segmentId={refSegmentId}
          {...(refSegmentLabel ? { segmentLabel: refSegmentLabel } : {})}
          isComparingOtherSegment={isComparingOtherSegment}
        />
      )}
      {generateOpen && (
        <PortfolioVideoGenerateModal
          state={state}
          projectId={projectId}
          divisionId={divisionId}
          segments={segments}
          defaultSegmentId={activePreviewId || selectedSegmentId}
          connected={comfyConnected}
          preset={videoPreset}
          onEnqueue={(draft, preview) => handleEnqueueTasks([draft], preview)}
          onClose={() => setGenerateOpen(false)}
        />
      )}
      {queuedPreviews.length > 0 && (
        <PortfolioModal title="确认待生成任务" wide onClose={() => setPreviewTaskIds([])}>
          <div className="pf-video-modal-body">
            {queuedPreviews.map(({ taskId, preview }) => (
              <div key={taskId}>
                <strong>{preview.request.label}</strong>
                <VideoRequestPreview preview={preview} />
              </div>
            ))}
            <div className="foot">
              <button type="button" className="btn btn-secondary" onClick={() => setPreviewTaskIds([])}>取消</button>
              <button type="button" className="btn btn-primary" data-od-id="pf-video-confirm-queue"
                disabled={!comfyConnected || queuedPreviews.some(({ preview }) => preview.issues.length > 0)}
                onClick={() => {
                  setPreviewTaskIds([]);
                  void runReviewedTasks(queuedPreviews);
                }}>
                确认并开始生成
              </button>
            </div>
          </div>
        </PortfolioModal>
      )}
      {customTaskOpen && (
        <PortfolioVideoCustomTaskModal
          state={state}
          projectId={projectId}
          divisionId={divisionId}
          segments={segments}
          readySegmentIds={coverage.readySegmentIds}
          pendingKeys={activePendingKeys}
          onConfirm={(inputs) => handleEnqueueTasks(inputs)}
          onClose={() => setCustomTaskOpen(false)}
        />
      )}
      {importOpen && (
        <PortfolioVideoImportModal
          state={state}
          projectId={projectId}
          segments={segments}
          defaultSegmentId={activePreviewId || selectedSegmentId}
          onRefreshSources={refreshSources}
          onImported={(clip) => {
            const next = addSceneVideoClip(projectId, divisionId, clip);
            setClips(next);
            setPlaylistQueue(null);
            setSelectedTakeId(clip.id);
            const workId = state.navigation?.workId;
            const filmApi = (
              window.hairuiboAPI as unknown as {
                film?: { createDailiesTake?: (req: Record<string, unknown>) => Promise<unknown> };
              }
            )?.film;
            if (isMovieWork && workId && typeof filmApi?.createDailiesTake === 'function') {
              void filmApi
                .createDailiesTake({
                  projectId,
                  workId,
                  divisionId,
                  segmentId: clip.segmentIds[0] ?? null,
                  segmentIds: [...clip.segmentIds],
                  scope: clip.scope,
                  assetId: clip.assetId,
                  ...(clip.assetVersionId ? { assetVersionId: clip.assetVersionId } : {}),
                  label: clip.label,
                  sourceKind: 'IMPORTED',
                  mimeType: clip.mimeType,
                  autoCircleIfFirst: true,
                })
                .catch(() => undefined);
            }
            if (clip.scope === 'SCENE') {
              setViewMode('SCENE');
            } else {
              setViewMode('SEGMENT');
              const firstSegId = clip.segmentIds[0];
              if (firstSegId) {
                setPreviewSegmentId(firstSegId);
                if (firstSegId !== selectedSegmentId) setIsLocked(true);
              }
            }
          }}
          onClose={() => setImportOpen(false)}
        />
      )}
      {composeOpen && (
        <PortfolioVideoComposeModal
          projectId={isMovieWork ? projectId : undefined}
          workId={isMovieWork ? (state.navigation?.workId ?? undefined) : undefined}
          divisionId={isMovieWork ? divisionId : undefined}
          segments={segments}
          readySegmentIds={coverage.readySegmentIds}
          playlist={coverage.playlist}
          onStartPlaylistPreview={(scopedPlaylist) => {
            if (scopedPlaylist.length === 0) return;
            setViewMode('SCENE');
            setPlaylistQueue(scopedPlaylist);
            setPlaylistIndex(0);
          }}
          onComposed={
            isMovieWork
              ? (clip) => {
                  const next = addSceneVideoClip(projectId, divisionId, clip);
                  setClips(next);
                  setPlaylistQueue(null);
                  setSelectedTakeId(clip.id);
                  setViewMode('SCENE');
                }
              : undefined
          }
          onClose={() => setComposeOpen(false)}
        />
      )}
    </section>
  );
}
