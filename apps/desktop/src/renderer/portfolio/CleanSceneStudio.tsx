import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AssemblyClipDto,
  AssemblyCutDto,
  DailiesTakeDto,
  FilmProductionApi,
  ReplaceAssemblyClipInputDto,
  SceneDpLockAspectRatio,
  SceneDpLockDofStyle,
  SceneDpLockDto,
} from '@hairuibo/ipc-contracts';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import { portfolioSegmentAssetIds, type PortfolioSegment } from '@hairuibo/portfolio-domain';
import type { PortfolioCharacterView } from '@hairuibo/portfolio-production';
import { readMedia } from '../characters/AssetMedia';
import {
  buildUniformSegmentDurations,
  planSceneSegmentsWithAi,
} from '../prompt-workspace/scene-auto-segment';
import { NleExportDialog } from '../shared/NleExportDialog';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import {
  loadFilmShootingMode,
  saveFilmShootingMode,
  type FilmShootingMode,
} from './film-pipeline/PortfolioFilmStepper';
import { PortfolioCharacterEditor } from './portfolio-character-editor';
import { PortfolioPortrait, usePortfolioMedia } from './portfolio-media';
import { PortfolioConfirmModal, PortfolioModal } from './portfolio-modal';
import { displayedSegmentPrompt, partitionSegmentPromptBindings } from './portfolio-prompt-panel';
import { PortfolioSegmentAssets } from './portfolio-segment-assets';
import { PortfolioSegmentDurationEditor } from './portfolio-segment-duration-editor';
import { loadSceneSegmentFrames } from './portfolio-segment-frames';
import { regeneratePortfolioSegmentInPlace } from './portfolio-segment-regenerate';
import {
  addSceneVideoClip,
  clipsForSegment,
  loadSceneVideoClips,
  resolveSegmentBackendResult,
  type PortfolioVideoClipEntry,
} from './portfolio-video-clips';
import {
  activeVideoPreset,
  buildVideoPreview,
  defaultVideoAspectRatio,
  type VideoPreview,
} from './portfolio-video-preview';
import {
  applyPortfolioVideoStatus,
  pollPortfolioVideoTask,
  portfolioVideoResultsChanged,
} from './portfolio-video-recovery';
import {
  enqueueSceneVideoTasks,
  loadSceneVideoTasks,
  markSceneVideoTaskStatus,
  updateSceneVideoTaskStage,
  type PortfolioVideoTask,
} from './portfolio-video-tasks';
import { durationLabel, portfolioDisabled, type PortfolioViewProps } from './portfolio-view-props';
import './clean-scene-studio.css';

export interface CleanSceneHeaderProps {
  readonly sceneIndex: number;
  readonly totalScenes: number;
  readonly sceneTitle: string;
  readonly sceneFacts?: string;
  readonly previousSceneId?: string | null;
  readonly saveStatusText?: string;
  readonly onStepScene?: (offset: number) => void;
  readonly onOpenWriting?: () => void;
}

interface UnifiedShotTake {
  readonly id: string;
  readonly takeId?: string;
  readonly assetId: string;
  readonly assetVersionId?: string | null;
  readonly label: string;
  readonly isCircleTake: boolean;
  readonly durationMs: number | null;
}

interface MoodQuickPreset {
  readonly id: string;
  readonly label: string;
  readonly keyLightDirection: string;
  readonly contrastRatio: string;
  readonly colorTempKelvin: number;
  readonly lutPresetId: string;
  readonly defaultFocalMm: number;
  readonly dofStyle: SceneDpLockDofStyle;
}

const MOOD_QUICK_PRESETS: readonly MoodQuickPreset[] = [
  {
    id: 'noir-realism',
    label: '冷峻写实 4800K',
    keyLightDirection: '侧逆冷光 45°',
    contrastRatio: '1:4',
    colorTempKelvin: 4800,
    lutPresetId: 'teal-orange-noir',
    defaultFocalMm: 35,
    dofStyle: 'SHALLOW',
  },
  {
    id: 'warm-film',
    label: '温暖胶片 3600K',
    keyLightDirection: '窗户柔顺光',
    contrastRatio: '1:2',
    colorTempKelvin: 3600,
    lutPresetId: 'kodak-2383-warm',
    defaultFocalMm: 50,
    dofStyle: 'SHALLOW',
  },
  {
    id: 'cyber-suspense',
    label: '赛博悬疑 5600K',
    keyLightDirection: '霓虹双色轮廓光',
    contrastRatio: '1:8',
    colorTempKelvin: 5600,
    lutPresetId: 'cyber-cyan-magenta',
    defaultFocalMm: 28,
    dofStyle: 'MEDIUM',
  },
  {
    id: 'mono-arthouse',
    label: '黑白高反差',
    keyLightDirection: '硬质顶侧光',
    contrastRatio: '1:8',
    colorTempKelvin: 5500,
    lutPresetId: 'monochrome-silver',
    defaultFocalMm: 50,
    dofStyle: 'DEEP',
  },
];

const ASPECT_RATIO_OPTIONS: readonly SceneDpLockAspectRatio[] = [
  '21:9',
  '2.39:1',
  '16:9',
  '1.85:1',
];

const FOCAL_OPTIONS: readonly number[] = [24, 35, 50, 85];

const MODEL_PRESET_LABELS: Readonly<Record<string, string>> = {
  minimax_h3_reference_hd: 'MiniMax H3 多参考',
  minimax_h3_quality_hd: 'MiniMax H3 高画质',
  minimax_h3_balanced_hd: 'MiniMax H3 均衡',
  minimax_h3_turbo: 'MiniMax H3 极速',
  wan22_5b_hd: 'Wan 2.2 5B',
  minimax_h3_standard: 'MiniMax H3 标准',
  minimax_h3_compact: 'MiniMax H3 轻量',
};

function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

function getOptionalHairuiboApi(): Partial<Window['hairuiboAPI']> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: Partial<Window['hairuiboAPI']> }).hairuiboAPI;
}

function cssAspectRatioFromDpLock(ratio: SceneDpLockAspectRatio | undefined): string {
  if (ratio === '2.39:1') return '2.39 / 1';
  if (ratio === '21:9') return '21 / 9';
  if (ratio === '1.85:1') return '1.85 / 1';
  if (ratio === '9:16') return '9 / 16';
  return '16 / 9';
}

function useObjectAssetUrl(
  projectId: string,
  assetId?: string | null,
  assetVersionId?: string | null,
): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const canRead = Boolean(
      typeof getOptionalHairuiboApi()?.readAssetVersionBytes === 'function' &&
        projectId &&
        assetId,
    );
    if (!canRead || !assetId) {
      setUrl(null);
      return undefined;
    }
    let alive = true;
    let created: string | null = null;
    void readMedia(projectId, assetId, assetVersionId ?? null)
      .then((blob) => {
        if (!alive) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => {
        if (alive) setUrl(null);
      });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [projectId, assetId, assetVersionId]);

  return url;
}

function FilmstripShotThumb({
  projectId,
  store,
  take,
  firstFrameAssetId,
  firstFrameVersionId,
}: {
  readonly projectId: string;
  readonly store: PortfolioViewProps['store'];
  readonly take: UnifiedShotTake | null;
  readonly firstFrameAssetId?: string | undefined;
  readonly firstFrameVersionId?: string | undefined;
}): React.ReactElement {
  const videoUrl = useObjectAssetUrl(projectId, take?.assetId, take?.assetVersionId);
  const firstFrameMedia = usePortfolioMedia(
    store,
    videoUrl ? undefined : firstFrameAssetId,
    videoUrl ? undefined : firstFrameVersionId,
  );
  if (videoUrl) {
    return <video src={videoUrl} muted playsInline preload="metadata" />;
  }
  if (firstFrameMedia.value?.mimeType.startsWith('image/')) {
    return <img src={firstFrameMedia.value.url} alt="镜头首帧" />;
  }
  return <span>{take ? '加载中…' : '待拍画面'}</span>;
}

