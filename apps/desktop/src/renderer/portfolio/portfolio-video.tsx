import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import type { ComfyVideoReferenceAsset } from '@hairuibo/ipc-contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import { readMedia } from '../characters/AssetMedia';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { SegmentTilePicker } from '../shell/SegmentTilePicker';
import { usePortfolioMedia } from './portfolio-media';
import { PortfolioDirectorReference } from './portfolio-director-reference';
import { loadSceneSegmentFrames } from './portfolio-segment-frames';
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
import { portfolioDisabled, type PortfolioViewProps } from './portfolio-view-props';

const videoJobIds = new Map<string, string>();
const videoResultsChanged = new EventTarget();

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
    return () => {
      mountedRef.current = false;
      unsub();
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
    videoResultsChanged.addEventListener('change', sync);
    return () => videoResultsChanged.removeEventListener('change', sync);
  }, [projectId, divisionId, store]);

  useEffect(() => {
    setClips(loadSceneVideoClips(projectId, divisionId));
    setTasks(loadSceneVideoTasks(projectId, divisionId));
    setPlaylistQueue(null);
    setPlaylistIndex(0);
    setSelectedTakeId('');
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
    startNow = false,
  ): void => {
    if (!projectId || !divisionId || inputs.length === 0) return;
    const res = enqueueSceneVideoTasks(projectId, divisionId, inputs);
    setTasks(res.tasks);
    setQueueTab('pending');
    if (startNow && comfyConnected && res.addedCount === 1) {
      const task = res.tasks.at(-1);
      if (task) void runSingleTask(task.id);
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

  const resolveTaskPromptText = (task: PortfolioVideoTask): string => {
    const segById = new Map(segments.map((item) => [item.id, item]));
    const allBindings = state.production?.state.promptBindings ?? [];
    const versionsById = new Map(
      (state.sources?.promptHistory?.core.versions ?? []).map((item) => [item.id, item.prompt]),
    );
    const parts: string[] = [];
    for (const segId of task.segmentIds) {
      const seg = segById.get(segId);
      const candidates = allBindings.filter((b) => b.segmentId === segId && b.state !== 'ARCHIVED');
      const adopted = seg?.adoptedPromptBindingId
        ? candidates.find((b) => b.id === seg.adoptedPromptBindingId)
        : undefined;
      const picked = adopted ?? candidates[0];
      const text = picked ? (versionsById.get(picked.promptVersionId)?.trim() ?? '') : '';
      if (text) {
        parts.push(task.segmentIds.length > 1 && seg ? `[第 ${seg.order + 1} 段] ${text}` : text);
      }
    }
    return [parts.join('\n'), task.note.trim()].filter(Boolean).join('\n\n');
  };

  const resolveTaskReferences = (task: PortfolioVideoTask): ComfyVideoReferenceAsset[] => {
    const production = state.production?.state;
    if (!production) return [];
    const labels = new Map((state.sources?.assets ?? []).map((asset) => [asset.id, asset.label]));
    const ids = new Set<string>();
    for (const segmentId of task.segmentIds) {
      for (const id of portfolioSegmentAssetIds(production, segmentId)) ids.add(id);
      for (const binding of production.characterBindings) {
        if (binding.segmentId !== segmentId || binding.state === 'ARCHIVED') continue;
        for (const id of binding.selectedAssetIds) ids.add(id);
      }
    }
    return [...ids].map((assetId) => ({
      assetId,
      label: (labels.get(assetId) || '参考素材').slice(0, 160),
    }));
  };

  const runSingleTask = async (taskId: string): Promise<'SUCCEEDED' | 'FAILED' | 'CANCELLED'> => {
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
    if (!task || task.status === 'running') return 'FAILED';

    const promptText = resolveTaskPromptText(task);
    if (!promptText) {
      const msg = '所选片段尚未生成提示词，请先在提示词区编写或补充任务备注。';
      setTasks(
        markSceneVideoTaskStatus(projectId, divisionId, taskId, 'failed', { errorMessage: msg }),
      );
      toast(msg);
      return 'FAILED';
    }

    const framesMap = loadSceneSegmentFrames(projectId, divisionId);
    const firstSegId = task.segmentIds[0];
    const lastSegId = task.segmentIds.at(-1);
    const firstFrame = firstSegId ? framesMap[firstSegId]?.first : undefined;
    const lastFrame = lastSegId ? framesMap[lastSegId]?.last : undefined;

    const referenceAssets = resolveTaskReferences(task);
    setTasks(markSceneVideoTaskStatus(projectId, divisionId, taskId, 'running'));
    setActiveJobStage(`准备提交：${task.label}`);

    try {
      let job = await comfyApi.GENERATE_VIDEO({
        projectId,
        label: task.label,
        prompt: promptText,
        durationSeconds: Math.max(2, task.durationSeconds || 3),
        aspectRatio: '16:9',
        ...(firstFrame ? { firstFrameAssetId: firstFrame.assetId } : {}),
        ...(firstFrame?.assetVersionId
          ? { firstFrameAssetVersionId: firstFrame.assetVersionId }
          : {}),
        ...(lastFrame ? { lastFrameAssetId: lastFrame.assetId } : {}),
        ...(lastFrame?.assetVersionId ? { lastFrameAssetVersionId: lastFrame.assetVersionId } : {}),
        ...(referenceAssets.length ? { referenceAssets } : {}),
      });
      videoJobIds.set(taskId, job.jobId);
      updateSceneVideoTaskStage(projectId, divisionId, taskId, job.stageLabel);
      if (isMounted()) setActiveJobStage(job.stageLabel);

      while (job.status !== 'SUCCEEDED' && job.status !== 'FAILED' && job.status !== 'CANCELLED') {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        job = await comfyApi.VIDEO_STATUS({ jobId: job.jobId });
        updateSceneVideoTaskStage(projectId, divisionId, taskId, job.stageLabel);
        if (isMounted()) setActiveJobStage(job.stageLabel);
      }

      videoJobIds.delete(taskId);
      if (job.status === 'SUCCEEDED' && job.result) {
        const clipId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `vclip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const nextClips = addSceneVideoClip(projectId, divisionId, {
          id: clipId,
          scope: task.scope,
          segmentIds: [...task.segmentIds],
          label: task.label,
          assetId: job.result.assetId,
          assetVersionId: job.result.assetVersionId,
          mimeType: job.result.mimeType,
          source: 'GENERATED',
          createdAt: new Date().toISOString(),
        });
        const nextTasks = markSceneVideoTaskStatus(projectId, divisionId, taskId, 'done', {
          resultClipId: clipId,
        });
        videoResultsChanged.dispatchEvent(new Event('change'));
        if (!isMounted()) return 'SUCCEEDED';
        setClips(nextClips);
        setTasks(nextTasks);
        setPlaylistQueue(null);
        setSelectedTakeId(clipId);
        if (task.scope === 'SCENE') {
          setViewMode('SCENE');
        } else {
          setViewMode('SEGMENT');
          if (firstSegId) {
            setPreviewSegmentId(firstSegId);
            if (firstSegId !== selectedSegmentId) setIsLocked(true);
          }
        }
        setActiveJobStage(null);
        toast(`已生成成片：${task.label}`);
        return 'SUCCEEDED';
      }

      if (job.status === 'CANCELLED') {
        const updated = markSceneVideoTaskStatus(projectId, divisionId, taskId, 'cancelled');
        videoResultsChanged.dispatchEvent(new Event('change'));
        if (!isMounted()) return 'CANCELLED';
        setTasks(updated);
        setActiveJobStage(null);
        toast(`已取消：${task.label}`);
        return 'CANCELLED';
      }

      const errorMessage = job.errorMessage || '云端 ComfyUI 生成视频失败。';
      const updated = markSceneVideoTaskStatus(projectId, divisionId, taskId, 'failed', {
        errorMessage,
      });
      videoResultsChanged.dispatchEvent(new Event('change'));
      if (!isMounted()) return 'FAILED';
      setTasks(updated);
      setActiveJobStage(null);
      toast(errorMessage);
      return 'FAILED';
    } catch (error) {
      videoJobIds.delete(taskId);
      const errorMessage =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : '提交或轮询视频生成任务失败。';
      const updated = markSceneVideoTaskStatus(projectId, divisionId, taskId, 'failed', {
        errorMessage,
      });
      videoResultsChanged.dispatchEvent(new Event('change'));
      if (isMounted()) {
        setTasks(updated);
        setActiveJobStage(null);
        toast(errorMessage);
      }
      return 'FAILED';
    }
  };

  const handleRunAllPending = async (): Promise<void> => {
    if (!projectId || !divisionId) return;
    const shouldStopBatch = (): boolean => !mountedRef.current || batchCancelRef.current;
    batchCancelRef.current = false;
    const pendingIds = loadSceneVideoTasks(projectId, divisionId)
      .filter((item) => item.status === 'pending')
      .map((item) => item.id);
    for (const id of pendingIds) {
      if (shouldStopBatch()) break;
      const outcome = await runSingleTask(id);
      if (outcome === 'CANCELLED') break;
    }
  };

  const handleCancelRunningTask = async (taskId: string): Promise<void> => {
    batchCancelRef.current = true;
    const comfyApi = getOptionalHairuiboApi()?.comfyui;
    const jobId = videoJobIds.get(taskId);
    if (comfyApi && jobId) {
      await comfyApi.CANCEL_VIDEO({ jobId }).catch(() => undefined);
    }
    if (projectId && divisionId) {
      setTasks(markSceneVideoTaskStatus(projectId, divisionId, taskId, 'cancelled'));
    }
    setActiveJobStage(null);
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
        onRunTask={(taskId) => {
          batchCancelRef.current = false;
          void runSingleTask(taskId);
        }}
        onRunAllPending={() => void handleRunAllPending()}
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
          onEnqueue={(draft, startNow) => handleEnqueueTasks([draft], startNow)}
          onClose={() => setGenerateOpen(false)}
        />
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
          segments={segments}
          readySegmentIds={coverage.readySegmentIds}
          playlist={coverage.playlist}
          onStartPlaylistPreview={(scopedPlaylist) => {
            if (scopedPlaylist.length === 0) return;
            setViewMode('SCENE');
            setPlaylistQueue(scopedPlaylist);
            setPlaylistIndex(0);
          }}
          onClose={() => setComposeOpen(false)}
        />
      )}
    </section>
  );
}
