import { snapTelaH3Frames } from '@hairuibo/ipc-contracts';
import { usePortfolioVideoEngine } from './portfolio-video-engine';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AssemblyClipDto,
  AssemblyCutDto,
  DailiesTakeDto,
  FilmProductionApi,
  PortfolioLoadView,
  ReplaceAssemblyClipInputDto,
  SceneDpLockAspectRatio,
  SceneDpLockDofStyle,
  SceneDpLockDto,
} from '@hairuibo/ipc-contracts';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import {
  portfolioSegmentAssetIds,
  type PortfolioSegment,
  type SegmentShotBinding,
} from '@hairuibo/portfolio-domain';
import type { PortfolioCharacterView } from '@hairuibo/portfolio-production';
import {
  countPerformableSceneChars,
  estimatePerformableSceneSeconds,
  promptScriptScenes,
} from '@hairuibo/prompt-domain';
import { readMedia } from '../characters/AssetMedia';
import {
  loadProjectCharacterBehaviors,
  type CharacterBehaviorEntry,
} from '../characters/behavior-lookup';
import { readWorkPackPart } from '../../shared/work-pack';
import { rememberPortfolioTelaLaunch, requestOpenTelaShot } from '../tela/tela-shot-handoff';
import { PortfolioSegmentFrames } from './PortfolioSegmentFrames';
import {
  buildUniformSegmentDurations,
  planSceneCoverageWithAi,
  planSceneSegmentsWithAi,
} from '../prompt-workspace/scene-auto-segment';
import { matchScriptSceneToPortfolioUnit } from '../prompt-workspace/script-scene-match';
import { NleExportDialog } from '../shared/NleExportDialog';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import {
  loadFilmShootingMode,
  saveFilmShootingMode,
  type FilmShootingMode,
} from './film-pipeline/PortfolioFilmStepper';
import { PortfolioCharacterEditor } from './portfolio-character-editor';
import { usePortfolioMedia } from './portfolio-media';
import { PortfolioModal } from './portfolio-modal';
import { displayedSegmentPrompt, partitionSegmentPromptBindings } from './portfolio-prompt-panel';
import { generateScenePromptsInBatches } from './portfolio-scene-batch-prompts';
import { PortfolioSegmentAssets } from './portfolio-segment-assets';
import { PortfolioSegmentDurationEditor } from './portfolio-segment-duration-editor';
import {
  buildSceneSegmentFramesMap,
  clearLegacySceneSegmentFrames,
  saveSceneSegmentFrames,
  readLegacySceneSegmentFrames,
  shotFrameKey,
} from './portfolio-segment-frames';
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
  telaPayloadForPreview,
  type VideoAspectRatio,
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
import { SceneEmptySplitCard } from './studio/SceneEmptySplitCard';
import { SceneMonitor } from './studio/SceneMonitor';
import { SceneTopbar } from './studio/SceneTopbar';
import { ShotFilmstrip } from './studio/ShotFilmstrip';
import { ShotInspector } from './studio/ShotInspector';
import {
  SHOT_MAX_CAP_OPTIONS,
  loadSavedShotMaxCapChoice,
  saveShotMaxCapChoice,
  type CleanSceneHeaderProps,
  type SceneScriptStats,
  type ShotMaxCapChoice,
  type TargetDurationMode,
  type UnifiedShotTake,
} from './studio/studio-types';
import {
  snapSegmentCapPreset,
  subscribePromptSegmentationPrefs,
} from '../settings/settings-preferences';
import './clean-scene-studio.css';
export type { CleanSceneHeaderProps } from './studio/studio-types';
const LARGE_SCENE_SHOT_THRESHOLD = 12;
const LARGE_SCENE_DURATION_THRESHOLD_SEC = 120;
function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}
function getOptionalHairuiboApi(): Partial<Window['hairuiboAPI']> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: Partial<Window['hairuiboAPI']> }).hairuiboAPI;
}
function cssAspectRatioFromDpLock(
  ratio: SceneDpLockAspectRatio | undefined,
  workKind: 'MOVIE' | 'SHORT_DRAMA',
): string {
  const effective = ratio ?? (workKind === 'SHORT_DRAMA' ? '9:16' : '16:9');
  if (effective === '2.39:1') return '2.39 / 1';
  if (effective === '21:9') return '21 / 9';
  if (effective === '1.85:1') return '1.85 / 1';
  if (effective === '9:16') return '9 / 16';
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
      typeof getOptionalHairuiboApi()?.readAssetVersionBytes === 'function' && projectId && assetId,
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
  return <span>{take ? '加载中…' : '待拍'}</span>;
}
export function CleanSceneStudio({
  state,
  store,
  onOpenPrompt: _onOpenPrompt,
  sceneMode = true,
  initialShotId = null,
  workKind: propWorkKind,
  sceneHeader,
}: PortfolioViewProps & {
  readonly onOpenPrompt: () => void;
  readonly sceneMode?: boolean;
  readonly initialShotId?: string | null;
  readonly workKind?: 'MOVIE' | 'SHORT_DRAMA';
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
  const workKind: 'MOVIE' | 'SHORT_DRAMA' =
    propWorkKind ?? (activeWork?.kind === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE');
  const divisionSource = state.sources?.divisions.find((d) => d.id === divisionId);
  const divisionTitle = sceneHeader?.sceneTitle || divisionSource?.title || '当前场次';
  const orderedSegments = useMemo(
    () =>
      (state.production?.state.segments ?? [])
        .filter((s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order),
    [state.production?.state.segments, divisionId],
  );
  const shotsBySegmentId = useMemo(() => {
    const map = new Map<string, SegmentShotBinding[]>();
    for (const sh of state.production?.state.shots ?? []) {
      if (sh.actOrEpisodeId !== divisionId || sh.state !== 'ACTIVE') continue;
      const list = map.get(sh.segmentId) ?? [];
      list.push(sh);
      map.set(sh.segmentId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order);
    }
    return map;
  }, [state.production?.state.shots, divisionId]);
  const isCoverageScene = useMemo(
    () =>
      workKind === 'MOVIE' &&
      orderedSegments.some(
        (s) => s.productionMode === 'COVERAGE' || (shotsBySegmentId.get(s.id)?.length ?? 0) > 0,
      ),
    [workKind, orderedSegments, shotsBySegmentId],
  );
  const selectedSegment =
    orderedSegments.find((s) => s.id === state.navigation?.selectedSegmentId) ??
    orderedSegments[0] ??
    null;
  const selectedSegmentId = selectedSegment?.id ?? null;
  const selectedIndex = selectedSegment
    ? orderedSegments.findIndex((s) => s.id === selectedSegment.id)
    : -1;
  const [selectedShotId, setSelectedShotId] = useState<string | null>(initialShotId);
  const beatSetups = useMemo(
    () => (selectedSegmentId ? (shotsBySegmentId.get(selectedSegmentId) ?? []) : []),
    [selectedSegmentId, shotsBySegmentId],
  );
  const activeShot = useMemo<SegmentShotBinding | null>(() => {
    if (!selectedSegment || !isCoverageScene || beatSetups.length === 0) return null;
    return (
      beatSetups.find((sh) => sh.shotId === selectedShotId) ??
      beatSetups.find((sh) => sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') ??
      beatSetups[0] ??
      null
    );
  }, [selectedSegment, isCoverageScene, beatSetups, selectedShotId]);
  const activeShotId = activeShot?.shotId ?? null;
  const [shootingMode, setShootingMode] = useState<FilmShootingMode>(() =>
    loadFilmShootingMode(workId, workKind),
  );
  useEffect(() => {
    setShootingMode(loadFilmShootingMode(workId, workKind));
  }, [workId, workKind]);
  const changeShootingMode = (mode: FilmShootingMode): void => {
    const safeMode = workKind === 'SHORT_DRAMA' ? 'single' : mode;
    setShootingMode(safeMode);
    saveFilmShootingMode(workId, safeMode);
  };
  useEffect(() => {
    if (!initialShotId || !state.production) return;
    const shotRow = state.production.state.shots.find(
      (s) => s.shotId === initialShotId && s.state === 'ACTIVE',
    );
    if (shotRow) {
      setSelectedShotId(shotRow.shotId);
      if (shotRow.segmentId !== selectedSegmentId) {
        void store.navigate({ selectedSegmentId: shotRow.segmentId });
      }
    }
  }, [initialShotId, divisionId]);
  const [shotMaxCapChoice, setShotMaxCapChoice] = useState<ShotMaxCapChoice>(() =>
    loadSavedShotMaxCapChoice(),
  );
  useEffect(() => {
    return subscribePromptSegmentationPrefs((prefs) => {
      const synced = String(
        snapSegmentCapPreset(prefs.customMaxSegmentSeconds),
      ) as ShotMaxCapChoice;
      setShotMaxCapChoice(synced);
    });
  }, []);
  const handleSelectShotMaxCap = useCallback((choice: ShotMaxCapChoice): void => {
    setShotMaxCapChoice(choice);
    saveShotMaxCapChoice(choice);
  }, []);

  const [targetDurationMode, setTargetDurationMode] = useState<TargetDurationMode>('auto');
  const [targetMinutes, setTargetMinutes] = useState<string>('1');
  const [targetSeconds, setTargetSeconds] = useState<string>('30');
  const sceneCastCount = useMemo(() => {
    const ids = new Set<string>();
    for (const b of state.production?.state.characterBindings ?? []) {
      if (b.actOrEpisodeId === divisionId && b.state !== 'ARCHIVED') ids.add(b.characterId);
    }
    return ids.size;
  }, [state.production?.state.characterBindings, divisionId]);
  const [scriptStats, setScriptStats] = useState<SceneScriptStats>({
    charCount: null,
    performableCharCount: null,
    castCount: sceneCastCount,
    estimatedDurationSeconds: divisionSource?.scene?.estimatedDurationSeconds ?? null,
    performableEstimatedSeconds: divisionSource?.scene?.estimatedDurationSeconds ?? null,
  });
  const [sceneScriptText, setSceneScriptText] = useState<string | null>(null);
  const [seriesSharedAssetIds, setSeriesSharedAssetIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [characterBehaviorEntries, setCharacterBehaviorEntries] = useState<
    readonly CharacterBehaviorEntry[]
  >([]);
  const [framesModalOpen, setFramesModalOpen] = useState(false);
  const [framesRev, setFramesRev] = useState(0);
  const migratedFramesScopeRef = useRef<Set<string>>(new Set());
  const [autoSplitting, setAutoSplitting] = useState(false);
  const [autoSplitStep, setAutoSplitStep] = useState<0 | 1 | 2 | 3>(0);
  const [autoSplitNotice, setAutoSplitNotice] = useState<string | null>(null);
  const [splitPreviewPending, setSplitPreviewPending] = useState<{
    readonly shotCount: number;
    readonly totalSeconds: number;
  } | null>(null);
  const [batchPrompting, setBatchPrompting] = useState(false);
  const [batchPromptProgress, setBatchPromptProgress] = useState<{
    readonly completed: number;
    readonly total: number;
    readonly detailText?: string;
  } | null>(null);
  const activePromptRequestIdRef = useRef<string | null>(null);
  const promptCancelRequestedRef = useRef(false);
  const [showManualSplit, setShowManualSplit] = useState(false);
  const [manualCount, setManualCount] = useState('4');
  const [manualPerSec, setManualPerSec] = useState('6');
  const [moodOpen, setMoodOpen] = useState(false);
  const [dpLock, setDpLock] = useState<SceneDpLockDto | null>(null);
  const [moodRatio, setMoodRatio] = useState<SceneDpLockAspectRatio>(() =>
    workKind === 'SHORT_DRAMA' ? '9:16' : '21:9',
  );
  const [moodKeyLight, setMoodKeyLight] = useState('');
  const [moodKelvin, setMoodKelvin] = useState('4800');
  const [moodFocalMm, setMoodFocalMm] = useState('35');
  const [moodAxisNote, setMoodAxisNote] = useState('');
  const [moodLutId, setMoodLutId] = useState('');
  const [moodContrast, setMoodContrast] = useState('');
  const [moodDof, setMoodDof] = useState<SceneDpLockDofStyle | ''>('');
  const [moodBusy, setMoodBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [nleExportOpen, setNleExportOpen] = useState(false);
  const [ffmpegMissingNotice, setFfmpegMissingNotice] = useState(false);
  const [ffmpegInstalling, setFfmpegInstalling] = useState(false);
  const [exportingMp4, setExportingMp4] = useState(false);
  const [dailiesTakes, setDailiesTakes] = useState<readonly DailiesTakeDto[]>([]);
  const [localClips, setLocalClips] = useState<readonly PortfolioVideoClipEntry[]>(() =>
    loadSceneVideoClips(projectId, divisionId),
  );
  const [activeCut, setActiveCut] = useState<AssemblyCutDto | null>(null);
  const [cutClips, setCutClips] = useState<readonly AssemblyClipDto[]>([]);
  const [selectedTakeKeyBySeg, setSelectedTakeKeyBySeg] = useState<Record<string, string>>({});
  const [previewMode, setPreviewMode] = useState<'shot' | 'roughcut'>('shot');
  const [scenePlaying, setScenePlaying] = useState(false);
  const [isMainPaused, setIsMainPaused] = useState(true);
  const [monitorTimeSec, setMonitorTimeSec] = useState(0);
  const mainVideoRef = useRef<HTMLVideoElement>(null);
  const cutawayVideoRef = useRef<HTMLVideoElement>(null);
  const roughCutSubVideoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!isCoverageScene && previewMode !== 'shot') {
      setPreviewMode('shot');
    }
  }, [isCoverageScene, previewMode]);
  const [promptDraft, setPromptDraft] = useState('');
  const [promptDirty, setPromptDirty] = useState(false);
  const [promptSaving, setPromptSaving] = useState(false);
  const [includeVoiceSeeds, setIncludeVoiceSeeds] = useState(true);
  const [editingCharacter, setEditingCharacter] = useState<PortfolioCharacterView | null | 'OPEN'>(
    null,
  );
  const [materialsModalOpen, setMaterialsModalOpen] = useState(false);
  const [durationModalOpen, setDurationModalOpen] = useState(false);
  const [confirmResplitOpen, setConfirmResplitOpen] = useState(false);
  const [cutawayModalOpen, setCutawayModalOpen] = useState(false);
  const [videoEngine, setVideoEngine] = usePortfolioVideoEngine(projectId);
  const effectiveMaxShotSec = Number(shotMaxCapChoice);
  const [comfyConnection, setComfyConnection] = useState<ComfyConnectionView | null>(null);
  const [videoPreset, setVideoPreset] = useState<VideoPreview['preset']>(null);
  const [shootingStage, setShootingStage] = useState<string | null>(null);
  const [shootingSegmentId, setShootingSegmentId] = useState<string | null>(null);
  const [shootingShotId, setShootingShotId] = useState<string | null>(null);
  const [batchShooting, setBatchShooting] = useState(false);
  const batchCancelRef = useRef(false);
  const mountedRef = useRef(true);
  const scopeRef = useRef({ projectId, divisionId });
  scopeRef.current = { projectId, divisionId };
  const [cutawayStartSec, setCutawayStartSec] = useState('2.0');
  const [cutawayEndSec, setCutawayEndSec] = useState('4.0');
  const [cutawayLabel, setCutawayLabel] = useState('手部 / 局部特写切镜');
  const [cutawayAssetId, setCutawayAssetId] = useState('');
  const [cutawayBusy, setCutawayBusy] = useState(false);
  useEffect(() => {
    const initialEst = divisionSource?.scene?.estimatedDurationSeconds ?? null;
    setSplitPreviewPending(null);
    setScriptStats({
      charCount: null,
      performableCharCount: null,
      castCount: sceneCastCount,
      estimatedDurationSeconds: initialEst,
      performableEstimatedSeconds: initialEst,
    });
    const api = getOptionalHairuiboApi();
    if (!projectId || !workId || !divisionId || !api) return undefined;
    let alive = true;
    const loadStats = async (): Promise<void> => {
      if (
        typeof api.listScriptDocuments === 'function' &&
        typeof api.getScriptDocument === 'function'
      ) {
        try {
          const docsRes = await api.listScriptDocuments({ projectId, storyId: workId });
          const docs = docsRes.records
            .filter(
              (d) => d.projectId === projectId && d.storyId === workId && d.status === 'ACTIVE',
            )
            .sort((a, b) =>
              a.documentType === b.documentType ? 0 : a.documentType === 'MAIN' ? -1 : 1,
            );
          const fakePortfolio: PortfolioLoadView = {
            production: state.production,
            sources: state.sources ?? {
              works: [],
              divisions: [],
              characters: [],
              assets: [],
              promptHistory: null,
            },
          };
          for (const doc of docs) {
            const full = await api.getScriptDocument({ projectId, documentId: doc.id });
            const matched = promptScriptScenes(full.blocks).find(
              (sc) =>
                sc.sceneId === divisionId ||
                matchScriptSceneToPortfolioUnit(sc, workId, fakePortfolio)?.id === divisionId,
            );
            if (matched && alive) {
              setSceneScriptText(matched.text);
              const est = matched.estimatedDurationSeconds ?? initialEst;
              const perfChars = countPerformableSceneChars(matched);
              const perfEst = estimatePerformableSceneSeconds(matched, {
                workKind,
                storedEstimatedDurationSeconds: est,
              });
              setScriptStats((prev) => ({
                charCount: matched.text.length,
                performableCharCount: perfChars,
                castCount: prev.castCount,
                estimatedDurationSeconds: est,
                performableEstimatedSeconds: perfEst,
              }));
              const seedSec = est ?? perfEst;
              if (seedSec !== null) {
                setTargetMinutes(String(Math.floor(seedSec / 60)));
                setTargetSeconds(String(Math.round(seedSec % 60)));
              }
              break;
            }
          }
        } catch {
          /* optional script telemetry */
        }
      }
    };
    void loadStats();
    return () => {
      alive = false;
    };
  }, [projectId, workId, divisionId, workKind]);
  useEffect(() => {
    if (!projectId) {
      setCharacterBehaviorEntries([]);
      return undefined;
    }
    let alive = true;
    void loadProjectCharacterBehaviors(projectId).then((entries) => {
      if (alive) setCharacterBehaviorEntries(entries);
    });
    return () => {
      alive = false;
    };
  }, [projectId]);
  const activeWorkTitle = state.sources?.works.find((w) => w.id === workId)?.title ?? '';
  useEffect(() => {
    const api = getOptionalHairuiboApi()?.seriesBible;
    const part = readWorkPackPart(activeWorkTitle);
    if (!projectId || !part || typeof api?.GET !== 'function') {
      setSeriesSharedAssetIds(new Set());
      return undefined;
    }
    let cancelled = false;
    void api
      .GET({ projectId, platform: workKind, seriesName: part.name })
      .then((res) => {
        if (!cancelled) setSeriesSharedAssetIds(new Set(res.record.sharedAssetIds));
      })
      .catch(() => {
        if (!cancelled) setSeriesSharedAssetIds(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, workKind, activeWorkTitle]);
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
            const isAlive = (): boolean => mountedRef.current;
            if (isAlive()) setCutClips(detail.clips);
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
  const takesByShotId = useMemo(() => {
    const map = new Map<string, UnifiedShotTake[]>();
    for (const seg of orderedSegments) {
      for (const sh of shotsBySegmentId.get(seg.id) ?? []) {
        const list: UnifiedShotTake[] = [];
        const seenAssetKey = new Set<string>();
        const dbTakes = dailiesTakes.filter(
          (t) => t.shotId === sh.shotId && t.scope === 'SETUP',
        );
        for (const dt of dbTakes) {
          const aKey = `${dt.assetId}:${dt.assetVersionId ?? ''}`;
          seenAssetKey.add(aKey);
          list.push({
            id: `dt:${dt.id}`,
            takeId: dt.id,
            shotId: dt.shotId,
            scope: dt.scope,
            assetId: dt.assetId,
            assetVersionId: dt.assetVersionId,
            label: dt.label || `第${list.length + 1}条`,
            isCircleTake: dt.isCircleTake,
            durationMs: dt.durationMs,
          });
        }
        for (const clip of clipsForSegment(localClips, seg.id)) {
          if (clip.shotId !== sh.shotId) continue;
          const aKey = `${clip.assetId}:${clip.assetVersionId ?? ''}`;
          if (seenAssetKey.has(aKey)) continue;
          seenAssetKey.add(aKey);
          list.push({
            id: `clip:${clip.id}`,
            shotId: sh.shotId,
            scope: 'SETUP',
            assetId: clip.assetId,
            assetVersionId: clip.assetVersionId ?? null,
            label: clip.label || `第${list.length + 1}条`,
            isCircleTake: false,
            durationMs: null,
          });
        }
        map.set(sh.shotId, list);
      }
    }
    return map;
  }, [orderedSegments, shotsBySegmentId, dailiesTakes, localClips]);

  const takesBySegmentId = useMemo(() => {
    const map = new Map<string, UnifiedShotTake[]>();
    for (const seg of orderedSegments) {
      const list: UnifiedShotTake[] = [];
      const seenAssetKey = new Set<string>();
      const dbTakes = dailiesTakes.filter(
        (t) =>
          (t.segmentId === seg.id || t.segmentIds.includes(seg.id)) &&
          t.scope !== 'SCENE' &&
          !t.shotId,
      );
      for (const dt of dbTakes) {
        const aKey = `${dt.assetId}:${dt.assetVersionId ?? ''}`;
        seenAssetKey.add(aKey);
        list.push({
          id: `dt:${dt.id}`,
          takeId: dt.id,
          shotId: dt.shotId,
          scope: dt.scope,
          assetId: dt.assetId,
          assetVersionId: dt.assetVersionId,
          label: dt.label || `第${list.length + 1}条`,
          isCircleTake: dt.isCircleTake,
          durationMs: dt.durationMs,
        });
      }
      for (const clip of clipsForSegment(localClips, seg.id)) {
        if (clip.shotId) continue;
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
      if (
        backend &&
        backend.status === 'SUCCEEDED' &&
        !backend.sourceGap &&
        backend.binding.assetId
      ) {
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
      map.set(seg.id, list);
    }
    return map;
  }, [orderedSegments, dailiesTakes, localClips, state]);

  const preferredTakeForShot = useCallback(
    (shotId: string): UnifiedShotTake | null => {
      const list = takesByShotId.get(shotId) ?? [];
      if (list.length === 0) return null;
      const pickedKey = selectedTakeKeyBySeg[`shot:${shotId}`];
      if (pickedKey) {
        const hit = list.find((t) => t.id === pickedKey);
        if (hit) return hit;
      }
      return list.find((t) => t.isCircleTake) ?? list[0] ?? null;
    },
    [takesByShotId, selectedTakeKeyBySeg],
  );

  const preferredTakeForSegment = useCallback(
    (segId: string): UnifiedShotTake | null => {
      const segSetups = shotsBySegmentId.get(segId) ?? [];
      if (isCoverageScene && segSetups.length > 0) {
        const master =
          segSetups.find(
            (sh) => (sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') && preferredTakeForShot(sh.shotId),
          ) ?? segSetups.find((sh) => preferredTakeForShot(sh.shotId));
        if (master) return preferredTakeForShot(master.shotId);
      }
      const list = takesBySegmentId.get(segId) ?? [];
      if (list.length === 0) return null;
      const pickedKey = selectedTakeKeyBySeg[segId];
      if (pickedKey) {
        const hit = list.find((t) => t.id === pickedKey);
        if (hit) return hit;
      }
      return list.find((t) => t.isCircleTake) ?? list[0] ?? null;
    },
    [isCoverageScene, shotsBySegmentId, preferredTakeForShot, takesBySegmentId, selectedTakeKeyBySeg],
  );

  const activeSegmentTakes = useMemo(() => {
    if (activeShot) return takesByShotId.get(activeShot.shotId) ?? [];
    return selectedSegmentId ? (takesBySegmentId.get(selectedSegmentId) ?? []) : [];
  }, [activeShot, takesByShotId, selectedSegmentId, takesBySegmentId]);

  const masterShotForSelectedBeat = useMemo(() => {
    if (!selectedSegment || !isCoverageScene || beatSetups.length === 0) return null;
    return (
      beatSetups.find(
        (sh) => (sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') && preferredTakeForShot(sh.shotId),
      ) ??
      beatSetups.find((sh) => preferredTakeForShot(sh.shotId)) ??
      null
    );
  }, [selectedSegment, isCoverageScene, beatSetups, preferredTakeForShot]);

  const activeTake = useMemo(() => {
    if (previewMode === 'roughcut' && isCoverageScene && masterShotForSelectedBeat) {
      return preferredTakeForShot(masterShotForSelectedBeat.shotId);
    }
    if (activeShot) return preferredTakeForShot(activeShot.shotId);
    return selectedSegmentId ? preferredTakeForSegment(selectedSegmentId) : null;
  }, [
    previewMode,
    isCoverageScene,
    masterShotForSelectedBeat,
    activeShot,
    preferredTakeForShot,
    selectedSegmentId,
    preferredTakeForSegment,
  ]);
  const activeMonitorVideoUrl = useObjectAssetUrl(
    projectId,
    activeTake?.assetId,
    activeTake?.assetVersionId,
  );
  useEffect(() => {
    setIsMainPaused(!scenePlaying);
    setMonitorTimeSec(0);
  }, [activeMonitorVideoUrl, scenePlaying]);

  const roughCutActiveSubCut = useMemo(() => {
    if (previewMode !== 'roughcut' || !isCoverageScene || !selectedSegment) return null;
    const rolePriority = (role?: string): number => {
      if (role === 'INSERT') return 3;
      if (role === 'CU' || role === 'REACTION') return 2;
      if (role === 'OTS' || role === 'MCU') return 1;
      return 0;
    };
    const candidates = beatSetups
      .filter((sh) => sh.shotId !== masterShotForSelectedBeat?.shotId)
      .map((sh) => {
        const take = preferredTakeForShot(sh.shotId);
        if (!take) return null;
        const startSec = Math.max(0, sh.coverageStartOffsetSec ?? 0);
        const durSec = Math.max(1.8, sh.coverageDurationSec ?? selectedSegment.durationSeconds);
        return {
          shot: sh,
          take,
          startSec,
          endSec: Math.min(selectedSegment.durationSeconds, startSec + durSec),
          priority: rolePriority(sh.coverageRole),
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => b.priority - a.priority || a.startSec - b.startSec);
    return (
      candidates.find(
        (item) => monitorTimeSec >= item.startSec && monitorTimeSec < item.endSec,
      ) ?? null
    );
  }, [
    previewMode,
    isCoverageScene,
    selectedSegment,
    beatSetups,
    masterShotForSelectedBeat?.shotId,
    preferredTakeForShot,
    monitorTimeSec,
  ]);
  const roughCutSubUrl = useObjectAssetUrl(
    projectId,
    roughCutActiveSubCut?.take.assetId,
    roughCutActiveSubCut?.take.assetVersionId,
  );
  useEffect(() => {
    if (!roughCutSubVideoRef.current || !roughCutActiveSubCut || !roughCutSubUrl) return;
    const offset = Math.max(0, monitorTimeSec - roughCutActiveSubCut.startSec);
    if (Math.abs(roughCutSubVideoRef.current.currentTime - offset) > 0.35) {
      roughCutSubVideoRef.current.currentTime = offset;
    }
    if (mainVideoRef.current && !mainVideoRef.current.paused) {
      void roughCutSubVideoRef.current.play().catch(() => undefined);
    } else if (mainVideoRef.current?.paused && !roughCutSubVideoRef.current.paused) {
      roughCutSubVideoRef.current.pause();
    }
  }, [roughCutActiveSubCut, roughCutSubUrl, monitorTimeSec]);
  const segmentTimelineStartMsMap = useMemo(() => {
    const map = new Map<string, number>();
    let cursor = 0;
    for (const seg of orderedSegments) {
      map.set(seg.id, cursor);
      const pref =
        takesBySegmentId.get(seg.id)?.find((t) => t.isCircleTake) ??
        takesBySegmentId.get(seg.id)?.[0];
      cursor += pref?.durationMs ?? Math.round(seg.durationSeconds * 1000);
    }
    return map;
  }, [orderedSegments, takesBySegmentId]);
  const selectedShotStartSec = useMemo(() => {
    if (!selectedSegment) return 0;
    let sum = 0;
    for (const seg of orderedSegments) {
      if (seg.id === selectedSegment.id) break;
      sum += seg.durationSeconds;
    }
    return sum;
  }, [orderedSegments, selectedSegment]);
  const v2CutawaysForSelected = useMemo(() => {
    if (!selectedSegmentId) return [];
    const segStartMs = segmentTimelineStartMsMap.get(selectedSegmentId) ?? 0;
    return cutClips
      .filter((c) => c.trackId === 'V2' && c.segmentId === selectedSegmentId)
      .map((c) => {
        const startSec = Math.max(0, (c.timelineStartMs - segStartMs) / 1000);
        const durSec = Math.max(0.4, (c.sourceOutMs - c.sourceInMs) / 1000);
        return { clip: c, startSec, endSec: startSec + durSec };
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
  const currentShotPromptInfo = useMemo(() => {
    if (!selectedSegment) {
      return {
        promptText: '',
        primaryBindingId: null as string | null,
        currentBindings: [] as ReturnType<typeof partitionSegmentPromptBindings>['currentBindings'],
      };
    }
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
              configuration: history?.origins[binding.promptVersionId]?.configuration ?? null,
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
    if (activeShot) {
      const spb = activeShot.adoptedShotPromptBindingId
        ? shotPromptById.get(activeShot.adoptedShotPromptBindingId)
        : undefined;
      const adoptedForShot = spb
        ? bindings.find((b) => b.binding.id === spb.promptBindingId) ?? null
        : null;
      const shotVersionFilterId =
        adoptedForShot?.version?.shotId ?? `gemini-setup-${activeShot.shotId}`;
      const shotBindings = bindings.filter(
        (b) =>
          b.binding.id === adoptedForShot?.binding.id ||
          b.version?.shotId === shotVersionFilterId ||
          (activeShot.coreShotId ? b.version?.shotId === activeShot.coreShotId : false),
      );
      return {
        promptText: adoptedForShot?.version?.prompt ?? '',
        primaryBindingId: adoptedForShot?.binding.id ?? null,
        currentBindings: shotBindings.length > 0 ? shotBindings : adoptedForShot ? [adoptedForShot] : [],
      };
    }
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
      currentBindings: currentBindings.length > 0 ? currentBindings : bindings,
    };
  }, [selectedSegment, activeShot, state.production?.state, state.segmentView, state.sources?.promptHistory]);
  useEffect(() => {
    setPromptDraft(currentShotPromptInfo.promptText);
    setPromptDirty(false);
  }, [selectedSegmentId, activeShotId, currentShotPromptInfo.promptText]);
  const boundCharactersForShot = useMemo(() => {
    if (!selectedSegmentId) return [];
    const prod = state.production?.state;
    if (!prod) return [];
    const filterByShot = (list: readonly PortfolioCharacterView[]): PortfolioCharacterView[] => {
      if (!activeShot) return [...list];
      if (activeShot.targetCharacterIds && activeShot.targetCharacterIds.length > 0) {
        const allow = new Set(activeShot.targetCharacterIds);
        return list.filter((item) => allow.has(item.binding.characterId));
      }
      if (activeShot.coverageRole === 'INSERT' && activeShot.linkedAssetIds.length > 0) {
        return [];
      }
      return [...list];
    };
    if (
      state.segmentView?.prompt.segmentId === selectedSegmentId &&
      state.segmentView.characters.length > 0
    ) {
      return filterByShot(state.segmentView.characters);
    }
    const charById = new Map((state.sources?.characters ?? []).map((c) => [c.id, c]));
    return filterByShot(
      prod.characterBindings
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
        }),
    );
  }, [selectedSegmentId, activeShot, state, projectId, workId]);
  const boundAssetsForShot = useMemo(() => {
    if (!selectedSegmentId || !state.production?.state) return [];
    const ids =
      activeShot && activeShot.linkedAssetIds.length > 0
        ? new Set(activeShot.linkedAssetIds)
        : new Set(portfolioSegmentAssetIds(state.production.state, selectedSegmentId));
    const assetById = new Map((state.sources?.assets ?? []).map((a) => [a.id, a]));
    const metaMap = state.sources?.assetMeta ?? {};
    return [...ids]
      .map((id) => ({ asset: assetById.get(id), meta: metaMap[id], id }))
      .filter((entry) => entry.asset && entry.asset.type === 'IMAGE');
  }, [selectedSegmentId, activeShot, state.production?.state, state.sources?.assets, state.sources?.assetMeta]);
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
  const sceneFrames = useMemo(() => {
    void framesRev;
    return buildSceneSegmentFramesMap(
      state.production?.state,
      divisionId,
      state.sources?.assets,
      projectId,
    );
  }, [state.production?.state, divisionId, state.sources?.assets, projectId, framesRev]);

  useEffect(() => {
    const production = state.production?.state;
    if (!projectId || !workId || !divisionId || !production || readOnly) return;
    const scopeKey = JSON.stringify([projectId, divisionId]);
    if (migratedFramesScopeRef.current.has(scopeKey)) return;
    const legacy = readLegacySceneSegmentFrames(projectId, divisionId);
    if (!Object.keys(legacy).length) return;
    migratedFramesScopeRef.current.add(scopeKey);
    const migration = async (): Promise<void> => {
      for (const [key, pair] of Object.entries(legacy)) {
        if (scopeRef.current.projectId !== projectId || scopeRef.current.divisionId !== divisionId) return;
        const [segmentId, shotId] = key.split('::');
        const current = store.getState().production?.state;
        const segment = current?.segments.find((item) =>
          item.id === segmentId && item.workId === workId &&
          item.actOrEpisodeId === divisionId && item.state === 'ACTIVE');
        const target = segment && shotId
          ? current?.shots.find((item) => item.segmentId === segmentId && item.shotId === shotId && item.state === 'ACTIVE')
          : segment;
        if (segment && target) {
          const first = target.firstFrameAssetId === undefined ? pair.first : undefined;
          const last = target.lastFrameAssetId === undefined ? pair.last : undefined;
          if (first || last) {
            const ok = await store.mutate({
              action: 'set-segment-frames', workId, actOrEpisodeId: divisionId, segmentId: segment.id,
              ...(shotId ? { shotId } : {}),
              ...(first ? { firstFrameAssetId: first.assetId, firstFrameVersionId: first.assetVersionId ?? null } : {}),
              ...(last ? { lastFrameAssetId: last.assetId, lastFrameVersionId: last.assetVersionId ?? null } : {}),
            });
            if (!ok) continue;
          }
        }
        delete legacy[key];
        saveSceneSegmentFrames(projectId, divisionId, legacy);
      }
      if (!Object.keys(legacy).length) clearLegacySceneSegmentFrames(projectId, divisionId);
      if (mountedRef.current) setFramesRev((value) => value + 1);
    };
    void migration().finally(() => { migratedFramesScopeRef.current.delete(scopeKey); }).catch(() => undefined);
  }, [projectId, workId, divisionId, state.production?.state, readOnly, store]);
  const totalSceneDurationSec = useMemo(
    () => Math.round(orderedSegments.reduce((sum, s) => sum + s.durationSeconds, 0) * 10) / 10,
    [orderedSegments],
  );
  const pipelineStats = useMemo(() => {
    const totalShots = orderedSegments.length;
    const promptReadyShots = orderedSegments.filter((s) =>
      Boolean(s.adoptedPromptBindingId),
    ).length;
    const videoReadyShots = orderedSegments.filter((s) =>
      Boolean(preferredTakeForSegment(s.id)),
    ).length;
    const seeds = state.sources?.characterVoiceSeeds;
    const charBindings = state.production?.state.characterBindings ?? [];
    const voiceReadyShots = orderedSegments.filter((s) =>
      charBindings.some(
        (b) => b.segmentId === s.id && b.state !== 'ARCHIVED' && Boolean(seeds?.[b.characterId]),
      ),
    ).length;
    const allCoverageSetups = isCoverageScene
      ? orderedSegments.flatMap((s) => shotsBySegmentId.get(s.id) ?? [])
      : [];
    const coverageSummary =
      isCoverageScene && allCoverageSetups.length > 0
        ? (() => {
            const editSec = Math.round(totalSceneDurationSec * 10) / 10;
            const rawSec =
              Math.round(
                allCoverageSetups.reduce((sum, sh) => {
                  const parentSeg = orderedSegments.find((s) => s.id === sh.segmentId);
                  return sum + (sh.coverageDurationSec ?? parentSeg?.durationSeconds ?? 0);
                }, 0) * 10,
              ) / 10;
            const ratio = editSec > 0 ? Math.round((rawSec / editSec) * 100) / 100 : 0;
            return {
              beatCount: orderedSegments.length,
              setupCount: allCoverageSetups.length,
              readySetupPrompts: allCoverageSetups.filter((sh) =>
                Boolean(sh.adoptedShotPromptBindingId),
              ).length,
              filmedSetups: allCoverageSetups.filter((sh) =>
                Boolean(preferredTakeForShot(sh.shotId)),
              ).length,
              editSec,
              rawSec,
              ratio,
            };
          })()
        : undefined;
    const hasComposedSceneTake = dailiesTakes.some(
      (t) => t.divisionId === divisionId && t.scope === 'SCENE' && t.sourceKind === 'COMPOSED',
    );
    return {
      totalShots,
      promptReadyShots,
      videoReadyShots,
      voiceReadyShots,
      hasFinalCut:
        hasComposedSceneTake || Boolean(activeCut && cutClips.some((c) => c.trackId === 'V1')),
      ...(coverageSummary ? { coverageSummary } : {}),
    };
  }, [
    orderedSegments,
    preferredTakeForSegment,
    preferredTakeForShot,
    isCoverageScene,
    shotsBySegmentId,
    totalSceneDurationSec,
    dailiesTakes,
    divisionId,
    activeCut,
    cutClips,
    state.sources?.characterVoiceSeeds,
    state.production?.state.characterBindings,
  ]);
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
        colorTempKelvin:
          Number.isInteger(kelvin) && kelvin >= 1500 && kelvin <= 15000 ? kelvin : null,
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
  const fixedTargetSeconds = useMemo(() => {
    if (targetDurationMode !== 'fixed') return null;
    const mins = Math.max(0, Number(targetMinutes) || 0);
    const secs = Math.max(0, Number(targetSeconds) || 0);
    const total = Math.round((mins * 60 + secs) * 10) / 10;
    return Number.isFinite(total) && total > 0 ? total : null;
  }, [targetDurationMode, targetMinutes, targetSeconds]);
  const handleChangeTargetDurationMode = (mode: TargetDurationMode): void => {
    setTargetDurationMode(mode);
    if (mode === 'fixed') {
      const seedSec =
        scriptStats.estimatedDurationSeconds ?? scriptStats.performableEstimatedSeconds ?? 90;
      setTargetMinutes(String(Math.floor(seedSec / 60)));
      setTargetSeconds(String(Math.round(seedSec % 60)));
    }
  };
  const handleCancelBatchPrompts = useCallback((): void => {
    promptCancelRequestedRef.current = true;
    const reqId = activePromptRequestIdRef.current;
    const promptApi = getOptionalHairuiboApi()?.promptWorkspace;
    if (reqId && projectId && typeof promptApi?.CANCEL === 'function') {
      void promptApi
        .CANCEL({
          projectId,
          sessionId,
          revision: 0,
          requestId: crypto.randomUUID(),
          cancelledRequestId: reqId,
        })
        .catch(() => undefined);
    }
  }, [projectId, sessionId]);
  const handleBatchGenerateScenePrompts = useCallback(async (): Promise<void> => {
    if (!projectId || !workId || !divisionId || readOnly || batchPrompting) return;
    const prodState = store.getState().production?.state;
    const currentSegs = (prodState?.segments ?? [])
      .filter((s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    if (currentSegs.length === 0) return;
    const segIds = new Set(currentSegs.map((s) => s.id));
    const currentShots = (prodState?.shots ?? []).filter(
      (sh) => sh.state === 'ACTIVE' && segIds.has(sh.segmentId),
    );
    const useCoverageSetups =
      workKind === 'MOVIE' &&
      (currentSegs.some((s) => s.productionMode === 'COVERAGE') || currentShots.length > 0) &&
      currentShots.length > 0;
    const readyCount = useCoverageSetups
      ? currentShots.filter((sh) => Boolean(sh.adoptedShotPromptBindingId)).length
      : currentSegs.filter((s) => Boolean(s.adoptedPromptBindingId)).length;
    const initialTotal = useCoverageSetups ? currentShots.length : currentSegs.length;
    promptCancelRequestedRef.current = false;
    setSplitPreviewPending(null);
    setBatchPrompting(true);
    setBatchPromptProgress({ completed: readyCount, total: initialTotal });
    try {
      const res = await generateScenePromptsInBatches({
        projectId,
        sessionId,
        store,
        workId,
        divisionId,
        divisionKind: sceneMode ? 'SCENE' : 'EPISODE',
        divisionTitle,
        workKind,
        onRequestStarted: (reqId) => {
          activePromptRequestIdRef.current = reqId;
        },
        onProgress: (prog) => {
          if (mountedRef.current && scopeRef.current.divisionId === divisionId) {
            setBatchPromptProgress(prog);
          }
        },
        isCancelled: () => promptCancelRequestedRef.current || !mountedRef.current,
      });
      if (!mountedRef.current || scopeRef.current.divisionId !== divisionId) return;
      if (res.cancelled) {
        toast(`已停止生成提示词，已保留完成的前 ${res.completed}/${res.total} 镜。`);
      } else {
        toast(
          useCoverageSetups
            ? `已为本场全部 ${res.total} 个机位生成并绑定提示词。`
            : `已为本场全部 ${res.total} 个镜头生成并绑定提示词。`,
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        toast(describeIpcError(err));
      }
    } finally {
      activePromptRequestIdRef.current = null;
      if (mountedRef.current) {
        setBatchPrompting(false);
        setBatchPromptProgress(null);
      }
    }
  }, [
    projectId,
    sessionId,
    store,
    workId,
    divisionId,
    sceneMode,
    divisionTitle,
    workKind,
    readOnly,
    batchPrompting,
    toast,
  ]);
  const handleAutoSplitAndPrompt = async (): Promise<void> => {
    if (!projectId || !workId || !divisionId || readOnly || autoSplitting) return;
    if (targetDurationMode === 'fixed' && (!fixedTargetSeconds || fixedTargetSeconds < 3)) {
      toast('指定总时长至少需要 3 秒。');
      return;
    }
    const useCoverageSplit = workKind === 'MOVIE' && shootingMode === 'multi';
    setSplitPreviewPending(null);
    setAutoSplitting(true);
    setAutoSplitStep(1);
    setAutoSplitNotice(
      useCoverageSplit
        ? '1/3 正在按戏剧节拍规划多角度覆盖机位（Coverage）…'
        : '1/3 正在按剧本智能拆解镜头…',
    );
    try {
      if (useCoverageSplit) {
        const covRes = await planSceneCoverageWithAi({
          projectId,
          sessionId,
          storyId: workId,
          divisionId,
          divisionKind: sceneMode ? 'SCENE' : 'EPISODE',
          maxSegmentSeconds: effectiveMaxShotSec,
          videoEngine,
          minSegmentSeconds: 4,
          targetDurationSeconds: targetDurationMode === 'fixed' ? fixedTargetSeconds : null,
        });
        if (covRes.skippedReason) {
          setAutoSplitNotice(covRes.skippedReason);
          toast(covRes.skippedReason);
          return;
        }
      } else {
        const res = await planSceneSegmentsWithAi({
          projectId,
          sessionId,
          storyId: workId,
          divisionId,
          divisionKind: sceneMode ? 'SCENE' : 'EPISODE',
          maxSegmentSeconds: effectiveMaxShotSec,
          videoEngine,
          minSegmentSeconds: 3,
          targetDurationSeconds: targetDurationMode === 'fixed' ? fixedTargetSeconds : null,
        });
        if (res.skippedReason) {
          setAutoSplitNotice(res.skippedReason);
          toast(res.skippedReason);
          return;
        }
      }
      await store.refreshStructure();
      setAutoSplitStep(2);
      setAutoSplitNotice('2/3 正在自动绑定出镜角色、服装与场景道具…');
      await store.mutate({
        action: 'sync-scene-assets',
        workId,
        actOrEpisodeId: divisionId,
      });
      const prodAfter = store.getState().production?.state;
      const createdSegments = (prodAfter?.segments ?? [])
        .filter((s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order);
      if (createdSegments[0]) {
        await store.selectSegment(createdSegments[0].id);
        const firstBeatShots = (prodAfter?.shots ?? [])
          .filter((sh) => sh.segmentId === createdSegments[0]!.id && sh.state === 'ACTIVE')
          .sort((a, b) => a.order - b.order);
        const firstMaster =
          firstBeatShots.find((sh) => sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') ??
          firstBeatShots[0];
        setSelectedShotId(firstMaster?.shotId ?? null);
      }
      const totalSec =
        Math.round(createdSegments.reduce((sum, seg) => sum + seg.durationSeconds, 0) * 10) / 10;
      const createdSetupCount = (prodAfter?.shots ?? []).filter(
        (sh) => sh.actOrEpisodeId === divisionId && sh.state === 'ACTIVE',
      ).length;
      setAutoSplitting(false);
      setAutoSplitStep(0);
      setAutoSplitNotice(null);
      if (
        (!useCoverageSplit && createdSegments.length > LARGE_SCENE_SHOT_THRESHOLD) ||
        totalSec > LARGE_SCENE_DURATION_THRESHOLD_SEC
      ) {
        setSplitPreviewPending({
          shotCount: useCoverageSplit ? createdSetupCount : createdSegments.length,
          totalSeconds: totalSec,
        });
        toast(
          useCoverageSplit
            ? `已规划 ${createdSegments.length} 个节拍（${createdSetupCount} 个机位，成片轴 ${durationLabel(totalSec)}），请确认后点击生成提示词。`
            : `已按剧本拆分为 ${createdSegments.length} 个镜头（共 ${durationLabel(totalSec)}），请确认时长后点击生成提示词。`,
        );
        return;
      }
      await handleBatchGenerateScenePrompts();
    } catch (err) {
      const msg = describeIpcError(err);
      setAutoSplitNotice(msg);
      toast(msg);
    } finally {
      setAutoSplitting(false);
      setAutoSplitStep(0);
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
  const handleSelectOrCircleTake = useCallback(
    async (segment: PortfolioSegment, take: UnifiedShotTake, circle: boolean): Promise<void> => {
      const targetShotId = take.shotId ?? (segment.id === selectedSegmentId ? activeShotId : null);
      const targetKey = targetShotId ? `shot:${targetShotId}` : segment.id;
      setSelectedTakeKeyBySeg((prev) => ({ ...prev, [targetKey]: take.id }));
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
            ...(targetShotId ? { shotId: targetShotId, scope: 'SETUP' as const } : { scope: 'SEGMENT' as const }),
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
    },
    [projectId, readOnly, workId, divisionId, selectedSegmentId, activeShotId, loadFilmTakesAndCut, toast],
  );
  const handleImportTakeVideo = async (segment: PortfolioSegment): Promise<void> => {
    const api = getOptionalHairuiboApi();
    const filmApi = getOptionalFilmApi();
    if (!projectId || readOnly || typeof api?.importAsset !== 'function') return;
    const targetShot = segment.id === selectedSegmentId ? activeShot : null;
    try {
      let imported = await api.importAsset({ projectId });
      if (imported.status === 'DUPLICATE_DECISION_REQUIRED') {
        imported = await api.importAsset({
          projectId,
          stagingId: imported.stagingId,
          duplicateDecision: 'KEEP_BOTH',
        });
      }
      if (imported.status === 'CANCELLED' || imported.status === 'DUPLICATE_DECISION_REQUIRED')
        return;
      const storedFile = 'storedFile' in imported ? imported.storedFile : undefined;
      const mimeType = storedFile?.mimeType ?? 'video/mp4';
      if (imported.type !== 'VIDEO' && !mimeType.startsWith('video/')) {
        toast('请选择视频文件 (.mp4 / .mov / .webm)');
        return;
      }
      const clipId = crypto.randomUUID();
      const label = targetShot
        ? `节拍${segment.order + 1}·${targetShot.label} 实拍导入`
        : `第${segment.order + 1}镜实拍导入`;
      addSceneVideoClip(projectId, divisionId, {
        id: clipId,
        scope: 'SEGMENT',
        segmentIds: [segment.id],
        ...(targetShot ? { shotId: targetShot.shotId } : {}),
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
          ...(targetShot ? { shotId: targetShot.shotId, scope: 'SETUP' as const } : { scope: 'SEGMENT' as const }),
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
    targetShotOverride?: SegmentShotBinding | null,
  ): Promise<boolean> => {
    const api = getOptionalHairuiboApi();
    const comfyApi = api?.comfyui;
    const tela = api?.tela;
    const useTela = videoEngine === 'TELA';
    if (!projectId || !divisionId || readOnly) {
      return false;
    }
    if (useTela ? !tela : !comfyApi || comfyConnection?.status !== 'CONNECTED') {
      toast(
        useTela
          ? 'Tela 接口不可用，请重新打开工作站。'
          : '请先在顶部或设置中连接 Colab / ComfyUI 视频生成服务。',
      );
      return false;
    }
    const targetShot =
      targetShotOverride !== undefined
        ? targetShotOverride
        : segment.id === selectedSegmentId
          ? activeShot
          : null;
    const effectiveDurSec = targetShot?.coverageDurationSec ?? segment.durationSeconds;
    const rawRatio = dpLock?.aspectRatio;
    const mappedRatio: VideoAspectRatio | undefined =
      rawRatio === '2.39:1' ? '21:9' : rawRatio === '1.85:1' ? '16:9' : rawRatio;
    const aspectRatio = mappedRatio ?? defaultVideoAspectRatio(state);
    const preview = buildVideoPreview(
      state,
      {
        segmentIds: [segment.id],
        ...(targetShot ? { shotId: targetShot.shotId } : {}),
        label: targetShot
          ? `节拍 ${String(segment.order + 1).padStart(2, '0')} · ${targetShot.label}`
          : `镜头 ${String(segment.order + 1).padStart(2, '0')}`,
        durationSeconds: effectiveDurSec,
      },
      sceneFrames,
      aspectRatio,
      useTela ? null : videoPreset,
      {
        engine: videoEngine,
        includeCharacterVoiceSeeds: includeVoiceSeedsOverride ?? includeVoiceSeeds,
      },
    );
    if (preview.issues.length > 0) {
      toast(preview.issues[0]!);
      return false;
    }
    const existingTakesCount = targetShot
      ? (takesByShotId.get(targetShot.shotId) ?? []).length
      : (takesBySegmentId.get(segment.id) ?? []).length;
    const enqueued = enqueueSceneVideoTasks(projectId, divisionId, [
      {
        scope: targetShot ? 'SETUP' : 'SEGMENT',
        segmentIds: [segment.id],
        ...(targetShot ? { shotId: targetShot.shotId } : {}),
        workId,
        engine: videoEngine,
        label: targetShot
          ? `${targetShot.label} · 第${existingTakesCount + 1}条`
          : `第${existingTakesCount + 1}条`,
        durationSeconds: effectiveDurSec,
        promptReadyCount: (
          targetShot ? Boolean(targetShot.adoptedShotPromptBindingId) : Boolean(segment.adoptedPromptBindingId)
        )
          ? 1
          : 0,
        totalSegmentCount: 1,
        hasStartFrame: Boolean(sceneFrames[segment.id]?.first),
        hasEndFrame: Boolean(sceneFrames[segment.id]?.last),
        aspectRatio,
      },
    ]);
    const task: PortfolioVideoTask | undefined = enqueued.tasks.at(-1);
    if (!task || enqueued.addedCount === 0) {
      toast('此机位已有待处理的视频任务。');
      return false;
    }
    const jobId = crypto.randomUUID();
    const running = { ...task, jobId };
    markSceneVideoTaskStatus(projectId, divisionId, task.id, 'running', { jobId });
    setShootingSegmentId(segment.id);
    setShootingShotId(targetShot?.shotId ?? null);
    setShootingStage(
      targetShot
        ? `正在拍节拍 ${String(segment.order + 1).padStart(2, '0')} · ${targetShot.label}…`
        : `正在拍镜头 ${String(segment.order + 1).padStart(2, '0')}…`,
    );
    try {
      const job =
        useTela && tela
          ? await tela.ENQUEUE_JOB({
              ...telaPayloadForPreview(preview),
              projectId,
              jobId,
              workId,
              divisionId,
              label: task.label,
              scope: targetShot ? 'SETUP' : 'SEGMENT',
              segmentIds: [segment.id],
              ...(targetShot ? { shotId: targetShot.shotId } : {}),
            })
          : await comfyApi?.GENERATE_VIDEO({ ...preview.request, jobId });
      if (job) {
        if (useTela && tela) {
          rememberPortfolioTelaLaunch({
            projectId,
            workId,
            divisionId,
            segmentId: segment.id,
            ...(targetShot ? { shotId: targetShot.shotId } : {}),
            jobId: job.jobId,
          });
        }
        applyPortfolioVideoStatus(projectId, divisionId, running, job);
      }
    } catch (error) {
      if (useTela && tela) {
        const recovered = await tela.JOB_STATUS({ projectId, jobId }).catch(() => null);
        if (recovered) {
          applyPortfolioVideoStatus(projectId, divisionId, running, recovered);
        } else {
          markSceneVideoTaskStatus(projectId, divisionId, task.id, 'failed', {
            errorMessage: describeIpcError(error),
          });
        }
      } else {
        updateSceneVideoTaskStage(projectId, divisionId, task.id, '连接中断，正在轮询任务状态…');
      }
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
        setShootingSegmentId(null);
        setShootingShotId(null);
        await loadFilmTakesAndCut();
        toast(
          targetShot
            ? `机位「${targetShot.label}」已拍完入库`
            : `镜头 ${String(segment.order + 1).padStart(2, '0')} 已拍完入库`,
        );
        return true;
      }
      if (!cur || cur.status !== 'running') {
        setShootingStage(null);
        setShootingSegmentId(null);
        setShootingShotId(null);
        if (cur?.errorMessage) toast(cur.errorMessage);
        return false;
      }
      const polled = await pollPortfolioVideoTask(comfyApi, projectId, divisionId, cur, tela);
      if (polled) setShootingStage(polled.stageLabel);
    }
    setShootingStage(null);
    setShootingSegmentId(null);
    setShootingShotId(null);
    return false;
  };
  const handleBatchShootScene = async (): Promise<void> => {
    if (batchShooting || orderedSegments.length === 0) return;
    batchCancelRef.current = false;
    setBatchShooting(true);
    const isBatchCancelled = (): boolean => batchCancelRef.current || !mountedRef.current;
    try {
      for (const seg of orderedSegments) {
        if (isBatchCancelled()) break;
        const hasTake = (takesBySegmentId.get(seg.id) ?? []).length > 0;
        if (hasTake) continue;
        await store.selectSegment(seg.id);
        const ok = await shootSegmentTake(seg, undefined, null);
        if (!ok) break;
      }
    } finally {
      setBatchShooting(false);
      setShootingStage(null);
      setShootingSegmentId(null);
      setShootingShotId(null);
    }
  };
  const runCoverageBatchSetups = async (filterRole: 'master' | 'sub'): Promise<void> => {
    if (batchShooting || !isCoverageScene) return;
    batchCancelRef.current = false;
    setBatchShooting(true);
    const isBatchCancelled = (): boolean => batchCancelRef.current || !mountedRef.current;
    try {
      for (const seg of orderedSegments) {
        if (isBatchCancelled()) break;
        const setups = shotsBySegmentId.get(seg.id) ?? [];
        for (const sh of setups) {
          if (isBatchCancelled()) break;
          const isMaster = sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE';
          if (filterRole === 'master' && !isMaster) continue;
          if (filterRole === 'sub' && isMaster) continue;
          if ((takesByShotId.get(sh.shotId) ?? []).length > 0) continue;
          setSelectedShotId(sh.shotId);
          await store.selectSegment(seg.id);
          const ok = await shootSegmentTake(seg, undefined, sh);
          if (!ok) return;
        }
      }
    } finally {
      setBatchShooting(false);
      setShootingStage(null);
      setShootingSegmentId(null);
      setShootingShotId(null);
    }
  };
  const handleBatchShootMasters = (): Promise<void> => runCoverageBatchSetups('master');
  const handleBatchShootSubSetups = (): Promise<void> => runCoverageBatchSetups('sub');
  const handleAddSetupToBeat = async (segId: string): Promise<void> => {
    const seg = orderedSegments.find((s) => s.id === segId);
    if (!seg || readOnly || !workId || !divisionId) return;
    const existingShots = shotsBySegmentId.get(segId) ?? [];
    const nextIdx = existingShots.length;
    const slotLetter = String.fromCharCode(65 + Math.min(nextIdx, 25));
    const beforeIds = new Set(existingShots.map((s) => s.shotId));
    const ok = await store.mutate({
      action: 'create-shot',
      workId,
      actOrEpisodeId: divisionId,
      segmentId: segId,
      label: `${slotLetter}机 副机位特写`,
    });
    if (!ok) return;
    const createdShot = (store.getState().production?.state.shots ?? []).find(
      (s) => s.segmentId === segId && s.state === 'ACTIVE' && !beforeIds.has(s.shotId),
    );
    if (createdShot) {
      await store.mutate({
        action: 'edit-shot',
        workId,
        actOrEpisodeId: divisionId,
        segmentId: segId,
        shotId: createdShot.shotId,
        patch: {
          coverageRole: 'CU',
          cameraSlot: `CAM_${slotLetter}`,
          lensMm: 50,
          coverageStartOffsetSec: 0,
          coverageDurationSec: Math.min(8, seg.durationSeconds),
        },
      });
      await store.selectSegment(segId);
      setSelectedShotId(createdShot.shotId);
      toast(`已为节拍 ${seg.order + 1} 添加「${createdShot.label}」`);
    }
  };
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
    const targetAspect = dpLock?.aspectRatio ?? (workKind === 'SHORT_DRAMA' ? '9:16' : '21:9');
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
      if (isCoverageScene && typeof filmApi?.composeSceneVideo === 'function') {
        await filmApi.composeSceneVideo({
          projectId,
          workId,
          divisionId,
          renderKey: `clean-export:${divisionId}`,
          transition: 'cut',
          quality: 'source',
          autoCoverageRoughCut: true,
          clips: [],
          ...(dpLock?.lutPresetId ? { diPreset: { lutPresetId: dpLock.lutPresetId } } : {}),
        });
        await loadFilmTakesAndCut();
        toast('已按多角度时间轴自动 L/J-Cut 顺片合成 MP4');
        return;
      }
      const cut = await ensureSceneVisualCut();
      if (!cut || typeof filmApi?.replaceAssemblyClips !== 'function') {
        toast('当前环境暂不支持纯画面合成导出');
        return;
      }
      const v1Clips: ReplaceAssemblyClipInputDto[] = [];
      let cursorMs = 0;
      for (const seg of orderedSegments) {
        const take = preferredTakeForSegment(seg.id);
        if (!take) continue;
        const durMs = Math.max(1000, take.durationMs ?? Math.round(seg.durationSeconds * 1000));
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
      toast('已安装内置便携版 FFmpeg，现在可以点击「导出本场 -> 合成画面 MP4」。');
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setFfmpegInstalling(false);
    }
  };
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
      if (imported.status === 'CANCELLED' || imported.status === 'DUPLICATE_DECISION_REQUIRED')
        return;
      setCutawayAssetId(imported.assetId);
      await handleSaveCutaway(imported.assetId);
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setCutawayBusy(false);
    }
  };
  const handleSavePrompt = async (): Promise<void> => {
    if (!selectedSegment || !promptDirty || promptSaving) {
      return;
    }
    const targetBindingId =
      currentShotPromptInfo.primaryBindingId ??
      currentShotPromptInfo.currentBindings[0]?.binding.id ??
      null;
    if (!targetBindingId) {
      toast('请先点击「↻ 重新编译」生成提示词槽位后再保存微调。');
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
        bindingId: targetBindingId,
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
  const handleAdoptPromptBinding = async (bindingId: string): Promise<void> => {
    if (!selectedSegment || readOnly || promptSaving) return;
    setPromptSaving(true);
    try {
      const ok = activeShot
        ? await store.mutate({
            action: 'bind-shot-prompt',
            workId,
            actOrEpisodeId: divisionId,
            segmentId: selectedSegment.id,
            shotId: activeShot.shotId,
            promptBindingId: bindingId,
            confirmReplace: true,
          })
        : await store.mutate({
            action: 'adopt-prompt',
            workId,
            actOrEpisodeId: divisionId,
            segmentId: selectedSegment.id,
            bindingId,
            confirmReplace: true,
          });
      if (ok) toast('已切换采用提示词版本');
    } finally {
      setPromptSaving(false);
    }
  };
  const handleQuickSetDuration = async (seconds: number): Promise<void> => {
    if (!selectedSegment || readOnly) return;
    if (activeShot) {
      const offset = activeShot.coverageStartOffsetSec ?? 0;
      const neededBeatSec = Number((offset + seconds).toFixed(1));
      if (
        neededBeatSec > selectedSegment.durationSeconds ||
        activeShot.coverageRole === 'MASTER' ||
        activeShot.coverageRole === 'WIDE'
      ) {
        const resized = await store.mutate({
          action: 'resize-segment',
          workId,
          actOrEpisodeId: divisionId,
          segmentId: selectedSegment.id,
          durationSeconds: Math.max(seconds, neededBeatSec),
        });
        if (!resized) return;
      }
      await store.mutate({
        action: 'edit-shot',
        workId,
        actOrEpisodeId: divisionId,
        segmentId: selectedSegment.id,
        shotId: activeShot.shotId,
        patch: { coverageDurationSec: seconds },
      });
      return;
    }
    await store.mutate({
      action: 'resize-segment',
      workId,
      actOrEpisodeId: divisionId,
      segmentId: selectedSegment.id,
      durationSeconds: seconds,
    });
  };
  const handleRegenerateCurrentShotPrompt = async (): Promise<void> => {
    if (!selectedSegment || !projectId || readOnly || promptSaving) return;
    setPromptSaving(true);
    try {
      if (activeShot) {
        const res = await regeneratePortfolioSegmentInPlace({
          project: { projectId, sessionId },
          store,
          workId,
          divisionId,
          divisionKind: sceneMode ? 'SCENE' : 'EPISODE',
          divisionTitle,
          segment: selectedSegment,
          portfolioShotId: activeShot.shotId,
          skipAutoAdopt: true,
        });
        const promptVersionId = res.versionIds.at(-1) ?? res.versionIds[0];
        if (promptVersionId) {
          await store.mutate({
            action: 'adopt-shot-prompts-batch',
            workId,
            actOrEpisodeId: divisionId,
            bindings: [
              { segmentId: selectedSegment.id, shotId: activeShot.shotId, promptVersionId },
            ],
            confirmReplace: true,
          });
        }
        toast(`已重写机位「${activeShot.label}」提示词`);
      } else {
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
      }
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setPromptSaving(false);
    }
  };
  const handleSelectShot = useCallback(
    (segId: string, shotId: string): void => {
      setSelectedShotId(shotId);
      if (segId !== selectedSegmentId) {
        void store.selectSegment(segId);
      }
    },
    [selectedSegmentId, store],
  );
  const handleChangePreviewMode = useCallback(
    (nextMode: 'shot' | 'roughcut'): void => {
      setPreviewMode(nextMode);
      if (nextMode === 'roughcut') {
        const firstReadyBeat = orderedSegments.find((s) =>
          (shotsBySegmentId.get(s.id) ?? []).some((sh) => Boolean(preferredTakeForShot(sh.shotId))),
        );
        if (firstReadyBeat) {
          setScenePlaying(true);
          const master = (shotsBySegmentId.get(firstReadyBeat.id) ?? []).find(
            (sh) =>
              (sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') &&
              Boolean(preferredTakeForShot(sh.shotId)),
          );
          if (master) setSelectedShotId(master.shotId);
          void store.selectSegment(firstReadyBeat.id);
        }
      } else {
        setScenePlaying(false);
        mainVideoRef.current?.pause();
        roughCutSubVideoRef.current?.pause();
      }
    },
    [orderedSegments, shotsBySegmentId, preferredTakeForShot, store],
  );
  const togglePlayShot = useCallback(() => {
    setScenePlaying(false);
    if (!mainVideoRef.current) return;
    if (mainVideoRef.current.paused) {
      void mainVideoRef.current.play().catch(() => undefined);
    } else {
      mainVideoRef.current.pause();
    }
  }, []);
  const togglePlayScene = useCallback(() => {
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
  }, [scenePlaying, orderedSegments, preferredTakeForSegment, store]);
  const anyModalOpen = Boolean(
    editingCharacter !== null ||
    materialsModalOpen ||
    framesModalOpen ||
    durationModalOpen ||
    confirmResplitOpen ||
    cutawayModalOpen ||
    nleExportOpen,
  );
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcutRef.current = (event) => {
    if (event.key === 'Escape') {
      if (moodOpen || exportOpen) {
        setMoodOpen(false);
        setExportOpen(false);
      }
      return;
    }
    if (anyModalOpen || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('input, textarea, select, [contenteditable]')
    ) {
      return;
    }
    if (event.key === 'ArrowLeft' && selectedIndex > 0) {
      event.preventDefault();
      void store.selectSegment(orderedSegments[selectedIndex - 1]!.id);
    } else if (
      event.key === 'ArrowRight' &&
      selectedIndex >= 0 &&
      selectedIndex < orderedSegments.length - 1
    ) {
      event.preventDefault();
      void store.selectSegment(orderedSegments[selectedIndex + 1]!.id);
    } else if (event.key === ' ' && activeMonitorVideoUrl) {
      event.preventDefault();
      togglePlayShot();
    } else if (
      (event.key === 's' || event.key === 'S') &&
      selectedSegment &&
      activeTake &&
      !readOnly
    ) {
      event.preventDefault();
      void handleSelectOrCircleTake(selectedSegment, activeTake, true);
    } else if (
      (event.key === 'g' || event.key === 'G') &&
      selectedSegment &&
      !readOnly &&
      !shootingStage
    ) {
      event.preventDefault();
      void shootSegmentTake(selectedSegment);
    }
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => shortcutRef.current(event);
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  const activeVideoAssets = useMemo(
    () => (state.sources?.assets ?? []).filter((a) => a.type === 'VIDEO'),
    [state.sources?.assets],
  );
  const aspectRatioCss = cssAspectRatioFromDpLock(dpLock?.aspectRatio, workKind);
  const prevSegmentLastFrame = useMemo(() => {
    if (selectedIndex <= 0) return undefined;
    const prevSeg = orderedSegments[selectedIndex - 1];
    if (!prevSeg) return undefined;
    const prevShots = shotsBySegmentId.get(prevSeg.id) ?? [];
    const prevMaster =
      prevShots.find((sh) => sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') ??
      prevShots[0];
    return (
      (prevMaster ? sceneFrames[shotFrameKey(prevSeg.id, prevMaster.shotId)]?.last : undefined) ??
      sceneFrames[prevSeg.id]?.last
    );
  }, [selectedIndex, orderedSegments, shotsBySegmentId, sceneFrames]);
  const activeFramesPair = useMemo(() => {
    if (!selectedSegment) return undefined;
    if (isCoverageScene && activeShot) {
      return sceneFrames[shotFrameKey(selectedSegment.id, activeShot.shotId)];
    }
    return sceneFrames[selectedSegment.id];
  }, [selectedSegment, isCoverageScene, activeShot, sceneFrames]);
  const sceneNumLabel = sceneHeader
    ? `${sceneHeader.unitLabel || '场'}次 ${String(sceneHeader.sceneIndex + 1).padStart(2, '0')}`
    : '本场';
  return (
    <div className="clean-studio-root" data-testid="clean-scene-studio-root">
      <SceneTopbar
        {...(sceneHeader ? { sceneHeader } : {})}
        divisionTitle={divisionTitle}
        workKind={workKind}
        pipeline={pipelineStats}
        readOnly={readOnly}
        dpLock={dpLock}
        moodOpen={moodOpen}
        setMoodOpen={setMoodOpen}
        moodRatio={moodRatio}
        setMoodRatio={setMoodRatio}
        moodKeyLight={moodKeyLight}
        setMoodKeyLight={setMoodKeyLight}
        moodKelvin={moodKelvin}
        setMoodKelvin={setMoodKelvin}
        moodFocalMm={moodFocalMm}
        setMoodFocalMm={setMoodFocalMm}
        moodAxisNote={moodAxisNote}
        setMoodAxisNote={setMoodAxisNote}
        moodLutId={moodLutId}
        setMoodLutId={setMoodLutId}
        setMoodContrast={setMoodContrast}
        setMoodDof={setMoodDof}
        moodBusy={moodBusy}
        onSaveMood={handleSaveMood}
        onCopyPreviousMood={handleCopyPreviousMood}
        exportOpen={exportOpen}
        setExportOpen={setExportOpen}
        exportingMp4={exportingMp4}
        hasSegments={orderedSegments.length > 0}
        onExportMp4={syncVisualTracksAndRenderMp4}
        onOpenNleExport={() => setNleExportOpen(true)}
        sceneScriptText={sceneScriptText}
        currentShotExcerpt={currentShotPromptInfo.promptText || null}
        batchPrompting={batchPrompting}
        batchPromptProgress={batchPromptProgress}
        splitPreviewPending={splitPreviewPending}
        totalSceneDurationLabel={durationLabel(totalSceneDurationSec)}
        onCancelBatchPrompts={handleCancelBatchPrompts}
        onBatchGeneratePrompts={handleBatchGenerateScenePrompts}
        onRequestResplit={() => setConfirmResplitOpen(true)}
        ffmpegMissingNotice={ffmpegMissingNotice}
        ffmpegInstalling={ffmpegInstalling}
        onInstallFfmpeg={handleInstallFfmpeg}
      />

      {orderedSegments.length === 0 ? (
        <SceneEmptySplitCard
          workKind={workKind}
          sceneNumberLabel={sceneNumLabel}
          divisionTitle={divisionTitle}
          scriptStats={{
            ...scriptStats,
            castCount: Math.max(scriptStats.castCount, sceneCastCount),
          }}
          targetDurationMode={targetDurationMode}
          setTargetDurationMode={handleChangeTargetDurationMode}
          targetMinutes={targetMinutes}
          setTargetMinutes={setTargetMinutes}
          targetSeconds={targetSeconds}
          setTargetSeconds={setTargetSeconds}
          fixedTargetSeconds={fixedTargetSeconds}
          shotMaxCapChoice={shotMaxCapChoice}
          onSelectShotMaxCap={handleSelectShotMaxCap}
          effectiveMaxShotSec={effectiveMaxShotSec}
          videoEngine={videoEngine}
          onVideoEngineChange={setVideoEngine}
          shootingMode={shootingMode}
          onChangeShootingMode={changeShootingMode}
          autoSplitting={autoSplitting}
          autoSplitNotice={autoSplitNotice}
          autoSplitStep={autoSplitStep}
          showManualSplit={showManualSplit}
          setShowManualSplit={setShowManualSplit}
          manualCount={manualCount}
          setManualCount={setManualCount}
          manualPerSec={manualPerSec}
          setManualPerSec={setManualPerSec}
          readOnly={readOnly}
          hasProject={Boolean(projectId)}
          onAutoSplit={handleAutoSplitAndPrompt}
          onManualSplit={handleManualSplit}
        />
      ) : (
        <div className="clean-workspace" data-testid="clean-scene-studio">
          <div className="clean-stage-grid">
            <SceneMonitor
              aspectRatioCss={aspectRatioCss}
              mainVideoRef={mainVideoRef}
              cutawayVideoRef={cutawayVideoRef}
              activeMonitorVideoUrl={activeMonitorVideoUrl}
              activeCutawayUrl={activeCutawayUrl}
              selectedSegment={selectedSegment}
              selectedIndex={Math.max(0, selectedIndex)}
              totalShots={orderedSegments.length}
              activeTake={activeTake}
              activeSegmentTakes={activeSegmentTakes}
              scenePlaying={scenePlaying}
              setScenePlaying={setScenePlaying}
              isMainPaused={isMainPaused}
              onVideoPlayStateChange={setIsMainPaused}
              monitorTimeSec={monitorTimeSec}
              setMonitorTimeSec={setMonitorTimeSec}
              totalSceneDurationSec={totalSceneDurationSec}
              selectedShotStartSec={selectedShotStartSec}
              onVideoEnded={() => {
                if (!scenePlaying || !selectedSegment) return;
                const idx = orderedSegments.findIndex((s) => s.id === selectedSegment.id);
                if (isCoverageScene) {
                  const nextBeat = orderedSegments.slice(idx + 1).find((s) =>
                    (shotsBySegmentId.get(s.id) ?? []).some((sh) =>
                      Boolean(preferredTakeForShot(sh.shotId)),
                    ),
                  );
                  if (nextBeat) {
                    const nextShots = shotsBySegmentId.get(nextBeat.id) ?? [];
                    const nextMaster =
                      nextShots.find(
                        (sh) =>
                          (sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') &&
                          Boolean(preferredTakeForShot(sh.shotId)),
                      ) ?? nextShots.find((sh) => Boolean(preferredTakeForShot(sh.shotId)));
                    if (nextMaster) setSelectedShotId(nextMaster.shotId);
                    void store.selectSegment(nextBeat.id);
                  } else {
                    setScenePlaying(false);
                  }
                  return;
                }
                const nextReady = orderedSegments
                  .slice(idx + 1)
                  .find((s) => Boolean(preferredTakeForSegment(s.id)));
                if (nextReady) {
                  void store.selectSegment(nextReady.id);
                } else {
                  setScenePlaying(false);
                }
              }}
              hasAnyReadyTake={orderedSegments.some((s) => Boolean(preferredTakeForSegment(s.id)))}
              onTogglePlayScene={togglePlayScene}
              onTogglePlayShot={togglePlayShot}
              onSelectOrCircleTake={handleSelectOrCircleTake}
              onShootTake={shootSegmentTake}
              onImportTakeVideo={handleImportTakeVideo}
              readOnly={readOnly}
              shootingBusy={Boolean(shootingStage)}
              isCoverageScene={isCoverageScene}
              previewMode={previewMode}
              onChangePreviewMode={handleChangePreviewMode}
              beatSetups={beatSetups}
              activeShot={activeShot}
              onSelectShot={(shotId) => {
                setPreviewMode('shot');
                setScenePlaying(false);
                setSelectedShotId(shotId);
              }}
              preferredTakeForShot={preferredTakeForShot}
              roughCutSubUrl={roughCutSubUrl}
              roughCutSubVideoRef={roughCutSubVideoRef}
              activeSetupLabel={
                previewMode === 'roughcut' && roughCutActiveSubCut
                  ? `顺片预演 · ${roughCutActiveSubCut.shot.label}`
                  : previewMode === 'roughcut' && masterShotForSelectedBeat
                    ? `顺片预演 · ${masterShotForSelectedBeat.label}`
                    : activeShot
                      ? `${activeShot.cameraSlot ? `${activeShot.cameraSlot} · ` : ''}${activeShot.label}`
                      : null
              }
            />

            <ShotInspector
              store={store}
              selectedSegment={selectedSegment}
              activeShot={activeShot}
              dpLock={dpLock}
              boundCharactersForShot={boundCharactersForShot}
              boundAssetsForShot={boundAssetsForShot}
              seriesSharedAssetIds={seriesSharedAssetIds}
              matchedVoiceSeedCharacters={matchedVoiceSeedCharacters}
              firstFrame={activeFramesPair?.first ?? null}
              lastFrame={activeFramesPair?.last ?? null}
              onOpenFramesModal={() => setFramesModalOpen(true)}
              promptDraft={promptDraft}
              setPromptDraft={setPromptDraft}
              promptDirty={promptDirty}
              setPromptDirty={setPromptDirty}
              promptSaving={promptSaving}
              promptVersionBindings={currentShotPromptInfo.currentBindings}
              activePromptBindingId={currentShotPromptInfo.primaryBindingId}
              onAdoptPromptBinding={handleAdoptPromptBinding}
              characterBehaviorEntries={characterBehaviorEntries}
              includeVoiceSeeds={includeVoiceSeeds}
              setIncludeVoiceSeeds={setIncludeVoiceSeeds}
              readOnly={readOnly}
              videoPreset={videoPreset}
              videoEngine={videoEngine}
              onVideoEngineChange={getOptionalHairuiboApi()?.tela ? setVideoEngine : undefined}
              comfyConnection={comfyConnection}
              shootingStage={shootingStage}
              longVideoFrames={videoEngine === 'TELA' && selectedSegment
                ? snapTelaH3Frames(activeShot?.coverageDurationSec ?? selectedSegment.durationSeconds)
                : 0}
              workId={workId}
              divisionId={divisionId}
              onOpenDurationModal={() => setDurationModalOpen(true)}
              onQuickSetDuration={handleQuickSetDuration}
              onOpenInTela={() => {
                if (!selectedSegment) return;
                requestOpenTelaShot({
                  projectId,
                  workId,
                  divisionId,
                  segmentId: selectedSegment.id,
                  ...(activeShot ? { shotId: activeShot.shotId } : {}),
                });
              }}
              onEditCharacter={(charView) => setEditingCharacter(charView)}
              onOpenMaterialsModal={() => setMaterialsModalOpen(true)}
              onSavePrompt={handleSavePrompt}
              onRegeneratePrompt={handleRegenerateCurrentShotPrompt}
              onShootTake={shootSegmentTake}
            />
          </div>

          <ShotFilmstrip
            state={state}
            workKind={workKind}
            orderedSegments={orderedSegments}
            selectedSegment={selectedSegment}
            selectedSegmentId={selectedSegmentId}
            totalSceneDurationSec={totalSceneDurationSec}
            scriptEstimatedSeconds={scriptStats.estimatedDurationSeconds}
            shootingMode={shootingMode}
            onChangeShootingMode={changeShootingMode}
            readOnly={readOnly}
            batchShooting={batchShooting}
            shootingSegmentId={shootingSegmentId}
            shootingShotId={shootingShotId}
            isCoverageScene={isCoverageScene}
            shotsBySegmentId={shotsBySegmentId}
            activeShotId={activeShotId}
            preferredTakeForShot={preferredTakeForShot}
            onSelectShot={handleSelectShot}
            onAddSetupToBeat={handleAddSetupToBeat}
            onBatchShootMasters={handleBatchShootMasters}
            onBatchShootSubSetups={handleBatchShootSubSetups}
            preferredTakeForSegment={preferredTakeForSegment}
            renderThumb={(seg, prefTake) => {
              const segShots = shotsBySegmentId.get(seg.id) ?? [];
              const masterShot =
                segShots.find((sh) => sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') ??
                segShots[0];
              const firstFrame =
                (isCoverageScene && masterShot
                  ? sceneFrames[shotFrameKey(seg.id, masterShot.shotId)]?.first
                  : undefined) ?? sceneFrames[seg.id]?.first;
              return (
                <FilmstripShotThumb
                  projectId={projectId}
                  store={store}
                  take={prefTake}
                  firstFrameAssetId={firstFrame?.assetId}
                  firstFrameVersionId={firstFrame?.assetVersionId}
                />
              );
            }}
            cutClips={cutClips}
            onSelectSegment={(segId) => {
              const firstShot =
                (shotsBySegmentId.get(segId) ?? []).find(
                  (sh) => sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE',
                ) ?? shotsBySegmentId.get(segId)?.[0];
              setSelectedShotId(firstShot?.shotId ?? null);
              void store.selectSegment(segId);
            }}
            onRequestResplit={() => setConfirmResplitOpen(true)}
            onBatchShoot={handleBatchShootScene}
            onCancelBatch={() => {
              batchCancelRef.current = true;
            }}
            onOpenAddCutaway={() => {
              if (!selectedSegment) return;
              setCutawayStartSec('1.0');
              setCutawayEndSec(Math.min(selectedSegment.durationSeconds, 3.0).toFixed(1));
              setCutawayAssetId(activeVideoAssets[0]?.id ?? '');
              setCutawayModalOpen(true);
            }}
            onRemoveCutaway={handleRemoveCutaway}
          />
        </div>
      )}

      {editingCharacter !== null && (
        <PortfolioCharacterEditor
          state={state}
          store={store}
          existing={editingCharacter === 'OPEN' ? null : editingCharacter}
          onClose={() => setEditingCharacter(null)}
        />
      )}
      {materialsModalOpen && (
        <PortfolioModal
          wide
          title="调整本镜头出镜资产"
          onClose={() => setMaterialsModalOpen(false)}
        >
          <PortfolioSegmentAssets state={state} store={store} />
        </PortfolioModal>
      )}
      {framesModalOpen && selectedSegment && (
        <PortfolioModal
          wide
          title={
            isCoverageScene && activeShot
              ? `节拍 #${selectedSegment.order + 1} · ${activeShot.label} · 首尾帧画面设置`
              : `镜头 #${selectedSegment.order + 1} · 首尾帧画面设置`
          }
          onClose={() => {
            setFramesModalOpen(false);
            setFramesRev((r) => r + 1);
          }}
        >
          <div className="clean-modal-stack">
            {prevSegmentLastFrame && (
              <div className="clean-popover-foot">
                <span className="clean-target-hint">
                  上一镜头尾帧：{prevSegmentLastFrame.label}
                </span>
                <button
                  type="button"
                  className="clean-pill-btn"
                  disabled={readOnly}
                  onClick={() => {
                    void store
                      .mutate({
                        action: 'set-segment-frames',
                        workId,
                        actOrEpisodeId: divisionId,
                        segmentId: selectedSegment.id,
                        ...(isCoverageScene && activeShot ? { shotId: activeShot.shotId } : {}),
                        firstFrameAssetId: prevSegmentLastFrame.assetId,
                        firstFrameVersionId: prevSegmentLastFrame.assetVersionId ?? null,
                      })
                      .then((ok) => {
                        if (ok) {
                          setFramesRev((r) => r + 1);
                          toast('已沿用上一镜尾帧作为本镜首帧');
                        }
                      });
                  }}
                >
                  沿用上镜尾帧为首帧
                </button>
              </div>
            )}
            <PortfolioSegmentFrames
              key={`${selectedSegment.id}:${isCoverageScene && activeShot ? activeShot.shotId : 'seg'}:${framesRev}`}
              state={state}
              store={store}
              segmentId={selectedSegment.id}
              shotId={isCoverageScene ? (activeShot?.shotId ?? null) : null}
              disabled={readOnly}
            />
          </div>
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
        <PortfolioModal
          title="重新调整时长并拆分本场镜头"
          onClose={() => setConfirmResplitOpen(false)}
        >
          <div className="clean-modal-stack">
            <div className="clean-target-hint">
              将清空本场当前分段槽位并重新拆解；已生成的视频文件仍安全保留在素材库。
            </div>
            <div className="clean-form-label">
              <span>本场目标时长</span>
              <div className="seg" role="group" aria-label="重拆目标时长模式">
                <button
                  type="button"
                  aria-pressed={targetDurationMode === 'auto'}
                  onClick={() => handleChangeTargetDurationMode('auto')}
                >
                  {(() => {
                    const rec =
                      scriptStats.estimatedDurationSeconds ??
                      scriptStats.performableEstimatedSeconds;
                    return rec
                      ? `AI 按剧情估算（推荐，约 ${durationLabel(rec)}）`
                      : 'AI 按剧情节奏估算';
                  })()}
                </button>
                <button
                  type="button"
                  aria-pressed={targetDurationMode === 'fixed'}
                  onClick={() => handleChangeTargetDurationMode('fixed')}
                >
                  指定总时长
                </button>
              </div>
              {targetDurationMode === 'fixed' && (
                <div className="clean-mmss-row">
                  <label className="clean-mmss-field">
                    <input
                      className="clean-mmss-input"
                      type="number"
                      min={0}
                      max={30}
                      value={targetMinutes}
                      onChange={(e) => setTargetMinutes(e.target.value)}
                    />
                    <span>分</span>
                  </label>
                  <label className="clean-mmss-field">
                    <input
                      className="clean-mmss-input"
                      type="number"
                      min={0}
                      max={59}
                      value={targetSeconds}
                      onChange={(e) => setTargetSeconds(e.target.value)}
                    />
                    <span>秒</span>
                  </label>
                </div>
              )}
            </div>
            <div className="clean-form-label">
              <span>单镜头时长上限</span>
              <div className="seg" role="group" aria-label="重拆单镜头上限">
                {SHOT_MAX_CAP_OPTIONS.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={effectiveMaxShotSec === Number(choice)}
                    onClick={() => handleSelectShotMaxCap(choice)}
                  >
                    {choice}s
                  </button>
                ))}
              </div>
              <span className="clean-target-hint">
                镜头将在 3–{effectiveMaxShotSec}s 间按剧情节奏长短错落分布
              </span>
            </div>
            <div className="foot clean-modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  if (!workId || !divisionId) return;
                  setConfirmResplitOpen(false);
                  setSplitPreviewPending(null);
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
              >
                仅清空回到分镜页
              </button>
              <div className="clean-inline-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setConfirmResplitOpen(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={
                    targetDurationMode === 'fixed' &&
                    (!fixedTargetSeconds || fixedTargetSeconds < 3)
                  }
                  onClick={() => {
                    if (!workId || !divisionId) return;
                    setConfirmResplitOpen(false);
                    setSplitPreviewPending(null);
                    void store
                      .mutate({
                        action: 'clear-scene-segments',
                        workId,
                        actOrEpisodeId: divisionId,
                        confirmArchive: true,
                      })
                      .then(async (ok) => {
                        if (ok) {
                          await store.navigate({ selectedSegmentId: null, selectedNodeId: null });
                          await handleAutoSplitAndPrompt();
                        }
                      });
                  }}
                >
                  清空并按新参数重拆
                </button>
              </div>
            </div>
          </div>
        </PortfolioModal>
      )}
      {cutawayModalOpen && selectedSegment && (
        <PortfolioModal
          title={`镜头 ${String(selectedSegment.order + 1).padStart(2, '0')} · 叠加特写切镜`}
          onClose={() => setCutawayModalOpen(false)}
        >
          <div className="clean-modal-stack">
            <div className="clean-form-row-2">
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
            <div className="foot clean-modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={cutawayBusy}
                onClick={() => void handleImportCutawayVideo()}
              >
                导入本地特写视频并叠加
              </button>
              <div className="clean-inline-actions">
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