export function CleanSceneStudio({
  state,
  store,
  onOpenPrompt: _onOpenPrompt,
  sceneMode = true,
  initialShotId = null,
  sceneHeader,
}: PortfolioViewProps & {
  readonly onOpenPrompt: () => void;
  readonly sceneMode?: boolean;
  readonly initialShotId?: string | null;
  readonly sceneHeader?: CleanSceneHeaderProps;
}): React.ReactElement {
  const feedback = useOptionalFeedback();
  const toast = useCallback(
    (msg: string) => {
      feedback?.toast(msg);
    },
    [feedback],
  );

  const projectId = state.project?.projectId ?? '';
  const sessionId = state.project?.sessionId ?? '';
  const workId = state.navigation?.workId ?? '';
  const divisionId = state.navigation?.actOrEpisodeId ?? '';
  const readOnly = portfolioDisabled(state);

  const activeWork = state.production?.state.works.find((w) => w.id === workId);
  const divisionTitle =
    sceneHeader?.sceneTitle ||
    state.sources?.divisions.find((d) => d.id === divisionId)?.title ||
    '当前场次';

  const orderedSegments = useMemo(
    () =>
      (state.production?.state.segments ?? [])
        .filter((s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order),
    [state.production?.state.segments, divisionId],
  );

  const selectedSegment =
    orderedSegments.find((s) => s.id === state.navigation?.selectedSegmentId) ??
    orderedSegments[0] ??
    null;
  const selectedSegmentId = selectedSegment?.id ?? null;

  const [shootingMode, setShootingMode] = useState<FilmShootingMode>(() =>
    loadFilmShootingMode(workId),
  );
  useEffect(() => {
    setShootingMode(loadFilmShootingMode(workId));
  }, [workId]);

  const changeShootingMode = (mode: FilmShootingMode): void => {
    setShootingMode(mode);
    saveFilmShootingMode(workId, mode);
  };

  // Initial shot jump (if navigated from Prompt Workspace)
  useEffect(() => {
    if (!initialShotId || !state.production) return;
    const shotRow = state.production.state.shots.find((s) => s.shotId === initialShotId);
    if (shotRow && shotRow.segmentId !== selectedSegmentId) {
      void store.navigate({ selectedSegmentId: shotRow.segmentId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialShotId, divisionId]);

  // Empty-state setup
  const [maxShotSeconds, setMaxShotSeconds] = useState<number>(5);
  const [autoSplitting, setAutoSplitting] = useState(false);
  const [autoSplitNotice, setAutoSplitNotice] = useState<string | null>(null);
  const [showManualSplit, setShowManualSplit] = useState(false);
  const [manualCount, setManualCount] = useState('4');
  const [manualPerSec, setManualPerSec] = useState('5');

  // DP Lock / Mood Popover state
  const [moodOpen, setMoodOpen] = useState(false);
  const [dpLock, setDpLock] = useState<SceneDpLockDto | null>(null);
  const [moodRatio, setMoodRatio] = useState<SceneDpLockAspectRatio>('21:9');
  const [moodKeyLight, setMoodKeyLight] = useState('');
  const [moodKelvin, setMoodKelvin] = useState('4800');
  const [moodFocalMm, setMoodFocalMm] = useState('35');
  const [moodAxisNote, setMoodAxisNote] = useState('');
  const [moodLutId, setMoodLutId] = useState('');
  const [moodContrast, setMoodContrast] = useState('');
  const [moodDof, setMoodDof] = useState<SceneDpLockDofStyle | ''>('');
  const [moodBusy, setMoodBusy] = useState(false);

  // Export Dropdown & NLE / FFmpeg
  const [exportOpen, setExportOpen] = useState(false);
  const [nleExportOpen, setNleExportOpen] = useState(false);
  const [ffmpegMissingNotice, setFfmpegMissingNotice] = useState(false);
  const [ffmpegInstalling, setFfmpegInstalling] = useState(false);
  const [exportingMp4, setExportingMp4] = useState(false);

  // Takes, Local Clips, Visual Cutaways (V2 on scene AssemblyCut)
  const [dailiesTakes, setDailiesTakes] = useState<readonly DailiesTakeDto[]>([]);
  const [localClips, setLocalClips] = useState<readonly PortfolioVideoClipEntry[]>(() =>
    loadSceneVideoClips(projectId, divisionId),
  );
  const [activeCut, setActiveCut] = useState<AssemblyCutDto | null>(null);
  const [cutClips, setCutClips] = useState<readonly AssemblyClipDto[]>([]);
  const [selectedTakeKeyBySeg, setSelectedTakeKeyBySeg] = useState<Record<string, string>>({});

  // Playback state
  const [scenePlaying, setScenePlaying] = useState(false);
  const [monitorTimeSec, setMonitorTimeSec] = useState(0);
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const cutawayVideoRef = useRef<HTMLVideoElement | null>(null);

  // Prompt Editor & Modals
  const [promptDraft, setPromptDraft] = useState('');
  const [promptDirty, setPromptDirty] = useState(false);
  const [promptSaving, setPromptSaving] = useState(false);
  const [includeVoiceSeeds, setIncludeVoiceSeeds] = useState(true);
  const [editingCharacter, setEditingCharacter] = useState<PortfolioCharacterView | null | 'OPEN'>(null);
  const [materialsModalOpen, setMaterialsModalOpen] = useState(false);
  const [durationModalOpen, setDurationModalOpen] = useState(false);
  const [confirmResplitOpen, setConfirmResplitOpen] = useState(false);
  const [cutawayModalOpen, setCutawayModalOpen] = useState(false);

  // ComfyUI / Video shooting state
  const [comfyConnection, setComfyConnection] = useState<ComfyConnectionView | null>(null);
  const [videoPreset, setVideoPreset] = useState<VideoPreview['preset']>(null);
  const [shootingStage, setShootingStage] = useState<string | null>(null);
  const [batchShooting, setBatchShooting] = useState(false);
  const batchCancelRef = useRef(false);
  const mountedRef = useRef(true);
  const scopeRef = useRef({ projectId, divisionId });
  scopeRef.current = { projectId, divisionId };

  // Cutaway modal form state
  const [cutawayStartSec, setCutawayStartSec] = useState('2.0');
  const [cutawayEndSec, setCutawayEndSec] = useState('4.0');
  const [cutawayLabel, setCutawayLabel] = useState('手部 / 局部特写切镜');
  const [cutawayAssetId, setCutawayAssetId] = useState('');
  const [cutawayBusy, setCutawayBusy] = useState(false);

  const loadDpLock = useCallback(async () => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !divisionId || typeof filmApi?.getDpLock !== 'function') return;
    try {
      const res = await filmApi.getDpLock({ projectId, sceneId: divisionId });
      const row = res.dpLock;
      setDpLock(row);
      if (row) {
        setMoodRatio(row.aspectRatio);
        setMoodKeyLight(row.keyLightDirection ?? '');
        setMoodKelvin(row.colorTempKelvin ? String(row.colorTempKelvin) : '4800');
        setMoodFocalMm(row.defaultFocalMm ? String(row.defaultFocalMm) : '35');
        setMoodAxisNote(row.axisRuleNote ?? '');
        setMoodLutId(row.lutPresetId ?? '');
        setMoodContrast(row.contrastRatio ?? '');
        setMoodDof(row.dofStyle ?? '');
      }
    } catch {
      /* ignore read errors */
    }
  }, [projectId, divisionId]);

  const loadFilmTakesAndCut = useCallback(async () => {
    const filmApi = getOptionalFilmApi();
    setLocalClips(loadSceneVideoClips(projectId, divisionId));
    if (!projectId || !divisionId) return;
    try {
      if (typeof filmApi?.listDailies === 'function') {
        const res = await filmApi.listDailies({ projectId, divisionId });
        if (mountedRef.current) setDailiesTakes(res.takes);
      }
      if (workId && typeof filmApi?.listAssemblyCuts === 'function') {
        const cutsRes = await filmApi.listAssemblyCuts({ projectId, workId });
        const sceneCut = cutsRes.cuts.find((c) => c.divisionId === divisionId) ?? null;
        if (mountedRef.current) {
          setActiveCut(sceneCut);
          if (sceneCut && typeof filmApi.getAssemblyCut === 'function') {
            const detail = await filmApi.getAssemblyCut({ projectId, cutId: sceneCut.id });
            if (mountedRef.current) setCutClips(detail.clips);
          } else {
            setCutClips([]);
          }
        }
      }
    } catch {
      /* ignore read errors in headless tests */
    }
  }, [projectId, workId, divisionId]);

  useEffect(() => {
    mountedRef.current = true;
    void loadDpLock();
    void loadFilmTakesAndCut();
    const onChange = () => void loadFilmTakesAndCut();
    portfolioVideoResultsChanged.addEventListener('change', onChange);
    return () => {
      mountedRef.current = false;
      portfolioVideoResultsChanged.removeEventListener('change', onChange);
    };
  }, [loadDpLock, loadFilmTakesAndCut]);

  useEffect(() => {
    const comfyApi = getOptionalHairuiboApi()?.comfyui;
    if (!comfyApi || typeof comfyApi.STATE !== 'function') return undefined;
    let alive = true;
    void comfyApi
      .STATE({})
      .then((view) => {
        if (alive) setComfyConnection(view);
      })
      .catch(() => undefined);
    const unsubState =
      typeof comfyApi.onStateChanged === 'function'
        ? comfyApi.onStateChanged((view) => {
            if (alive) setComfyConnection(view);
          })
        : () => undefined;
    if (typeof comfyApi.COLAB === 'function') {
      void comfyApi
        .COLAB({ op: 'GET_STATE' })
        .then((view) => {
          if (alive) setVideoPreset(activeVideoPreset(view));
        })
        .catch(() => undefined);
    }
    const unsubColab =
      typeof comfyApi.onColabChanged === 'function'
        ? comfyApi.onColabChanged((view) => {
            if (alive) setVideoPreset(activeVideoPreset(view));
          })
        : () => undefined;
    return () => {
      alive = false;
      unsubState();
      unsubColab();
    };
  }, []);

  // Build unified takes list per segment (t_dailies_take + local clips + backend results)
  const takesBySegmentId = useMemo(() => {
    const map = new Map<string, UnifiedShotTake[]>();
    for (const seg of orderedSegments) {
      const list: UnifiedShotTake[] = [];
      const seenAssetKey = new Set<string>();
      const dbTakes = dailiesTakes.filter(
        (t) => (t.segmentId === seg.id || t.segmentIds.includes(seg.id)) && t.scope !== 'SCENE',
      );
      for (const dt of dbTakes) {
        const aKey = `${dt.assetId}:${dt.assetVersionId ?? ''}`;
        seenAssetKey.add(aKey);
        list.push({
          id: `dt:${dt.id}`,
          takeId: dt.id,
          assetId: dt.assetId,
          assetVersionId: dt.assetVersionId,
          label: dt.label || `第${list.length + 1}条`,
          isCircleTake: dt.isCircleTake,
          durationMs: dt.durationMs,
        });
      }
      for (const clip of clipsForSegment(localClips, seg.id)) {
        const aKey = `${clip.assetId}:${clip.assetVersionId ?? ''}`;
        if (seenAssetKey.has(aKey)) continue;
        seenAssetKey.add(aKey);
        list.push({
          id: `clip:${clip.id}`,
          assetId: clip.assetId,
          assetVersionId: clip.assetVersionId ?? null,
          label: clip.label || `第${list.length + 1}条`,
          isCircleTake: false,
          durationMs: null,
        });
      }
      const backend = resolveSegmentBackendResult(state, seg.id);
      if (backend && backend.status === 'SUCCEEDED' && !backend.sourceGap && backend.binding.assetId) {
        const aKey = `${backend.binding.assetId}:${backend.binding.assetVersionId ?? ''}`;
        if (!seenAssetKey.has(aKey)) {
          list.push({
            id: `res:${backend.binding.resultId}`,
            assetId: backend.binding.assetId,
            assetVersionId: backend.binding.assetVersionId ?? null,
            label: `第${list.length + 1}条`,
            isCircleTake: false,
            durationMs: null,
          });
        }
      }
      // If none circled yet but at least 1 local/backend take exists, keep star false unless dt says circled
      map.set(seg.id, list);
    }
    return map;
  }, [orderedSegments, dailiesTakes, localClips, state]);

  const activeSegmentTakes = useMemo(
    () => (selectedSegmentId ? takesBySegmentId.get(selectedSegmentId) ?? [] : []),
    [selectedSegmentId, takesBySegmentId],
  );

  const preferredTakeForSegment = useCallback(
    (segId: string): UnifiedShotTake | null => {
      const list = takesBySegmentId.get(segId) ?? [];
      if (list.length === 0) return null;
      const pickedKey = selectedTakeKeyBySeg[segId];
      if (pickedKey) {
        const hit = list.find((t) => t.id === pickedKey);
        if (hit) return hit;
      }
      return list.find((t) => t.isCircleTake) ?? list[0] ?? null;
    },
    [takesBySegmentId, selectedTakeKeyBySeg],
  );

  const activeTake = selectedSegmentId ? preferredTakeForSegment(selectedSegmentId) : null;
  const activeMonitorVideoUrl = useObjectAssetUrl(
    projectId,
    activeTake?.assetId,
    activeTake?.assetVersionId,
  );

  // V2 cutaway overlays computed per segment
  const segmentTimelineStartMsMap = useMemo(() => {
    const map = new Map<string, number>();
    let cursor = 0;
    for (const seg of orderedSegments) {
      map.set(seg.id, cursor);
      const pref = takesBySegmentId.get(seg.id)?.find((t) => t.isCircleTake) ?? takesBySegmentId.get(seg.id)?.[0];
      cursor += pref?.durationMs ?? Math.round(seg.durationSeconds * 1000);
    }
    return map;
  }, [orderedSegments, takesBySegmentId]);

  const v2CutawaysForSelected = useMemo(() => {
    if (!selectedSegmentId) return [];
    const segStartMs = segmentTimelineStartMsMap.get(selectedSegmentId) ?? 0;
    return cutClips
      .filter((c) => c.trackId === 'V2' && c.segmentId === selectedSegmentId)
      .map((c) => {
        const startSec = Math.max(0, (c.timelineStartMs - segStartMs) / 1000);
        const durSec = Math.max(0.4, (c.sourceOutMs - c.sourceInMs) / 1000);
        return {
          clip: c,
          startSec,
          endSec: startSec + durSec,
        };
      });
  }, [cutClips, selectedSegmentId, segmentTimelineStartMsMap]);

  const activeCutawayDuringPlayback = useMemo(() => {
    if (v2CutawaysForSelected.length === 0) return null;
    return (
      v2CutawaysForSelected.find(
        (item) => monitorTimeSec >= item.startSec && monitorTimeSec <= item.endSec,
      ) ?? null
    );
  }, [v2CutawaysForSelected, monitorTimeSec]);

  const activeCutawayUrl = useObjectAssetUrl(
    projectId,
    activeCutawayDuringPlayback?.clip.assetId,
    activeCutawayDuringPlayback?.clip.assetVersionId,
  );

  useEffect(() => {
    if (!cutawayVideoRef.current || !activeCutawayDuringPlayback || !activeCutawayUrl) return;
    const offset = Math.max(0, monitorTimeSec - activeCutawayDuringPlayback.startSec);
    if (Math.abs(cutawayVideoRef.current.currentTime - offset) > 0.35) {
      cutawayVideoRef.current.currentTime = offset;
    }
    if (mainVideoRef.current && !mainVideoRef.current.paused) {
      void cutawayVideoRef.current.play().catch(() => undefined);
    }
  }, [activeCutawayDuringPlayback, activeCutawayUrl, monitorTimeSec]);

  // Current shot prompt, characters, and assets
  const currentShotPromptInfo = useMemo(() => {
    if (!selectedSegment) return { promptText: '', primaryBindingId: null as string | null };
    const prod = state.production?.state;
    const history = state.sources?.promptHistory;
    const versions = new Map(history?.core.versions.map((v) => [v.id, v]));
    const shotPromptById = new Map(prod?.shotPromptBindings.map((b) => [b.id, b]));
    const bindings =
      state.segmentView?.prompt.segmentId === selectedSegment.id
        ? state.segmentView.prompt.bindings
        : (prod?.promptBindings ?? [])
            .filter((b) => b.segmentId === selectedSegment.id && b.state !== 'ARCHIVED')
            .map((binding) => ({
              binding,
              version: versions.get(binding.promptVersionId) ?? null,
              adopted: binding.id === selectedSegment.adoptedPromptBindingId,
              stale: binding.stale,
              needsRegeneration: binding.needsRegeneration,
              configuration: history?.origins?.[binding.promptVersionId]?.configuration ?? null,
              active: false,
              sourceGap: !versions.get(binding.promptVersionId),
            }));
    const shots =
      state.segmentView?.prompt.segmentId === selectedSegment.id
        ? state.segmentView.shots
        : (prod?.shots ?? [])
            .filter((sh) => sh.segmentId === selectedSegment.id && sh.state === 'ACTIVE')
            .sort((a, b) => a.order - b.order)
            .map((shot) => ({
              shot,
              promptBinding: shotPromptById.get(shot.adoptedShotPromptBindingId ?? '') ?? null,
            }));
    const { currentBindings } = partitionSegmentPromptBindings(bindings, shots, history?.origins);
    const adopted = bindings.find((b) => b.adopted) ?? currentBindings[0] ?? bindings[0] ?? null;
    const promptText = displayedSegmentPrompt(
      currentBindings.length > 0 ? currentBindings : adopted ? [adopted] : [],
      selectedSegment.plannedCharacters,
      selectedSegment.durationSeconds,
    );
    return {
      promptText,
      primaryBindingId: adopted?.binding.id ?? null,
    };
  }, [selectedSegment, state.production?.state, state.segmentView, state.sources?.promptHistory]);

  useEffect(() => {
    setPromptDraft(currentShotPromptInfo.promptText);
    setPromptDirty(false);
  }, [selectedSegmentId, currentShotPromptInfo.promptText]);

  const boundCharactersForShot = useMemo(() => {
    if (!selectedSegmentId) return [];
    const prod = state.production?.state;
    if (!prod) return [];
    if (
      state.segmentView?.prompt.segmentId === selectedSegmentId &&
      state.segmentView.characters.length > 0
    ) {
      return state.segmentView.characters;
    }
    const charById = new Map((state.sources?.characters ?? []).map((c) => [c.id, c]));
    return prod.characterBindings
      .filter((b) => b.segmentId === selectedSegmentId && b.state !== 'ARCHIVED')
      .map((binding): PortfolioCharacterView => {
        const src = charById.get(binding.characterId);
        const snapName =
          state.sources?.characterSnapshotNames?.[binding.workCharacterSnapshotId ?? ''] ??
          src?.label ??
          '角色';
        return {
          binding,
          snapshot: {
            schemaVersion: 'hairuibo-work-character/1',
            id: binding.workCharacterSnapshotId ?? binding.characterId,
            projectId,
            workId,
            characterId: binding.characterId,
            version: 1,
            name: snapName,
            identity: '',
            sourceFingerprint: '',
            createdAt: '',
            ...(binding.stateId ? { stateId: binding.stateId } : {}),
          },
          updateAvailable: false,
          sourceGap: false,
        };
      });
  }, [selectedSegmentId, state, projectId, workId]);

  const boundAssetsForShot = useMemo(() => {
    if (!selectedSegmentId || !state.production?.state) return [];
    const ids = new Set(portfolioSegmentAssetIds(state.production.state, selectedSegmentId));
    const assetById = new Map((state.sources?.assets ?? []).map((a) => [a.id, a]));
    const metaMap = state.sources?.assetMeta ?? {};
    return [...ids]
      .map((id) => ({ asset: assetById.get(id), meta: metaMap[id], id }))
      .filter((entry) => entry.asset && entry.asset.type === 'IMAGE');
  }, [selectedSegmentId, state.production?.state, state.sources?.assets, state.sources?.assetMeta]);

  const matchedVoiceSeedCharacters = useMemo(() => {
    const seeds = state.sources?.characterVoiceSeeds;
    if (!seeds) return [];
    const seen = new Set<string>();
    const names: string[] = [];
    for (const c of boundCharactersForShot) {
      const charId = c.binding.characterId;
      if (seen.has(charId)) continue;
      const seed = seeds[charId];
      if (seed) {
        seen.add(charId);
        names.push(seed.label || c.snapshot?.name || '角色');
      }
    }
    return names;
  }, [boundCharactersForShot, state.sources?.characterVoiceSeeds]);

  const sceneFrames = useMemo(
    () => loadSceneSegmentFrames(projectId, divisionId),
    [projectId, divisionId, state.segmentView],
  );

  const totalSceneDurationSec = useMemo(
    () => Math.round(orderedSegments.reduce((sum, s) => sum + s.durationSeconds, 0) * 10) / 10,
    [orderedSegments],
  );

  // Actions: Mood / DP Lock
  const handleSaveMood = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !divisionId || readOnly || typeof filmApi?.upsertDpLock !== 'function') {
      setMoodOpen(false);
      return;
    }
    const kelvin = Number(moodKelvin);
    const focal = Number(moodFocalMm);
    setMoodBusy(true);
    try {
      const res = await filmApi.upsertDpLock({
        projectId,
        sceneId: divisionId,
        enabled: true,
        aspectRatio: moodRatio,
        keyLightDirection: moodKeyLight.trim() || null,
        contrastRatio: moodContrast.trim() || null,
        colorTempKelvin: Number.isInteger(kelvin) && kelvin >= 1500 && kelvin <= 15000 ? kelvin : null,
        lutPresetId: moodLutId.trim() || null,
        defaultFocalMm: Number.isInteger(focal) && focal >= 12 && focal <= 300 ? focal : null,
        dofStyle: moodDof || null,
        axisRuleNote: moodAxisNote.trim() || null,
      });
      setDpLock(res.dpLock);
      setMoodOpen(false);
      toast('已保存本场影调与构图锁定');
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setMoodBusy(false);
    }
  };

  const handleCopyPreviousMood = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (
      !projectId ||
      !divisionId ||
      !sceneHeader?.previousSceneId ||
      readOnly ||
      typeof filmApi?.copyDpLock !== 'function'
    ) {
      return;
    }
    setMoodBusy(true);
    try {
      const res = await filmApi.copyDpLock({
        projectId,
        fromSceneId: sceneHeader.previousSceneId,
        toSceneId: divisionId,
        includeSpatialAnchors: false,
      });
      setDpLock(res.dpLock);
      setMoodRatio(res.dpLock.aspectRatio);
      setMoodKeyLight(res.dpLock.keyLightDirection ?? '');
      setMoodKelvin(res.dpLock.colorTempKelvin ? String(res.dpLock.colorTempKelvin) : '4800');
      setMoodFocalMm(res.dpLock.defaultFocalMm ? String(res.dpLock.defaultFocalMm) : '35');
      setMoodAxisNote(res.dpLock.axisRuleNote ?? '');
      setMoodLutId(res.dpLock.lutPresetId ?? '');
      toast('已沿用上一场影调设置');
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setMoodBusy(false);
    }
  };

  // Actions: Empty State Auto Split + Prompts
  const handleAutoSplitAndPrompt = async (): Promise<void> => {
    if (!projectId || !workId || !divisionId || readOnly || autoSplitting) return;
    setAutoSplitting(true);
    setAutoSplitNotice('1/3 正在按剧本智能拆解镜头…');
    try {
      const res = await planSceneSegmentsWithAi({
        projectId,
        sessionId,
        storyId: workId,
        divisionId,
        divisionKind: 'SCENE',
        maxSegmentSeconds: maxShotSeconds,
      });
      if (res.skippedReason) {
        setAutoSplitNotice(res.skippedReason);
        toast(res.skippedReason);
        return;
      }
      await store.refreshStructure();
      setAutoSplitNotice('2/3 正在自动绑定出镜角色、服装与场景道具…');
      await store.mutate({
        action: 'sync-scene-assets',
        workId,
        actOrEpisodeId: divisionId,
      });

      const createdSegments = (store.getState().production?.state.segments ?? [])
        .filter((s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order);

      for (let i = 0; i < createdSegments.length; i += 1) {
        const seg = createdSegments[i]!;
        if (seg.adoptedPromptBindingId) continue;
        setAutoSplitNotice(`3/3 正在生成第 ${i + 1}/${createdSegments.length} 镜画面提示词…`);
        await regeneratePortfolioSegmentInPlace({
          project: { projectId, sessionId },
          store,
          workId,
          divisionId,
          divisionKind: 'SCENE',
          divisionTitle,
          segment: seg,
        });
      }

      if (createdSegments[0]) {
        await store.selectSegment(createdSegments[0].id);
      }
      setAutoSplitNotice(null);
      toast(`已自动拆出 ${createdSegments.length} 个镜头并配齐提示词与出镜参考。`);
    } catch (err) {
      const msg = describeIpcError(err);
      setAutoSplitNotice(msg);
      toast(msg);
    } finally {
      setAutoSplitting(false);
    }
  };

  const handleManualSplit = async (): Promise<void> => {
    if (!workId || !divisionId || readOnly || autoSplitting) return;
    let plan: ReturnType<typeof buildUniformSegmentDurations>;
    try {
      plan = buildUniformSegmentDurations(Number(manualCount), Number(manualPerSec));
    } catch (err) {
      toast(err instanceof Error ? err.message : '请输入有效的镜头数与每镜时长。');
      return;
    }
    setAutoSplitting(true);
    try {
      const ok = await store.mutate({
        action: 'align-scene-duration',
        workId,
        actOrEpisodeId: divisionId,
        targetDurationSeconds: plan.totalSeconds,
        maxSegmentSeconds: plan.maxSegmentSeconds,
        replaceEmptySegments: true,
        segmentDurations: plan.durations,
      });
      if (ok) {
        const firstSeg = (store.getState().production?.state.segments ?? [])
          .filter((s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE')
          .sort((a, b) => a.order - b.order)[0];
        if (firstSeg) await store.selectSegment(firstSeg.id);
        setShowManualSplit(false);
        toast(`已创建 ${plan.count} 个镜头时间段（每镜 ${plan.perSeconds}s）`);
      }
    } finally {
      setAutoSplitting(false);
    }
  };

  // Actions: Takes & Video Shooting
  const handleSelectOrCircleTake = async (
    segment: PortfolioSegment,
    take: UnifiedShotTake,
    circle: boolean,
  ): Promise<void> => {
    setSelectedTakeKeyBySeg((prev) => ({ ...prev, [segment.id]: take.id }));
    if (!circle) return;
    const filmApi = getOptionalFilmApi();
    if (!projectId || readOnly || typeof filmApi?.setCircleTake !== 'function') return;
    try {
      let targetTakeId = take.takeId;
      if (!targetTakeId && typeof filmApi.createDailiesTake === 'function') {
        const created = await filmApi.createDailiesTake({
          projectId,
          workId,
          divisionId,
          segmentId: segment.id,
          segmentIds: [segment.id],
          scope: 'SEGMENT',
          assetId: take.assetId,
          assetVersionId: take.assetVersionId ?? null,
          label: take.label,
          sourceKind: 'IMPORTED',
          mimeType: 'video/mp4',
          autoCircleIfFirst: true,
        });
        targetTakeId = created.take.id;
      }
      if (targetTakeId) {
        await filmApi.setCircleTake({ projectId, takeId: targetTakeId });
        await loadFilmTakesAndCut();
        toast(`已标星采用「${take.label}」`);
      }
    } catch (err) {
      toast(describeIpcError(err));
    }
  };

  const handleImportTakeVideo = async (segment: PortfolioSegment): Promise<void> => {
    const api = getOptionalHairuiboApi();
    const filmApi = getOptionalFilmApi();
    if (!projectId || readOnly || typeof api?.importAsset !== 'function') return;
    try {
      let imported = await api.importAsset({ projectId });
      if (imported.status === 'DUPLICATE_DECISION_REQUIRED') {
        imported = await api.importAsset({
          projectId,
          stagingId: imported.stagingId,
          duplicateDecision: 'KEEP_BOTH',
        });
      }
      if (imported.status === 'CANCELLED' || imported.status === 'DUPLICATE_DECISION_REQUIRED') return;
      const storedFile = 'storedFile' in imported ? imported.storedFile : undefined;
      const mimeType = storedFile?.mimeType ?? 'video/mp4';
      if (imported.type !== 'VIDEO' && !mimeType.startsWith('video/')) {
        toast('请选择视频文件 (.mp4 / .mov / .webm)');
        return;
      }
      const clipId = crypto.randomUUID();
      const label = `第${segment.order + 1}镜实拍导入`;
      addSceneVideoClip(projectId, divisionId, {
        id: clipId,
        scope: 'SEGMENT',
        segmentIds: [segment.id],
        label,
        assetId: imported.assetId,
        ...(storedFile?.versionId ? { assetVersionId: storedFile.versionId } : {}),
        mimeType,
        source: 'IMPORTED',
        createdAt: new Date().toISOString(),
      });
      if (workId && typeof filmApi?.createDailiesTake === 'function') {
        await filmApi.createDailiesTake({
          projectId,
          workId,
          divisionId,
          segmentId: segment.id,
          segmentIds: [segment.id],
          scope: 'SEGMENT',
          assetId: imported.assetId,
          assetVersionId: storedFile?.versionId ?? null,
          label,
          sourceKind: 'IMPORTED',
          mimeType,
          autoCircleIfFirst: true,
        });
      }
      await loadFilmTakesAndCut();
      toast('已导入本地样片');
    } catch (err) {
      toast(describeIpcError(err));
    }
  };

  const shootSegmentTake = async (
    segment: PortfolioSegment,
    includeVoiceSeedsOverride?: boolean,
  ): Promise<boolean> => {
    const comfyApi = getOptionalHairuiboApi()?.comfyui;
    if (!projectId || !divisionId || !comfyApi || comfyConnection?.status !== 'CONNECTED') {
      toast('请先在顶部或设置中连接 Colab / ComfyUI 视频生成服务。');
      return false;
    }
    const aspectRatio = defaultVideoAspectRatio(state);
    const preview = buildVideoPreview(
      state,
      {
        segmentIds: [segment.id],
        label: `镜头 ${String(segment.order + 1).padStart(2, '0')}`,
        durationSeconds: segment.durationSeconds,
      },
      sceneFrames,
      aspectRatio,
      videoPreset,
      { includeCharacterVoiceSeeds: includeVoiceSeedsOverride ?? includeVoiceSeeds },
    );
    if (preview.issues.length > 0) {
      toast(preview.issues[0]!);
      return false;
    }

    const existingTakesCount = (takesBySegmentId.get(segment.id) ?? []).length;
    const enqueued = enqueueSceneVideoTasks(projectId, divisionId, [
      {
        scope: 'SEGMENT',
        segmentIds: [segment.id],
        workId,
        label: `第${existingTakesCount + 1}条`,
        durationSeconds: segment.durationSeconds,
        promptReadyCount: segment.adoptedPromptBindingId ? 1 : 0,
        totalSegmentCount: 1,
        hasStartFrame: Boolean(sceneFrames[segment.id]?.first),
        hasEndFrame: Boolean(sceneFrames[segment.id]?.last),
        aspectRatio,
      },
    ]);
    const task: PortfolioVideoTask | undefined = enqueued.tasks.at(-1);
    if (!task) return false;

    const jobId = crypto.randomUUID();
    const running = { ...task, jobId };
    markSceneVideoTaskStatus(projectId, divisionId, task.id, 'running', { jobId });
    setShootingStage(`正在拍镜头 ${String(segment.order + 1).padStart(2, '0')}…`);

    try {
      const job = await comfyApi.GENERATE_VIDEO({ ...preview.request, jobId });
      applyPortfolioVideoStatus(projectId, divisionId, running, job);
    } catch {
      updateSceneVideoTaskStage(projectId, divisionId, task.id, '连接中断，正在轮询任务状态…');
    }

    while (
      mountedRef.current &&
      scopeRef.current.projectId === projectId &&
      scopeRef.current.divisionId === divisionId
    ) {
      await new Promise((r) => setTimeout(r, 1000));
      const cur = loadSceneVideoTasks(projectId, divisionId).find((item) => item.id === task.id);
      if (cur?.status === 'done') {
        setShootingStage(null);
        await loadFilmTakesAndCut();
        toast(`镜头 ${String(segment.order + 1).padStart(2, '0')} 已拍完入库`);
        return true;
      }
      if (!cur || cur.status !== 'running') {
        setShootingStage(null);
        if (cur?.errorMessage) toast(cur.errorMessage);
        return false;
      }
      const polled = await pollPortfolioVideoTask(comfyApi, projectId, divisionId, cur);
      if (polled) setShootingStage(polled.stageLabel);
    }
    setShootingStage(null);
    return false;
  };

  const handleBatchShootScene = async (): Promise<void> => {
    if (batchShooting || orderedSegments.length === 0) return;
    batchCancelRef.current = false;
    setBatchShooting(true);
    try {
      for (const seg of orderedSegments) {
        if (batchCancelRef.current || !mountedRef.current) break;
        const hasTake = (takesBySegmentId.get(seg.id) ?? []).length > 0;
        if (hasTake) continue;
        await store.selectSegment(seg.id);
        const ok = await shootSegmentTake(seg);
        if (!ok) break;
      }
    } finally {
      setBatchShooting(false);
      setShootingStage(null);
    }
  };

  // Pure-Visual Assembly (V1 + V2 ONLY, zero A1/A2 tracks) helper
  const ensureSceneVisualCut = async (): Promise<AssemblyCutDto | null> => {
    const filmApi = getOptionalFilmApi();
    if (
      !projectId ||
      !workId ||
      !divisionId ||
      typeof filmApi?.createAssemblyCut !== 'function' ||
      typeof filmApi.listAssemblyCuts !== 'function'
    ) {
      return null;
    }
    const listed = await filmApi.listAssemblyCuts({ projectId, workId });
    let cut = listed.cuts.find((c) => c.divisionId === divisionId) ?? activeCut ?? null;
    const targetAspect = dpLock?.aspectRatio ?? '21:9';
    const nextDiPreset = {
      ...(cut?.diPreset ?? {}),
      ...(dpLock?.lutPresetId ? { lutPresetId: dpLock.lutPresetId } : {}),
    };
    if (!cut) {
      const created = await filmApi.createAssemblyCut({
        projectId,
        workId,
        divisionId,
        name: `${divisionTitle}_纯画面成片`,
        fps: 24,
        aspectRatio: targetAspect,
        diPreset: nextDiPreset,
      });
      cut = created.cut;
    } else if (typeof filmApi.updateAssemblyCut === 'function') {
      const updated = await filmApi.updateAssemblyCut({
        projectId,
        cutId: cut.id,
        aspectRatio: targetAspect,
        diPreset: nextDiPreset,
      });
      cut = updated.cut;
    }
    setActiveCut(cut);
    return cut;
  };

  const syncVisualTracksAndRenderMp4 = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !workId || !divisionId || exportingMp4) return;
    setExportOpen(false);
    setExportingMp4(true);
    try {
      if (typeof filmApi?.getFfmpegStatus === 'function') {
        const st = await filmApi.getFfmpegStatus({ projectId });
        if (!st.found) {
          setFfmpegMissingNotice(true);
          toast('尚未检测到 FFmpeg，可在提示栏一键安装内置便携版 FFmpeg。');
          return;
        }
      }
      setFfmpegMissingNotice(false);
      const cut = await ensureSceneVisualCut();
      if (!cut || typeof filmApi?.replaceAssemblyClips !== 'function') {
        toast('当前环境暂不支持纯画面合成导出');
        return;
      }

      // Build clean V1 clips (from each segment's starred/first take) + preserve V2 cutaways (NEVER A1/A2)
      const v1Clips: ReplaceAssemblyClipInputDto[] = [];
      let cursorMs = 0;
      const v1StartBySeg = new Map<string, number>();
      for (let i = 0; i < orderedSegments.length; i += 1) {
        const seg = orderedSegments[i]!;
        const take = preferredTakeForSegment(seg.id);
        if (!take) continue;
        const durMs = Math.max(1000, take.durationMs ?? Math.round(seg.durationSeconds * 1000));
        v1StartBySeg.set(seg.id, cursorMs);
        v1Clips.push({
          id: `v1-${seg.id}`,
          trackId: 'V1',
          clipOrder: v1Clips.length,
          ...(take.takeId ? { sourceTakeId: take.takeId } : {}),
          assetId: take.assetId,
          assetVersionId: take.assetVersionId ?? null,
          divisionId,
          segmentId: seg.id,
          label: `镜头 ${String(seg.order + 1).padStart(2, '0')}`,
          timelineStartMs: cursorMs,
          sourceInMs: 0,
          sourceOutMs: durMs,
          hasAudio: false,
          muted: true,
        });
        cursorMs += durMs;
      }

      if (v1Clips.length === 0) {
        toast('请至少先为本场 1 个镜头生成或导入视频，再合成导出 MP4。');
        return;
      }

      const preservedV2: ReplaceAssemblyClipInputDto[] = cutClips
        .filter((c) => c.trackId === 'V2')
        .map((c, idx) => ({
          id: c.id,
          trackId: 'V2',
          clipOrder: idx,
          sourceTakeId: c.sourceTakeId,
          assetId: c.assetId,
          assetVersionId: c.assetVersionId,
          divisionId: c.divisionId,
          segmentId: c.segmentId,
          shotId: c.shotId,
          label: c.label,
          timelineStartMs: c.timelineStartMs,
          sourceInMs: c.sourceInMs,
          sourceOutMs: c.sourceOutMs,
          hasAudio: false,
          muted: true,
          metadata: c.metadata,
        }));

      await filmApi.replaceAssemblyClips({
        projectId,
        cutId: cut.id,
        clips: [...v1Clips, ...preservedV2],
      });

      if (typeof filmApi.renderAssemblyCut === 'function') {
        const res = await filmApi.renderAssemblyCut({
          projectId,
          cutId: cut.id,
          renderKey: `clean-export:${divisionId}`,
          openFolderAfterRender: true,
        });
        if (!res.cancelled) {
          toast(`已导出本场画面 MP4：${res.fileName ?? ''}`);
        }
      }
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setExportingMp4(false);
    }
  };

  const handleInstallFfmpeg = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || typeof filmApi?.installFfmpeg !== 'function' || ffmpegInstalling) return;
    setFfmpegInstalling(true);
    try {
      await filmApi.installFfmpeg({ projectId });
      setFfmpegMissingNotice(false);
      toast('已安装内置便携版 FFmpeg，现在可以点击「导出本场影片 ▾ -> 合成画面 MP4」。');
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setFfmpegInstalling(false);
    }
  };

  // Multi-angle Cutaway overlay (V2 on scene AssemblyCut)
  const handleSaveCutaway = async (chosenAssetId: string): Promise<void> => {
    if (!selectedSegment || !chosenAssetId) return;
    const filmApi = getOptionalFilmApi();
    if (typeof filmApi?.replaceAssemblyClips !== 'function') return;
    const startSec = Math.max(0, Number(cutawayStartSec) || 0);
    const endSec = Math.max(startSec + 0.5, Number(cutawayEndSec) || startSec + 2);
    const segStartMs = segmentTimelineStartMsMap.get(selectedSegment.id) ?? 0;
    const startMs = segStartMs + Math.round(startSec * 1000);
    const durMs = Math.round((endSec - startSec) * 1000);

    setCutawayBusy(true);
    try {
      const cut = await ensureSceneVisualCut();
      if (!cut) return;
      const keptClips: ReplaceAssemblyClipInputDto[] = cutClips
        .filter((c) => c.trackId === 'V1' || c.trackId === 'V2')
        .map((c) => ({
          id: c.id,
          trackId: c.trackId,
          clipOrder: c.clipOrder,
          sourceTakeId: c.sourceTakeId,
          assetId: c.assetId,
          assetVersionId: c.assetVersionId,
          divisionId: c.divisionId,
          segmentId: c.segmentId,
          shotId: c.shotId,
          label: c.label,
          timelineStartMs: c.timelineStartMs,
          sourceInMs: c.sourceInMs,
          sourceOutMs: c.sourceOutMs,
          hasAudio: false,
          muted: true,
          metadata: c.metadata,
        }));
      const nextV2: ReplaceAssemblyClipInputDto = {
        id: crypto.randomUUID(),
        trackId: 'V2',
        clipOrder: keptClips.filter((c) => c.trackId === 'V2').length,
        assetId: chosenAssetId,
        divisionId,
        segmentId: selectedSegment.id,
        label: cutawayLabel.trim() || '特写切镜',
        timelineStartMs: startMs,
        sourceInMs: 0,
        sourceOutMs: durMs,
        hasAudio: false,
        muted: true,
      };
      const updated = await filmApi.replaceAssemblyClips({
        projectId,
        cutId: cut.id,
        clips: [...keptClips, nextV2],
      });
      setCutClips(updated.clips);
      setCutawayModalOpen(false);
      toast(`已叠加特写切镜（${startSec.toFixed(1)}s–${endSec.toFixed(1)}s）`);
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setCutawayBusy(false);
    }
  };

  const handleRemoveCutaway = async (clipId: string): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!activeCut || typeof filmApi?.replaceAssemblyClips !== 'function') return;
    try {
      const remaining: ReplaceAssemblyClipInputDto[] = cutClips
        .filter((c) => c.id !== clipId && (c.trackId === 'V1' || c.trackId === 'V2'))
        .map((c, idx) => ({
          id: c.id,
          trackId: c.trackId,
          clipOrder: idx,
          sourceTakeId: c.sourceTakeId,
          assetId: c.assetId,
          assetVersionId: c.assetVersionId,
          divisionId: c.divisionId,
          segmentId: c.segmentId,
          shotId: c.shotId,
          label: c.label,
          timelineStartMs: c.timelineStartMs,
          sourceInMs: c.sourceInMs,
          sourceOutMs: c.sourceOutMs,
          hasAudio: false,
          muted: true,
          metadata: c.metadata,
        }));
      const updated = await filmApi.replaceAssemblyClips({
        projectId,
        cutId: activeCut.id,
        clips: remaining,
      });
      setCutClips(updated.clips);
    } catch (err) {
      toast(describeIpcError(err));
    }
  };

  const handleImportCutawayVideo = async (): Promise<void> => {
    const api = getOptionalHairuiboApi();
    if (!projectId || typeof api?.importAsset !== 'function') return;
    setCutawayBusy(true);
    try {
      let imported = await api.importAsset({ projectId });
      if (imported.status === 'DUPLICATE_DECISION_REQUIRED') {
        imported = await api.importAsset({
          projectId,
          stagingId: imported.stagingId,
          duplicateDecision: 'KEEP_BOTH',
        });
      }
      if (imported.status === 'CANCELLED' || imported.status === 'DUPLICATE_DECISION_REQUIRED') return;
      setCutawayAssetId(imported.assetId);
      await handleSaveCutaway(imported.assetId);
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setCutawayBusy(false);
    }
  };

  const handleSavePrompt = async (): Promise<void> => {
    if (!selectedSegment || !currentShotPromptInfo.primaryBindingId || !promptDirty || promptSaving) {
      return;
    }
    if (!promptDraft.trim()) return;
    setPromptSaving(true);
    try {
      const ok = await store.mutate({
        action: 'edit-prompt',
        workId,
        actOrEpisodeId: divisionId,
        segmentId: selectedSegment.id,
        bindingId: currentShotPromptInfo.primaryBindingId,
        text: promptDraft.trim(),
        confirmReplace: true,
      });
      if (ok) {
        setPromptDirty(false);
        toast('画面提示词已保存');
      }
    } finally {
      setPromptSaving(false);
    }
  };

  const handleRegenerateCurrentShotPrompt = async (): Promise<void> => {
    if (!selectedSegment || !projectId || readOnly || promptSaving) return;
    setPromptSaving(true);
    try {
      await regeneratePortfolioSegmentInPlace({
        project: { projectId, sessionId },
        store,
        workId,
        divisionId,
        divisionKind: sceneMode ? 'SCENE' : 'EPISODE',
        divisionTitle,
        segment: selectedSegment,
      });
      toast(`已重写第 ${selectedSegment.order + 1} 镜提示词`);
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setPromptSaving(false);
    }
  };

  const activeVideoAssets = useMemo(
    () => (state.sources?.assets ?? []).filter((a) => a.type === 'VIDEO'),
    [state.sources?.assets],
  );

  const moodSummaryBadge = dpLock?.enabled
    ? [dpLock.aspectRatio, dpLock.colorTempKelvin ? `${dpLock.colorTempKelvin}K` : null]
        .filter(Boolean)
        .join(' · ')
    : null;

  return (
    <div className="clean-studio-root" data-testid="clean-scene-studio-root">
      {/* 48px Minimalist Header */}
      <header className="clean-topbar" data-testid="clean-scene-topbar">
        <div className="clean-topbar-left">
          {sceneHeader && sceneHeader.totalScenes > 0 && (
            <div className="clean-scene-pager" role="group" aria-label="切换场次">
              <button
                type="button"
                className="clean-pager-btn"
                aria-label="上一场"
                disabled={sceneHeader.sceneIndex <= 0}
                onClick={() => sceneHeader.onStepScene?.(-1)}
              >
                <Icon name="chevL" size={13} />
              </button>
              <span className="clean-pager-label">
                第 {sceneHeader.sceneIndex + 1} 场 / 共 {sceneHeader.totalScenes} 场
              </span>
              <button
                type="button"
                className="clean-pager-btn"
                aria-label="下一场"
                disabled={sceneHeader.sceneIndex >= sceneHeader.totalScenes - 1}
                onClick={() => sceneHeader.onStepScene?.(1)}
              >
                <Icon name="chevR" size={13} />
              </button>
            </div>
          )}

          <h1 className="clean-scene-title" title={divisionTitle}>
            {divisionTitle}
          </h1>
          {sceneHeader?.sceneFacts && (
            <span className="clean-scene-facts">{sceneHeader.sceneFacts}</span>
          )}
          {sceneHeader?.onOpenWriting && (
            <button
              type="button"
              className="clean-script-link"
              onClick={sceneHeader.onOpenWriting}
            >
              ↗ 剧本
            </button>
          )}
        </div>

        <div className="clean-topbar-right">
          {sceneHeader?.saveStatusText && (
            <span className="clean-save-pill">{sceneHeader.saveStatusText}</span>
          )}

          {/* [本场影调] Popover */}
          <div className="clean-popover-wrap">
            <button
              type="button"
              className="clean-pill-btn"
              data-testid="clean-mood-btn"
              onClick={() => {
                setMoodOpen((v) => !v);
                setExportOpen(false);
              }}
            >
              {moodSummaryBadge ? `本场影调 · ${moodSummaryBadge}` : '本场影调'}
            </button>

            {moodOpen && (
              <div
                className="clean-popover clean-mood-popover"
                data-testid="clean-mood-popover"
                role="dialog"
                aria-label="本场影调设置"
              >
                <div className="clean-form-label">
                  <span>快速影调预设</span>
                  <div className="clean-mini-pills">
                    {MOOD_QUICK_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`clean-mini-pill${moodLutId === preset.lutPresetId ? ' is-active' : ''}`}
                        onClick={() => {
                          setMoodKeyLight(preset.keyLightDirection);
                          setMoodContrast(preset.contrastRatio);
                          setMoodKelvin(String(preset.colorTempKelvin));
                          setMoodLutId(preset.lutPresetId);
                          setMoodFocalMm(String(preset.defaultFocalMm));
                          setMoodDof(preset.dofStyle);
                        }}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="clean-form-label">
                  <span>画幅比例</span>
                  <div className="clean-mini-pills">
                    {ASPECT_RATIO_OPTIONS.map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        className={`clean-mini-pill${moodRatio === ratio ? ' is-active' : ''}`}
                        onClick={() => setMoodRatio(ratio)}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 8 }}>
                  <label className="clean-form-label">
                    <span>光线风格</span>
                    <input
                      className="input"
                      value={moodKeyLight}
                      placeholder="例如：4800K 冷雨夜侧逆光"
                      onChange={(e) => setMoodKeyLight(e.target.value)}
                    />
                  </label>
                  <label className="clean-form-label">
                    <span>色温 (K)</span>
                    <input
                      className="input"
                      type="number"
                      min={1500}
                      max={15000}
                      value={moodKelvin}
                      onChange={(e) => setMoodKelvin(e.target.value)}
                    />
                  </label>
                </div>

                <div className="clean-form-label">
                  <span>主力焦段</span>
                  <div className="clean-mini-pills">
                    {FOCAL_OPTIONS.map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        className={`clean-mini-pill${moodFocalMm === String(mm) ? ' is-active' : ''}`}
                        onClick={() => setMoodFocalMm(String(mm))}
                      >
                        {mm}mm
                      </button>
                    ))}
                  </div>
                </div>

                <label className="clean-form-label">
                  <span>人物站位轴线</span>
                  <input
                    className="input"
                    value={moodAxisNote}
                    placeholder="例如：左沈渡 / 右林见月（禁止越轴）"
                    onChange={(e) => setMoodAxisNote(e.target.value)}
                  />
                </label>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  {sceneHeader?.previousSceneId ? (
                    <button
                      type="button"
                      className="clean-pill-btn"
                      disabled={moodBusy || readOnly}
                      onClick={() => void handleCopyPreviousMood()}
                    >
                      沿用上一场影调
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    className="clean-pill-btn is-charcoal"
                    data-testid="clean-mood-save-btn"
                    disabled={moodBusy || readOnly}
                    onClick={() => void handleSaveMood()}
                  >
                    {moodBusy ? '保存中…' : '保存影调'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* [导出本场影片 ▾] Menu */}
          <div className="clean-popover-wrap">
            <button
              type="button"
              className="clean-pill-btn is-charcoal"
              data-testid="clean-export-btn"
              disabled={exportingMp4}
              onClick={() => {
                setExportOpen((v) => !v);
                setMoodOpen(false);
              }}
            >
              {exportingMp4 ? '合成导出中…' : '导出本场影片 ▾'}
            </button>

            {exportOpen && (
              <div className="clean-popover clean-export-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="clean-menu-item"
                  data-testid="clean-export-mp4"
                  disabled={readOnly || orderedSegments.length === 0}
                  onClick={() => void syncVisualTracksAndRenderMp4()}
                >
                  <strong>合成画面 MP4</strong>
                  <small>自动按 ★ 采用条与特写切镜拼出纯画面成片</small>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="clean-menu-item"
                  data-testid="clean-export-nle"
                  onClick={() => {
                    setExportOpen(false);
                    setNleExportOpen(true);
                  }}
                >
                  <strong>导出 FCPXML / OTIO 至达芬奇</strong>
                  <small>含各镜保底条与多机位时间线工程包</small>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {ffmpegMissingNotice && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '10px 20px',
            background: '#fffbeb',
            borderBottom: '1px solid #fde68a',
            fontSize: 12.5,
            color: '#92400e',
          }}
        >
          <span>尚未检测到 FFmpeg 可执行文件，无法在本地拼接 MP4。可点击右侧按钮一键安装内置便携版。</span>
          <button
            type="button"
            className="clean-pill-btn is-charcoal"
            disabled={ffmpegInstalling}
            onClick={() => void handleInstallFfmpeg()}
          >
            {ffmpegInstalling ? '正在下载安装 FFmpeg…' : '一键安装内置 FFmpeg'}
          </button>
        </div>
      )}

      {/* Empty State: Centered 400px Card */}
      {orderedSegments.length === 0 ? (
        <div className="clean-empty-wrap">
          <div className="clean-empty-card" data-testid="clean-scene-empty-card">
            <div style={{ textAlign: 'center', display: 'grid', gap: 4 }}>
              <strong style={{ fontSize: 16 }}>{divisionTitle}</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                先按剧本自动切分镜头并绑定造型道具，随后直接生成成片画面
              </span>
            </div>

            <div className="clean-seg-capsule" role="group" aria-label="拍摄机位模式">
              <button
                type="button"
                className={`clean-seg-btn${shootingMode === 'single' ? ' is-active' : ''}`}
                aria-pressed={shootingMode === 'single'}
                onClick={() => changeShootingMode('single')}
              >
                顺拍单机位（省心推荐）
              </button>
              <button
                type="button"
                className={`clean-seg-btn${shootingMode === 'multi' ? ' is-active' : ''}`}
                aria-pressed={shootingMode === 'multi'}
                onClick={() => changeShootingMode('multi')}
              >
                多角度机位（全景+反打+特写）
              </button>
            </div>

            <div className="clean-form-label">
              <span>单镜头时长上限</span>
              <div className="clean-mini-pills">
                {[5, 8, 10, 15].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`clean-mini-pill${maxShotSeconds === sec ? ' is-active' : ''}`}
                    onClick={() => setMaxShotSeconds(sec)}
                  >
                    {sec}秒
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="clean-empty-cta"
              data-testid="clean-auto-split-btn"
              disabled={readOnly || autoSplitting || !projectId}
              onClick={() => void handleAutoSplitAndPrompt()}
            >
              {autoSplitting ? '处理中…' : '按剧本自动拆分镜头并生成提示词'}
            </button>

            {autoSplitNotice && (
              <div style={{ fontSize: 12, color: '#6e6e73', textAlign: 'center' }} role="status">
                {autoSplitNotice}
              </div>
            )}

            <div style={{ textAlign: 'center' }}>
              <button
                type="button"
                className="clean-script-link"
                onClick={() => setShowManualSplit((v) => !v)}
              >
                手动划分时间段
              </button>
            </div>

            {showManualSplit && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr auto',
                  gap: 8,
                  alignItems: 'end',
                  paddingTop: 6,
                  borderTop: '1px solid #f0f0f3',
                }}
              >
                <label className="clean-form-label">
                  <span>镜头数</span>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={120}
                    value={manualCount}
                    onChange={(e) => setManualCount(e.target.value)}
                  />
                </label>
                <label className="clean-form-label">
                  <span>每镜秒数</span>
                  <input
                    className="input"
                    type="number"
                    min={5}
                    max={30}
                    value={manualPerSec}
                    onChange={(e) => setManualPerSec(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="clean-pill-btn is-charcoal"
                  disabled={readOnly || autoSplitting}
                  onClick={() => void handleManualSplit()}
                >
                  创建
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Golden 3-Zone Studio */
        <div className="clean-workspace" data-testid="clean-scene-studio">
          <div className="clean-stage-grid">
            {/* Zone 1: Pure Dark Cinema Monitor */}
            <div className="clean-monitor-col">
              <div
                className="clean-cinema-frame"
                style={{ aspectRatio: cssAspectRatioFromDpLock(dpLock?.aspectRatio) }}
              >
                {activeMonitorVideoUrl ? (
                  <video
                    ref={mainVideoRef}
                    key={`${selectedSegmentId ?? 'none'}:${activeMonitorVideoUrl}`}
                    src={activeMonitorVideoUrl}
                    controls
                    autoPlay={scenePlaying}
                    preload="metadata"
                    onTimeUpdate={(e) => setMonitorTimeSec(e.currentTarget.currentTime)}
                    onEnded={() => {
                      if (!scenePlaying || !selectedSegment) return;
                      const idx = orderedSegments.findIndex((s) => s.id === selectedSegment.id);
                      const nextReady = orderedSegments
                        .slice(idx + 1)
                        .find((s) => Boolean(preferredTakeForSegment(s.id)));
                      if (nextReady) {
                        void store.selectSegment(nextReady.id);
                      } else {
                        setScenePlaying(false);
                      }
                    }}
                  />
                ) : (
                  <div className="clean-cinema-placeholder">
                    <Icon name="play" size={24} />
                    <span>
                      {selectedSegment
                        ? `镜头 ${String(selectedSegment.order + 1).padStart(2, '0')} 待拍画面`
                        : '请选择镜头'}
                    </span>
                  </div>
                )}

                {activeCutawayUrl && (
                  <video
                    ref={cutawayVideoRef}
                    className="clean-cinema-cutaway-layer"
                    src={activeCutawayUrl}
                    muted
                    playsInline
                    preload="metadata"
                  />
                )}
              </div>

              <div className="clean-playback-bar">
                <button
                  type="button"
                  className="clean-pill-btn"
                  disabled={!activeMonitorVideoUrl}
                  onClick={() => {
                    setScenePlaying(false);
                    if (mainVideoRef.current) {
                      if (mainVideoRef.current.paused) {
                        void mainVideoRef.current.play().catch(() => undefined);
                      } else {
                        mainVideoRef.current.pause();
                      }
                    }
                  }}
                >
                  ▶ 播本镜头
                </button>
                <button
                  type="button"
                  className="clean-pill-btn"
                  disabled={orderedSegments.every((s) => !preferredTakeForSegment(s.id))}
                  onClick={() => {
                    if (scenePlaying) {
                      setScenePlaying(false);
                      mainVideoRef.current?.pause();
                      return;
                    }
                    const firstReady = orderedSegments.find((s) => Boolean(preferredTakeForSegment(s.id)));
                    if (firstReady) {
                      setScenePlaying(true);
                      void store.selectSegment(firstReady.id);
                    }
                  }}
                >
                  {scenePlaying ? '❚❚ 停止连播' : '▶▶ 整场连播'}
                </button>
              </div>

              {/* Takes Picker Bar */}
              <div className="clean-takes-bar" data-testid="clean-takes-bar">
                <div className="clean-takes-pills">
                  <span className="muted" style={{ fontSize: 12 }}>
                    样片：
                  </span>
                  {activeSegmentTakes.length === 0 ? (
                    <span className="muted" style={{ fontSize: 12 }}>
                      暂无拍摄样片
                    </span>
                  ) : (
                    activeSegmentTakes.map((take, idx) => {
                      const isCurrent = activeTake?.id === take.id;
                      return (
                        <div
                          key={take.id}
                          className={`clean-take-pill${isCurrent ? ' is-active' : ''}${take.isCircleTake ? ' is-circled' : ''}`}
                        >
                          <button
                            type="button"
                            style={{
                              border: 0,
                              background: 'transparent',
                              padding: 0,
                              color: 'inherit',
                              font: 'inherit',
                              cursor: 'pointer',
                            }}
                            onClick={() =>
                              selectedSegment &&
                              void handleSelectOrCircleTake(selectedSegment, take, false)
                            }
                          >
                            {`${isCurrent ? '● ' : '○ '}第${idx + 1}条${take.isCircleTake ? '(采用)' : ''}`}
                          </button>
                          <button
                            type="button"
                            className={`clean-take-star${take.isCircleTake ? ' is-circled' : ''}`}
                            data-testid={`clean-take-star-${idx}`}
                            aria-label={`设第${idx + 1}条为采用`}
                            title="标星设为本镜头采用条"
                            disabled={readOnly}
                            onClick={() =>
                              selectedSegment &&
                              void handleSelectOrCircleTake(selectedSegment, take, true)
                            }
                          >
                            ★
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="clean-mini-pill"
                    disabled={!selectedSegment || readOnly || Boolean(shootingStage)}
                    onClick={() => selectedSegment && void shootSegmentTake(selectedSegment)}
                  >
                    + 再拍一条
                  </button>
                  <button
                    type="button"
                    className="clean-mini-pill"
                    disabled={!selectedSegment || readOnly}
                    onClick={() => selectedSegment && void handleImportTakeVideo(selectedSegment)}
                  >
                    导入本地视频
                  </button>
                </div>
              </div>
            </div>

            {/* Zone 2: Minimalist Right Shot Inspector Card */}
            <aside className="clean-inspector-card" data-testid="clean-shot-inspector">
              <div className="clean-inspector-head">
                <h2>
                  镜头 {selectedSegment ? String(selectedSegment.order + 1).padStart(2, '0') : '--'}
                </h2>
                {selectedSegment && (
                  <button
                    type="button"
                    className="clean-mini-pill"
                    onClick={() => setDurationModalOpen(true)}
                    title="调整镜头时长"
                  >
                    {durationLabel(selectedSegment.durationSeconds)}
                  </button>
                )}
              </div>

              {/* Bound Appearance / Scene / Props Chips */}
              <div className="clean-form-label">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>出镜参考（自动匹配，点击可换造型）</span>
                  <button
                    type="button"
                    className="clean-script-link"
                    disabled={readOnly}
                    onClick={() =>
                      void store.mutate({
                        action: 'sync-scene-assets',
                        workId,
                        actOrEpisodeId: divisionId,
                      })
                    }
                  >
                    自动同步
                  </button>
                </div>
                <div className="clean-ref-row">
                  {boundCharactersForShot.map((charView) => (
                    <button
                      key={charView.binding.id}
                      type="button"
                      className="clean-ref-chip"
                      disabled={readOnly}
                      onClick={() => setEditingCharacter(charView)}
                      title="点击更换本镜头角色造型或服装"
                    >
                      <span className="clean-ref-avatar">
                        <PortfolioPortrait
                          store={store}
                          assetId={charView.snapshot?.portraitAssetId}
                          assetVersionId={charView.snapshot?.portraitAssetVersionId}
                        />
                      </span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {charView.snapshot?.name ?? '角色'}
                        {charView.snapshot?.stateName ? `·${charView.snapshot.stateName}` : ''}
                      </span>
                    </button>
                  ))}

                  {boundAssetsForShot.map(({ id, asset, meta }) => (
                    <button
                      key={id}
                      type="button"
                      className="clean-ref-chip"
                      disabled={readOnly}
                      onClick={() => setMaterialsModalOpen(true)}
                      title={asset?.label}
                    >
                      <span className="clean-ref-avatar">
                        {meta?.kind === 'SCENE' ? '景' : meta?.kind === 'COSTUME' ? '衣' : '物'}
                      </span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {asset?.label}
                      </span>
                    </button>
                  ))}

                  <button
                    type="button"
                    className="clean-mini-pill"
                    disabled={readOnly}
                    onClick={() => setMaterialsModalOpen(true)}
                  >
                    + 增减参考
                  </button>
                </div>
              </div>

              {/* Prompt Textbox */}
              <div className="clean-form-label">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>画面提示词</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {promptDirty && (
                      <button
                        type="button"
                        className="clean-mini-pill is-active"
                        disabled={promptSaving || readOnly}
                        onClick={() => void handleSavePrompt()}
                      >
                        {promptSaving ? '保存中…' : '保存修改'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="clean-script-link"
                      disabled={!selectedSegment || promptSaving || readOnly}
                      onClick={() => void handleRegenerateCurrentShotPrompt()}
                    >
                      AI 重写
                    </button>
                  </div>
                </div>
                <textarea
                  className="clean-prompt-box"
                  value={promptDraft}
                  placeholder="暂无画面提示词，可点击「AI 重写」或直接在此输入拍摄描述…"
                  disabled={readOnly}
                  onChange={(e) => {
                    setPromptDraft(e.target.value);
                    setPromptDirty(true);
                  }}
                  onBlur={() => {
                    if (promptDirty) void handleSavePrompt();
                  }}
                />
              </div>

              {/* Conditional Voice Reference Toggle */}
              {matchedVoiceSeedCharacters.length > 0 && (
                <label className="clean-voice-seed-check" data-testid="clean-h3-voice-seed-toggle">
                  <input
                    type="checkbox"
                    checked={includeVoiceSeeds}
                    onChange={(e) => setIncludeVoiceSeeds(e.target.checked)}
                  />
                  <span>
                    附带角色音色参考（{matchedVoiceSeedCharacters.join('、')} · 供支持唇形/原声的模型参考）
                  </span>
                </label>
              )}

              {/* Generate Action Footer */}
              <div className="clean-inspector-foot">
                <span className="muted" style={{ fontSize: 12 }}>
                  模型：
                  {videoPreset && MODEL_PRESET_LABELS[videoPreset]
                    ? MODEL_PRESET_LABELS[videoPreset]
                    : comfyConnection?.status === 'CONNECTED'
                      ? '已连云端算力'
                      : '未连接云端模型'}
                </span>
                <button
                  type="button"
                  className="clean-pill-btn is-charcoal"
                  data-testid="clean-generate-video-btn"
                  disabled={!selectedSegment || readOnly || Boolean(shootingStage)}
                  onClick={() => selectedSegment && void shootSegmentTake(selectedSegment)}
                >
                  {shootingStage ?? '生成视频'}
                </button>
              </div>
            </aside>
          </div>

          {/* Zone 3: 16:9 Bottom Storyboard Filmstrip */}
          <section className="clean-filmstrip-section" data-testid="clean-filmstrip">
            <div className="clean-filmstrip-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <strong style={{ fontSize: 13 }}>
                  本场镜头带（共 {orderedSegments.length} 个镜头 · 总长 {totalSceneDurationSec}s）
                </strong>
                <div className="clean-mini-pills" role="group" aria-label="拍摄模式">
                  <button
                    type="button"
                    className={`clean-mini-pill${shootingMode === 'single' ? ' is-active' : ''}`}
                    onClick={() => changeShootingMode('single')}
                  >
                    单机位
                  </button>
                  <button
                    type="button"
                    className={`clean-mini-pill${shootingMode === 'multi' ? ' is-active' : ''}`}
                    onClick={() => changeShootingMode('multi')}
                  >
                    多角度
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="clean-pill-btn"
                  disabled={readOnly || batchShooting}
                  onClick={() => setConfirmResplitOpen(true)}
                >
                  重拆镜头
                </button>
                {batchShooting ? (
                  <button
                    type="button"
                    className="clean-pill-btn"
                    onClick={() => {
                      batchCancelRef.current = true;
                    }}
                  >
                    停止批量
                  </button>
                ) : (
                  <button
                    type="button"
                    className="clean-pill-btn is-charcoal"
                    data-testid="clean-batch-shoot-btn"
                    disabled={readOnly}
                    onClick={() => void handleBatchShootScene()}
                  >
                    批量拍完本场
                  </button>
                )}
              </div>
            </div>

            <div className="clean-filmstrip-track">
              {orderedSegments.map((seg) => {
                const isSelected = seg.id === selectedSegmentId;
                const prefTake = preferredTakeForSegment(seg.id);
                const firstFrame = sceneFrames[seg.id]?.first;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    className={`clean-shot-card${isSelected ? ' is-selected' : ''}`}
                    onClick={() => void store.selectSegment(seg.id)}
                  >
                    <div className="clean-shot-thumb">
                      <FilmstripShotThumb
                        projectId={projectId}
                        store={store}
                        take={prefTake}
                        firstFrameAssetId={firstFrame?.assetId}
                        firstFrameVersionId={firstFrame?.assetVersionId}
                      />
                    </div>
                    <div className="clean-shot-meta">
                      <span>
                        {String(seg.order + 1).padStart(2, '0')} · {seg.durationSeconds.toFixed(1)}s
                      </span>
                      <span style={{ color: prefTake?.isCircleTake ? '#10b981' : prefTake ? '#6e6e73' : '#d1d1d6' }}>
                        {prefTake?.isCircleTake ? '★' : prefTake ? '●' : '○'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Multi-angle Cutaway Row */}
            {shootingMode === 'multi' && selectedSegment && (
              <div className="clean-cutaway-row" data-testid="clean-cutaway-row">
                <span className="muted">特写遮盖层：</span>
                {v2CutawaysForSelected.map(({ clip, startSec, endSec }) => (
                  <span key={clip.id} className="clean-cutaway-chip">
                    <span>
                      {clip.label} ({startSec.toFixed(1)}s–{endSec.toFixed(1)}s)
                    </span>
                    <button
                      type="button"
                      aria-label={`移除${clip.label}`}
                      style={{ border: 0, background: 'transparent', cursor: 'pointer', color: '#86868b' }}
                      onClick={() => void handleRemoveCutaway(clip.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  className="clean-mini-pill"
                  data-testid="clean-add-cutaway-btn"
                  disabled={readOnly}
                  onClick={() => {
                    setCutawayStartSec('1.0');
                    setCutawayEndSec(
                      Math.min(selectedSegment.durationSeconds, 3.0).toFixed(1),
                    );
                    setCutawayAssetId(activeVideoAssets[0]?.id ?? '');
                    setCutawayModalOpen(true);
                  }}
                >
                  ↳ + 补拍特写切镜
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-modals (kept strictly minimal & reused) */}
      {editingCharacter !== null && (
        <PortfolioCharacterEditor
          state={state}
          store={store}
          existing={editingCharacter === 'OPEN' ? null : editingCharacter}
          onClose={() => setEditingCharacter(null)}
        />
      )}

      {materialsModalOpen && (
        <PortfolioModal wide title="调整本镜头出镜资产" onClose={() => setMaterialsModalOpen(false)}>
          <PortfolioSegmentAssets state={state} store={store} />
        </PortfolioModal>
      )}

      {durationModalOpen && selectedSegment && (
        <PortfolioSegmentDurationEditor
          state={state}
          store={store}
          segment={selectedSegment}
          onClose={() => setDurationModalOpen(false)}
        />
      )}

      {confirmResplitOpen && (
        <PortfolioConfirmModal
          title="重新拆分本场镜头？"
          body="将清空本场当前分段槽位并回到「按剧本自动拆分镜头」页面，已生成的项目视频文件仍安全保留在素材库。"
          okLabel="清空并重拆"
          danger
          onConfirm={() => {
            if (!workId || !divisionId) return;
            void store
              .mutate({
                action: 'clear-scene-segments',
                workId,
                actOrEpisodeId: divisionId,
                confirmArchive: true,
              })
              .then((ok) => {
                if (ok) {
                  void store.navigate({ selectedSegmentId: null, selectedNodeId: null });
                }
              });
          }}
          onClose={() => setConfirmResplitOpen(false)}
        />
      )}

      {cutawayModalOpen && selectedSegment && (
        <PortfolioModal
          title={`镜头 ${String(selectedSegment.order + 1).padStart(2, '0')} · 叠加特写切镜`}
          onClose={() => setCutawayModalOpen(false)}
        >
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label className="clean-form-label">
                <span>切入时间 (秒)</span>
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min={0}
                  max={selectedSegment.durationSeconds}
                  value={cutawayStartSec}
                  onChange={(e) => setCutawayStartSec(e.target.value)}
                />
              </label>
              <label className="clean-form-label">
                <span>切出时间 (秒)</span>
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min={0.5}
                  max={selectedSegment.durationSeconds}
                  value={cutawayEndSec}
                  onChange={(e) => setCutawayEndSec(e.target.value)}
                />
              </label>
            </div>

            <label className="clean-form-label">
              <span>切镜说明（如：怀表特写 / 眼神反打）</span>
              <input
                className="input"
                value={cutawayLabel}
                onChange={(e) => setCutawayLabel(e.target.value)}
              />
            </label>

            {activeVideoAssets.length > 0 && (
              <label className="clean-form-label">
                <span>选用项目已有特写视频</span>
                <select
                  className="input"
                  value={cutawayAssetId}
                  onChange={(e) => setCutawayAssetId(e.target.value)}
                >
                  {activeVideoAssets.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="foot" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={cutawayBusy}
                onClick={() => void handleImportCutawayVideo()}
              >
                导入本地特写视频并叠加
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setCutawayModalOpen(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={cutawayBusy || !cutawayAssetId}
                  onClick={() => void handleSaveCutaway(cutawayAssetId)}
                >
                  {cutawayBusy ? '写入中…' : '保存特写覆盖层'}
                </button>
              </div>
            </div>
          </div>
        </PortfolioModal>
      )}

      {nleExportOpen && projectId && (
        <NleExportDialog
          projectId={projectId}
          workId={workId}
          workTitle={activeWork ? divisionTitle : undefined}
          divisionId={divisionId}
          onClose={() => setNleExportOpen(false)}
        />
      )}
    </div>
  );
}
