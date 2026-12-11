import { TELA_MAX_FRAMES, snapTelaH3Frames } from '@hairuibo/ipc-contracts';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type {
  ComfyVideoReferenceAsset,
  TelaApi,
  TelaAudioPolicy,
  TelaConfig,
  TelaEnqueueJobRequest,
  TelaGenerationMode,
  TelaJobView,
  TelaRecipeId,
  TelaRuntimeStateView,
  TelaVideoPostProcessRequest,
} from '@hairuibo/ipc-contracts';
import { telaPayloadForPreview } from '../portfolio/portfolio-video-preview';
import { describeIpcError } from '../shell/ipc-error';
import { Icon } from '../shell/Icon';
import { SegmentTileDropdown, type SegmentTileOption } from '../shell/SegmentTilePicker';
import type { ShellProject } from '../shell/shell-types';
import { attachTelaJobToShot, TelaAttachToShotModal } from './TelaAttachToShotModal';
import { isActiveTelaJob } from './TelaPipeline';
import { TelaReferenceInputs, type TelaImage } from './TelaReferenceInputs';
import { TelaRuntimeDrawer } from './TelaRuntimeDrawer';
import { loadTelaShotDraft, useTelaPortfolio, type TelaShotDraft } from './TelaShotPicker';
import { TelaShotPickerModal } from './TelaShotPickerModal';
import {
  consumePendingTelaShot,
  consumePortfolioTelaLaunch,
  markTelaShotConsumed,
  onOpenTelaShot,
  type TelaShotHandoffRequest,
} from './tela-shot-handoff';
import './tela-studio.css';

const STEPS = [
  '申请 / 唤醒算力',
  '挂载云盘与同步模型',
  '启动 Tela 与隧道握手',
  'GPU 渲染',
  '校验入库',
] as const;
const STATUS_LABELS: Record<TelaJobView['status'], string> = {
  QUEUED: '排队',
  PREPARING: '准备',
  EXECUTING: '渲染',
  COLLECTING: '入库',
  SUCCEEDED: '完成',
  FAILED: '失败',
  CANCELLED: '已取消',
};
const MODES = [
  { id: 't2v', label: '文生 T2V' },
  { id: 'r2v', label: '参考生视频 Ref2VA' },
  { id: 'fl2v', label: '首尾帧 FL2VA' },
] as const;
const DIMENSIONS = {
  '16:9': { preview: '864×480', full: '1280×704', ar: '16 / 9', num: 16 / 9 },
  '9:16': { preview: '480×864', full: '704×1280', ar: '9 / 16', num: 9 / 16 },
  '21:9': { preview: '960×416', full: '1344×576', ar: '21 / 9', num: 21 / 9 },
  '1:1': { preview: '960×960', full: '960×960', ar: '1 / 1', num: 1 },
} as const;
type TelaAspect = keyof typeof DIMENSIONS;
type SizePreset = 'preview' | 'full';

interface Draft {
  readonly label: string;
  readonly mode: TelaGenerationMode;
  readonly prompt: string;
  readonly references: readonly TelaImage[];
  readonly first: TelaImage | null;
  readonly last: TelaImage | null;
  readonly aspectRatio: TelaAspect;
  readonly frameCount: number;
  readonly audio?: TelaAudioPolicy;
  readonly recipe?: TelaRecipeId;
  readonly sizePreset: SizePreset;
  readonly seed: string;
  readonly imported: TelaShotDraft | null;
}

const initialDraft: Draft = {
  label: '',
  mode: 't2v',
  prompt: '',
  references: [],
  first: null,
  last: null,
  aspectRatio: '16:9',
  frameCount: 73,
  sizePreset: 'preview',
  seed: '',
  imported: null,
};
const frameChoices = Array.from({ length: 42 }, (_, index) => 17 * (index + 1) + 5);
const presetFrames = [73, 124, 209, 243, 294, 362, 481, 600, TELA_MAX_FRAMES];
const durationTileOptions: readonly SegmentTileOption[] = frameChoices.map((frames) => {
  const sec = (frames / 24).toFixed(1);
  return {
    value: String(frames),
    label: `${sec}s`,
    triggerLabel: `${sec}s`,
    title: `${sec} 秒 · ${frames} 帧（24fps）${frames > 362 ? ' · 滑窗无缝长镜' : ''}`,
    ...(presetFrames.includes(frames) ? { status: 'ready' as const } : {}),
    nativeLabel: `${sec}s / ${frames} 帧`,
  };
});

function isTelaAspect(value: unknown): value is TelaAspect {
  return typeof value === 'string' && Object.hasOwn(DIMENSIONS, value);
}
function sameJob(a: TelaJobView, b: TelaJobView): boolean {
  return a.jobId === b.jobId;
}
function newerJob(current: TelaJobView, incoming: TelaJobView): TelaJobView {
  return incoming.updatedAt >= current.updatedAt ? incoming : current;
}
function mergeJob(jobs: readonly TelaJobView[], incoming: TelaJobView): TelaJobView[] {
  return [
    newerJob(jobs.find((job) => sameJob(job, incoming)) ?? incoming, incoming),
    ...jobs.filter((job) => !sameJob(job, incoming)),
  ].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}
function pipelineProgress(state: TelaRuntimeStateView | null, job: TelaJobView | null): number {
  if (job?.status === 'SUCCEEDED') return STEPS.length;
  if (job?.status === 'COLLECTING') return 4;
  if (job?.status === 'EXECUTING' || state?.stage === 'READY') return 3;
  if (state?.stage === 'STARTING_SERVER' || state?.stage === 'STARTING_TUNNEL') return 2;
  if (state?.stage === 'WAITING_DRIVE_AUTH' || state?.stage === 'SYNCING_MODELS') return 1;
  return 0;
}
function checkDraft(draft: Draft): string | null {
  if (!draft.prompt.trim()) return '请输入提示词。';
  if (draft.prompt.length > 8000) return '提示词最多 8000 字。';
  if (draft.mode === 'fl2v' && (!draft.first && !draft.last)) return '请选择首帧或尾帧图片。';
  if (draft.mode === 'r2v' && !draft.references.length) return '请选择至少一张参考图片。';
  const invalidPicture = [...draft.prompt.matchAll(/<Picture\s+(\d+)>/giu)].some(
    ([, index]) =>
      draft.mode !== 'r2v' || Number(index) < 1 || Number(index) > draft.references.length,
  );
  if (invalidPicture) return '提示词中的 <Picture N> 与参考图槽位不一致。';
  if (draft.seed && (!/^\d+$/u.test(draft.seed) || !Number.isSafeInteger(Number(draft.seed)))) {
    return 'Seed 必须为非负安全整数。';
  }
  return null;
}
function buildJob(
  draft: Draft,
  projectId: string,
  config: TelaRuntimeStateView['config'],
): TelaEnqueueJobRequest {
  const { first, last, imported } = draft;
  return {
    projectId,
    jobId: crypto.randomUUID(),
    label: draft.label.trim() || 'Tela 视频',
    mode: draft.mode,
    prompt: draft.prompt.trim(),
    aspectRatio: draft.aspectRatio,
    durationSeconds: Math.max(1, draft.frameCount / 24),
    audioPolicy: draft.audio ?? config.defaultAudio,
    recipe: draft.recipe ?? config.defaultRecipe,
    sizePreset: draft.sizePreset,
    ...(draft.seed ? { seed: Number(draft.seed) } : {}),
    ...(draft.mode === 'r2v'
      ? {
          referenceAssets: draft.references.map((item) => {
            const base = item.ownerName?.trim() || item.label.trim();
            const full =
              item.stateName?.trim() && !base.includes(item.stateName.trim())
                ? `${base}（${item.stateName.trim()}）`
                : item.label.trim();
            return {
              assetId: item.assetId,
              assetVersionId: item.assetVersionId,
              label: full.slice(0, 160),
            };
          }),
        }
      : {}),
    ...(draft.mode === 'fl2v' && first
      ? { firstFrameAssetId: first.assetId, firstFrameAssetVersionId: first.assetVersionId } : {}),
    ...(draft.mode === 'fl2v' && last
      ? { lastFrameAssetId: last.assetId, lastFrameAssetVersionId: last.assetVersionId } : {}),
    ...(imported
      ? {
          workId: imported.workId,
          divisionId: imported.divisionId,
          segmentIds: [imported.segmentId],
          ...(imported.shotId ? { shotId: imported.shotId, scope: 'SETUP' as const } : { scope: 'SEGMENT' as const }),
        }
      : {}),
  };
}
function assetUrl(projectId: string, assetId: string, assetVersionId: string): string {
  return `hairuibo-asset://asset/${encodeURIComponent(projectId)}/${encodeURIComponent(assetId)}/${encodeURIComponent(assetVersionId)}`;
}

export function TelaStudioPage({
  api,
  project,
  onOpenPortfolioShot,
}: {
  readonly api: TelaApi;
  readonly project: ShellProject | null;
  readonly onOpenPortfolioShot?: (
    workId: string,
    divisionId: string,
    segmentId: string,
    shotId?: string,
  ) => void;
}): React.ReactElement {
  const [runtime, setRuntime] = useState<TelaRuntimeStateView | null>(null);
  const [jobs, setJobs] = useState<TelaJobView[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(initialDraft);
  const [error, setError] = useState<string | null>(null);
  const [importWarnings, setImportWarnings] = useState<readonly string[]>([]);
  const [pending, setPending] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [onlyCurrentWork, setOnlyCurrentWork] = useState(false);
  const [attachingDirect, setAttachingDirect] = useState(false);
  const [attachNotice, setAttachNotice] = useState<string | null>(null);
  const [authPending, setAuthPending] = useState(false);
  const [postProcessing, setPostProcessing] = useState(false);
  const [faceZoom, setFaceZoom] = useState<Extract<TelaVideoPostProcessRequest, { effect: 'face-zoom' }> | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const userEditedRef = useRef(false);
  const autoHydratedProjectRef = useRef<string | null>(null);
  const hydrateSeqRef = useRef(0);
  const { portfolio, error: portfolioError } = useTelaPortfolio(project);
  const projectId = project?.projectId;
  const readOnly = project?.readOnly ?? true;
  const canEdit = Boolean(projectId && !readOnly && !pending);
  const family = draft.mode === 'r2v' ? 'ref2va' : 'fl2va';
  const ready = runtime?.stage === 'READY' && runtime.activeFamily === family;
  const applyHydratedDraft = useCallback(
    (patch: Partial<Draft>): void => setDraft((current) => ({ ...current, ...patch })),
    [],
  );
  const update = useCallback((patch: Partial<Draft>): void => {
    userEditedRef.current = true;
    setDraft((current) => ({ ...current, ...patch }));
  }, []);

  useEffect(() => {
    userEditedRef.current = false;
    autoHydratedProjectRef.current = null;
  }, [projectId]);

  useEffect(() => {
    let alive = true;
    let observed = false;
    const off = api.onStateChanged((next) => {
      observed = true;
      if (alive) setRuntime(next);
    });
    void api.GET_STATE({}).then(
      (next) => {
        if (alive && !observed) setRuntime(next);
      },
      (reason: unknown) => {
        if (alive) setError(describeIpcError(reason));
      },
    );
    return () => {
      alive = false;
      off();
    };
  }, [api]);

  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    const off = api.onJobsChanged((job) => {
      if (alive && job.projectId === projectId) {
        setJobs((current) => mergeJob(current, job));
      }
    });
    void api.LIST_JOBS({ projectId }).then(
      (next) => {
        if (alive) setJobs((current) => next.reduce(mergeJob, current));
      },
      (reason: unknown) => {
        if (alive) setError(describeIpcError(reason));
      },
    );
    return () => {
      alive = false;
      off();
    };
  }, [api, projectId]);

  useEffect(() => {
    if (!logsOpen) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setLogsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [logsOpen]);

  const enrichAssetImage = useCallback(
    (
      assetId: string,
      assetVersionId?: string | null,
      fallbackLabel?: string,
      fallbackMime?: string | null,
    ): TelaImage | null => {
      const source = portfolio?.sources.assets.find((item) => item.id === assetId);
      const versionId = assetVersionId ?? source?.versionId ?? source?.versionIds.at(-1);
      if (!versionId) return null;
      const meta = portfolio?.sources.assetMeta?.[assetId];
      return {
        assetId,
        assetVersionId: versionId,
        label: fallbackLabel?.trim() || source?.label || assetId,
        mimeType: fallbackMime ?? source?.mimeType ?? null,
        ...(meta?.kind ? { kind: meta.kind } : {}),
        ...(meta?.ownerName ? { ownerName: meta.ownerName } : {}),
        ...(meta?.stateName ? { stateName: meta.stateName } : {}),
        ...(meta?.roleLabel ? { roleLabel: meta.roleLabel } : {}),
        ...(meta?.entryId ? { entryId: meta.entryId } : {}),
        ...(meta?.sceneNumbers ? { sceneNumbers: meta.sceneNumbers } : {}),
        ...(meta?.stateNote ? { stateNote: meta.stateNote } : {}),
      };
    },
    [portfolio],
  );

  const choices = (portfolio?.sources.assets ?? []).flatMap((asset): TelaImage[] => {
    const assetVersionId = asset.versionId ?? asset.versionIds.at(-1);
    if (asset.type !== 'IMAGE' || !assetVersionId) return [];
    const enriched = enrichAssetImage(asset.id, assetVersionId, asset.label, asset.mimeType);
    return enriched ? [enriched] : [];
  });

  const fromShot = useCallback(
    (shot: TelaShotDraft): void => {
      const { request, first, last, referenceList } = shot.preview;
      const asImage = (value: typeof first): TelaImage | null =>
        value?.assetVersionId
          ? enrichAssetImage(value.assetId, value.assetVersionId, value.label, value.mimeType)
          : null;
      const references = (telaPayloadForPreview(shot.preview).referenceAssets ?? []).flatMap(
        (item): TelaImage[] => {
          if (!item.assetVersionId) return [];
          const matchedMime =
            [...referenceList, first, last].find((ref) => ref?.assetId === item.assetId)?.mimeType ??
            null;
          const img = enrichAssetImage(item.assetId, item.assetVersionId, item.label, matchedMime);
          return img ? [img] : [];
        },
      );
      applyHydratedDraft({
        label: request.label,
        mode: shot.mode,
        prompt: request.prompt,
        imported: shot,
        references,
        first: asImage(first),
        last: asImage(last),
        aspectRatio: isTelaAspect(request.aspectRatio) ? request.aspectRatio : '16:9',
        frameCount: snapTelaH3Frames(request.durationSeconds),
      });
      setImportWarnings(shot.preview.issues);
      setError(null);
    },
    [applyHydratedDraft, enrichAssetImage],
  );

  const hydrateDraftFromJob = useCallback(
    (job: TelaJobView): void => {
      const seq = ++hydrateSeqRef.current;
      const mapRefList = (refs: readonly ComfyVideoReferenceAsset[] | undefined): TelaImage[] =>
        (refs ?? []).flatMap((item) => {
          const img = enrichAssetImage(item.assetId, item.assetVersionId ?? null, item.label);
          return img ? [img] : [];
        });
      const jobRefs = mapRefList(job.referenceAssets);
      const jobFirst = job.firstFrameAssetId
        ? enrichAssetImage(job.firstFrameAssetId, job.firstFrameAssetVersionId ?? null, '首帧')
        : null;
      const jobLast = job.lastFrameAssetId
        ? enrichAssetImage(job.lastFrameAssetId, job.lastFrameAssetVersionId ?? null, '尾帧')
        : null;
      applyHydratedDraft({
        label: job.label,
        mode: job.mode,
        prompt: job.prompt ?? '',
        references: jobRefs,
        first: jobFirst,
        last: jobLast,
        aspectRatio: isTelaAspect(job.aspectRatio) ? job.aspectRatio : '16:9',
        frameCount: job.frames > 0 ? job.frames : 73,
        sizePreset: job.sizePreset ?? 'preview',
        audio: job.audioPolicy,
        imported: null,
      });
      setError(null);

      if (project && portfolio && job.workId && job.divisionId && job.segmentIds?.[0]) {
        void loadTelaShotDraft({
          project,
          portfolio,
          workId: job.workId,
          divisionId: job.divisionId,
          segmentId: job.segmentIds[0],
          ...(job.shotId ? { shotId: job.shotId } : {}),
        })
          .then((shot) => {
            if (hydrateSeqRef.current !== seq) return;
            const shotRefs = (telaPayloadForPreview(shot.preview).referenceAssets ?? []).flatMap(
              (item): TelaImage[] => {
                if (!item.assetVersionId) return [];
                const matchedMime =
                  [...shot.preview.referenceList, shot.preview.first, shot.preview.last].find(
                    (ref) => ref?.assetId === item.assetId,
                  )?.mimeType ?? null;
                const img = enrichAssetImage(
                  item.assetId,
                  item.assetVersionId,
                  item.label,
                  matchedMime,
                );
                return img ? [img] : [];
              },
            );
            const shotFirst = shot.preview.first?.assetVersionId
              ? enrichAssetImage(
                  shot.preview.first.assetId,
                  shot.preview.first.assetVersionId,
                  shot.preview.first.label,
                  shot.preview.first.mimeType,
                )
              : null;
            const shotLast = shot.preview.last?.assetVersionId
              ? enrichAssetImage(
                  shot.preview.last.assetId,
                  shot.preview.last.assetVersionId,
                  shot.preview.last.label,
                  shot.preview.last.mimeType,
                )
              : null;
            applyHydratedDraft({
              imported: shot,
              ...(job.prompt ? {} : { prompt: shot.preview.request.prompt }),
              ...(jobRefs.length > 0 ? {} : { references: shotRefs }),
              ...(jobFirst ? {} : { first: shotFirst }),
              ...(jobLast ? {} : { last: shotLast }),
            });
            setImportWarnings(shot.preview.issues);
          })
          .catch(() => {
            // Segment might have been removed; job payload alone still renders in the right cockpit.
          });
      }
    },
    [applyHydratedDraft, enrichAssetImage, portfolio, project],
  );

  // Consume pending handoff from CleanSceneStudio "[⚡ 在 Tela 精修 ↗]" or recent "[🎬 生成此镜头]"
  useEffect(() => {
    if (!project || !portfolio) return undefined;
    const runHandoff = (req: TelaShotHandoffRequest): void => {
      if (req.projectId !== project.projectId) return;
      autoHydratedProjectRef.current = project.projectId;
      void loadTelaShotDraft({
        project,
        portfolio,
        workId: req.workId,
        divisionId: req.divisionId,
        segmentId: req.segmentId,
        ...(req.shotId ? { shotId: req.shotId } : {}),
      })
        .then(fromShot)
        .catch((reason: unknown) => setError(describeIpcError(reason)));
    };
    const pendingHandoff = consumePendingTelaShot(project.projectId);
    if (pendingHandoff) {
      runHandoff(pendingHandoff);
    } else {
      const portfolioLaunch = consumePortfolioTelaLaunch(project.projectId);
      if (portfolioLaunch) {
        autoHydratedProjectRef.current = project.projectId;
        setSelectedJobId(portfolioLaunch.jobId);
        void loadTelaShotDraft({
          project,
          portfolio,
          workId: portfolioLaunch.workId,
          divisionId: portfolioLaunch.divisionId,
          segmentId: portfolioLaunch.segmentId,
          ...(portfolioLaunch.shotId ? { shotId: portfolioLaunch.shotId } : {}),
        })
          .then(fromShot)
          .catch(() => undefined);
      }
    }
    return onOpenTelaShot((req) => {
      if (req.projectId !== project.projectId) return;
      if (!markTelaShotConsumed(req.handoffId)) return;
      runHandoff(req);
    });
  }, [project, portfolio, fromShot]);

  // Auto-sync right cockpit when entering Tela with an empty draft while a Portfolio or active job exists
  useEffect(() => {
    if (!project || !portfolio || jobs.length === 0) return;
    if (autoHydratedProjectRef.current === project.projectId || userEditedRef.current) return;
    const target =
      jobs.find(isActiveTelaJob) ??
      jobs.find((j) => Boolean(j.workId && j.divisionId && j.segmentIds?.[0]));
    autoHydratedProjectRef.current = project.projectId;
    if (!target) return;
    const hasDetails = Boolean(
      target.prompt ||
        target.referenceAssets?.length ||
        target.firstFrameAssetId ||
        target.lastFrameAssetId ||
        target.workId,
    );
    if (!hasDetails) return;
    setSelectedJobId((prev) => prev ?? target.jobId);
    hydrateDraftFromJob(target);
  }, [project, portfolio, jobs, hydrateDraftFromJob]);

  const insertPicture = (index: number): void => {
    const token = `<Picture ${index + 1}>`;
    const input = promptRef.current;
    const start = input?.selectionStart ?? draft.prompt.length;
    const end = input?.selectionEnd ?? start;
    update({ prompt: `${draft.prompt.slice(0, start)}${token}${draft.prompt.slice(end)}` });
    window.requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const runJob = (action: () => Promise<TelaJobView>): void => {
    setPending(true);
    setError(null);
    void action()
      .then(
        (job) => {
          setJobs((current) => mergeJob(current, job));
          setSelectedJobId(job.jobId);
        },
        (reason: unknown) => setError(describeIpcError(reason)),
      )
      .finally(() => setPending(false));
  };

  const deleteJob = (job: TelaJobView): void => {
    if (!canEdit || pending || isActiveTelaJob(job)) return;
    setPending(true);
    setError(null);
    void api
      .DELETE_JOB({ projectId: job.projectId, jobId: job.jobId })
      .then(
        () => {
          setJobs((current) => current.filter((item) => item.jobId !== job.jobId));
          setSelectedJobId((prev) => (prev === job.jobId ? null : prev));
        },
        (reason: unknown) => setError(describeIpcError(reason)),
      )
      .finally(() => setPending(false));
  };

  const clearFailedJobs = (): void => {
    if (!canEdit || pending) return;
    const targets = displayedJobs.filter((j) => j.status === 'FAILED' || j.status === 'CANCELLED');
    if (targets.length === 0) return;
    setPending(true);
    setError(null);
    void (async () => {
      const removedIds = new Set<string>();
      for (const item of targets) {
        try {
          await api.DELETE_JOB({ projectId: item.projectId, jobId: item.jobId });
          removedIds.add(item.jobId);
        } catch (reason: unknown) {
          setError(describeIpcError(reason));
          break;
        }
      }
      if (removedIds.size > 0) {
        setJobs((current) => current.filter((item) => !removedIds.has(item.jobId)));
        setSelectedJobId((prev) => (prev && removedIds.has(prev) ? null : prev));
      }
    })().finally(() => setPending(false));
  };

  const submit = (): void => {
    if (!projectId || !runtime || !canEdit) return;
    const issue = checkDraft(draft);
    if (issue) {
      setError(issue);
      return;
    }
    const request = buildJob(draft, projectId, runtime.config);
    runJob(() => api.ENQUEUE_JOB(request));
  };

  const configureRuntime = (patch: Partial<TelaConfig>): void => {
    if (!runtime) return;
    void api.SAVE_CONFIG({ ...runtime.config, ...patch }).then(setRuntime, (reason: unknown) => {
      setError(describeIpcError(reason));
    });
  };

  const authorizeDrive = (openAuth: boolean): void => {
    setAuthPending(true);
    setError(null);
    const act = openAuth
      ? window.hairuiboAPI.comfyui.COLAB({ op: 'OPEN_AUTH_URL' })
      : api.CONTINUE_DRIVE_AUTH({}).then(setRuntime);
    void act
      .catch((reason: unknown) => setError(describeIpcError(reason)))
      .finally(() => setAuthPending(false));
  };

  const audio = draft.audio ?? runtime?.config.defaultAudio ?? 'generate';
  const recipe = draft.recipe ?? runtime?.config.defaultRecipe ?? 'quality_25s';
  const activeJobsCount = jobs.filter(isActiveTelaJob).length;
  const finishedJobsCount = jobs.filter((j) => Boolean(j.result)).length;
  const displayedJobs =
    onlyCurrentWork && draft.imported?.workId
      ? jobs.filter((j) => j.workId === draft.imported?.workId)
      : jobs;
  const failedOrCancelledJobs = displayedJobs.filter(
    (j) => j.status === 'FAILED' || j.status === 'CANCELLED',
  );

  const selectedJob = jobs.find((j) => j.jobId === selectedJobId);
  const activeRunningJob = jobs.find((j) => isActiveTelaJob(j) && j.status !== 'QUEUED');
  const firstFinishedJob = jobs.find((j) => Boolean(j.result));
  const monitor = selectedJob?.result ? selectedJob : firstFinishedJob;
  const stageJob = activeRunningJob ?? selectedJob ?? jobs[0] ?? null;
  const step = pipelineProgress(runtime, stageJob);

  // Aspect ratio of monitor viewport matches active result if playing, otherwise active draft setting
  const monitorArNum =
    monitor?.result && monitor.width > 0 && monitor.height > 0
      ? monitor.width / monitor.height
      : DIMENSIONS[draft.aspectRatio].num;
  const monitorArCss =
    monitor?.result && monitor.width > 0 && monitor.height > 0
      ? `${monitor.width} / ${monitor.height}`
      : DIMENSIONS[draft.aspectRatio].ar;

  // Determine bound segment for monitor result
  const boundWorkId = monitor?.workId ?? draft.imported?.workId ?? null;
  const boundDivId = monitor?.divisionId ?? draft.imported?.divisionId ?? null;
  const boundSegId = monitor?.segmentIds?.[0] ?? draft.imported?.segmentId ?? null;
  const boundShotId = monitor?.shotId ?? draft.imported?.shotId ?? undefined;
  const boundShotNum = draft.imported?.shotNumber;
  const hasDirectBind = Boolean(monitor?.result && boundWorkId && boundDivId && boundSegId);

  const handleDirectAttach = async (andReturn: boolean): Promise<void> => {
    if (!projectId || !monitor?.result || !boundWorkId || !boundDivId || !boundSegId) return;
    setAttachingDirect(true);
    setAttachNotice(null);
    try {
      await attachTelaJobToShot({
        projectId,
        workId: boundWorkId,
        divisionId: boundDivId,
        segmentId: boundSegId,
        ...(boundShotId ? { shotId: boundShotId } : {}),
        job: monitor,
        setAsCircleTake: true,
      });
      setAttachNotice(
        boundShotNum ? `已设为 #${boundShotNum} 采用样片` : '已挂回并设为镜头采用样片',
      );
      if (andReturn && onOpenPortfolioShot) {
        onOpenPortfolioShot(boundWorkId, boundDivId, boundSegId, boundShotId);
      }
    } catch (reason) {
      setError(describeIpcError(reason));
    } finally {
      setAttachingDirect(false);
    }
  };

  const cloud = runtime?.config.backend !== 'LOCAL';
  const runtimeBusy = Boolean(runtime?.busy) || activeJobsCount > 0 || postProcessing;
  const processResult = (request: TelaVideoPostProcessRequest): void => {
    setFaceZoom(null);
    setPostProcessing(true);
    setError(null);
    setAttachNotice('正在处理选中成片…');
    void api.POST_PROCESS(request).then((job) => {
      setJobs((current) => mergeJob(current, job));
      setSelectedJobId(job.jobId);
      setAttachNotice('已保存为新成片');
    }, (reason: unknown) => {
      setError(describeIpcError(reason));
      setAttachNotice(null);
    }).finally(() => setPostProcessing(false));
  };
  const startPostProcess = (effect: TelaVideoPostProcessRequest['effect']): void => {
    if (!projectId || !monitor?.result || readOnly || runtimeBusy) return;
    const key = { projectId, jobId: monitor.jobId };
    setDrawerOpen(false);
    if (effect === 'upscale') processResult({ ...key, effect });
    else setFaceZoom({ ...key, effect, x: 0.5, y: 0.5, zoom: 1.5 });
  };
  const capsule = (
    <div className="tela-runtime-capsule">
      {runtime ? (
        <>
          <div className="tela-source-pills" role="group" aria-label="算力来源">
            <button
              type="button"
              className="tela-source-pill"
              aria-pressed={cloud}
              disabled={runtimeBusy}
              onClick={() => configureRuntime({ backend: 'COLAB' })}
            >
              <span className="tela-inline-icon">
                <Icon name="globe" size={12} />
                <span>Colab</span>
              </span>
            </button>
            <button
              type="button"
              className="tela-source-pill"
              aria-pressed={!cloud}
              disabled={runtimeBusy}
              onClick={() => configureRuntime({ backend: 'LOCAL' })}
            >
              <span className="tela-inline-icon">
                <Icon name="monitor" size={12} />
                <span>本地</span>
              </span>
            </button>
          </div>
          <span
            className={`tela-capsule-status${runtime.autoStopCountdownSec !== null ? ' is-warn' : ''}`}
            aria-live="polite"
          >
            <span>{runtime.stageLabel}</span>
            {runtime.gpuName && <span>· {runtime.gpuName}</span>}
            {runtime.vramUsedMb !== null && runtime.vramTotalMb !== null && (
              <span>
                · 显存 {Math.round((runtime.vramUsedMb / 1024) * 10) / 10}/
                {Math.round((runtime.vramTotalMb / 1024) * 10) / 10}GB
              </span>
            )}
            {cloud && typeof runtime.colabRemainingCu === 'number' && (
              <span>· {runtime.colabRemainingCu} CU</span>
            )}
            {runtime.autoStopCountdownSec !== null && (
              <span className="tela-inline-icon">
                · <Icon name="clock" size={11} />
                <span>{runtime.autoStopCountdownSec}s 后停机</span>
              </span>
            )}
          </span>
        </>
      ) : (
        <span className="tela-capsule-status" role="status">
          正在读取 Tela 算力状态…
        </span>
      )}
      <button
        type="button"
        className="tela-capsule-gear"
        data-testid="tela-runtime-drawer-btn"
        onClick={() => setDrawerOpen((v) => !v)}
      >
        <span className="tela-inline-icon">
          <Icon name="sliders" size={12} />
          <span>算力与云盘</span>
        </span>
      </button>
    </div>
  );

  const invalidPictureHint = [...draft.prompt.matchAll(/<Picture\s+(\d+)>/giu)].some(
    ([, index]) =>
      draft.mode !== 'r2v' || Number(index) < 1 || Number(index) > draft.references.length,
  );

  return (
    <main className="tela-page has-standalone-bar" aria-label="Tela 原生操作台">
      <div className="tela-standalone-topbar">
        <strong>Tela 原生操作台</strong>
        {capsule}
      </div>

      {/* Middle Stage Grid: Left Cinema Monitor + Right 400px Cockpit */}
      <div className="tela-columns">
        {/* Left Main Stage */}
        <section className="tela-stage-col">
          <div className="tela-monitor">
            <div
              className="tela-cinema-viewport"
              style={
                {
                  aspectRatio: monitorArCss,
                  '--tela-ar-num': String(monitorArNum),
                } as CSSProperties
              }
            >
              {monitor?.result ? (
                <video
                  controls
                  playsInline
                  preload="metadata"
                  key={monitor.result.assetVersionId}
                  aria-label={monitor.label}
                  src={assetUrl(
                    monitor.projectId,
                    monitor.result.assetId,
                    monitor.result.assetVersionId,
                  )}
                />
              ) : runtime?.stage === 'WAITING_DRIVE_AUTH' ? (
                <div className="tela-stage-hud" role="status">
                  <strong>Google Drive 等待授权挂载模型库</strong>
                  <div className="tela-actions" style={{ justifyContent: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={authPending || !runtime.driveAuthUrl}
                      onClick={() => authorizeDrive(true)}
                    >
                      打开 Google 授权页
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={authPending}
                      onClick={() => authorizeDrive(false)}
                    >
                      已完成授权，继续启动
                    </button>
                  </div>
                </div>
              ) : (
                <div className="tela-stage-hud">
                  <ol className="tela-steps">
                    {STEPS.map((name, index) => (
                      <li
                        key={name}
                        data-done={index < step}
                        aria-current={index === step ? 'step' : undefined}
                      >
                        <span>{index < step ? <Icon name="check" size={11} /> : index + 1}</span>
                        {name}
                      </li>
                    ))}
                  </ol>
                  <p aria-live="polite">
                    {stageJob?.stageLabel ??
                      runtime?.stageLabel ??
                      '待命 · 配置右侧参数即可一键生视频'}
                  </p>
                  {stageJob && stageJob.progressPercent !== null && isActiveTelaJob(stageJob) && (
                    <progress
                      max={100}
                      value={stageJob.progressPercent}
                      aria-label="GPU 渲染进度"
                    />
                  )}
                </div>
              )}
            </div>

            {logsOpen && (
              <div className="tela-logs-overlay" role="dialog" aria-label="Tela 引擎运行日志">
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <strong>引擎实时日志（最近 {Math.min(80, runtime?.logs.length ?? 0)} 条）</strong>
                  <button
                    type="button"
                    className="tela-mini-btn"
                    onClick={() => setLogsOpen(false)}
                  >
                    收起
                  </button>
                </div>
                <ul>
                  {(runtime?.logs.slice(-80) ?? []).map((log) => (
                    <li key={log.id} data-level={log.level}>
                      <time>{new Date(log.at).toLocaleTimeString()}</time> {log.text}
                    </li>
                  ))}
                  {(!runtime || runtime.logs.length === 0) && <li>暂无引擎日志输出。</li>}
                </ul>
              </div>
            )}

            <button
              type="button"
              className="tela-stage-pill"
              data-testid="tela-logs-toggle-btn"
              onClick={() => setLogsOpen((v) => !v)}
            >
              &gt;_ 引擎日志 ({runtime?.logs.length ?? 0})
            </button>
          </div>

          {/* Fixed 44px bottom attach-back result bar */}
          <div className="tela-result-bar">
            <div className="tela-badges">
              {monitor?.result ? (
                <>
                  <span>{monitor.label}</span>
                  <span>
                    {monitor.width}×{monitor.height}
                  </span>
                  <span>
                    {monitor.frames} 帧 · {(monitor.frames / 24).toFixed(1)}s · 24fps
                  </span>
                  <span>{monitor.result.hasAudio ? '含音轨' : '静音'}</span>
                </>
              ) : (
                <span className="tela-muted">暂无选中成片</span>
              )}
              {attachNotice && <span className="is-warn">{attachNotice}</span>}
            </div>

            <div className="tela-actions">
              {projectId && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-testid="tela-upscale-btn"
                    disabled={!monitor?.result || readOnly || runtimeBusy}
                    onClick={() => startPostProcess('upscale')}
                  >
                    {postProcessing ? '超分处理中…' : 'AI 超分 2×'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-testid="tela-face-zoom-btn"
                    disabled={!monitor?.result || readOnly || runtimeBusy}
                    onClick={() => startPostProcess('face-zoom')}
                  >
                    人脸放大…
                  </button>
                </>
              )}
              {monitor?.result && (hasDirectBind || (project && portfolio)) && (
                <span className="tela-bar-sep" aria-hidden="true" />
              )}
              {monitor?.result && hasDirectBind && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-testid="tela-direct-circle-btn"
                    disabled={readOnly || attachingDirect}
                    onClick={() => void handleDirectAttach(false)}
                  >
                    {attachingDirect ? (
                      '写入中…'
                    ) : (
                      <span className="tela-inline-icon">
                        <Icon name="starFill" size={12} />
                        <span>{`设为${boundShotNum ? ` #${boundShotNum}` : ''} 采用样片`}</span>
                      </span>
                    )}
                  </button>
                  {onOpenPortfolioShot && boundWorkId && boundDivId && boundSegId && (
                    <button
                      type="button"
                      className="btn btn-primary sm"
                      data-testid="tela-attach-and-return-btn"
                      disabled={readOnly || attachingDirect}
                      onClick={() => void handleDirectAttach(true)}
                    >
                      设为样片并返回拍片台 ↗
                    </button>
                  )}
                </>
              )}
              {monitor?.result && project && portfolio && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-testid="tela-attach-to-shot-btn"
                  disabled={readOnly}
                  onClick={() => setAttachOpen(true)}
                >
                  <span className="tela-inline-icon">
                    <Icon name="pin" size={12} />
                    <span>挂回作品集镜头…</span>
                  </span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Right 400px 3-row Pinned Cockpit */}
        <form
          className="tela-composer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {/* Row 1: Fixed 78px Cockpit Header */}
          <div className="tela-cockpit-head">
            <div className="tela-mode-switch" role="group" aria-label="生成模式">
              {MODES.map(({ id, label }) => (
                <button
                  type="button"
                  aria-pressed={draft.mode === id}
                  disabled={pending}
                  key={id}
                  onClick={() => update({ mode: id })}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="tela-shot-bind-bar">
              {draft.imported ? (
                <>
                  <span
                    className="tela-shot-bind-label tela-inline-icon"
                    title={draft.imported.preview.request.label}
                  >
                    <Icon name="film" size={12} />
                    <span>
                      {draft.imported.workTitle || '作品'} ·{' '}
                      {draft.imported.divisionTitle || '分部'} · #{draft.imported.shotNumber ?? ''}
                      {draft.imported.shotLabel ? ` · ${draft.imported.shotLabel}` : ''}
                    </span>
                  </span>
                  <div className="tela-actions">
            {importWarnings.length > 0 && (
                      <span
                        className="tela-guard-badge tela-inline-icon"
                        title={importWarnings.join('\n')}
                      >
                        <Icon name="alert" size={11} />
                        <span>{importWarnings.length}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      className="tela-link-btn"
                      disabled={!project || !portfolio}
                      onClick={() => setPickerOpen(true)}
                    >
                      更换
                    </button>
                    <button
                      type="button"
                      className="tela-link-btn"
                      onClick={() => {
                        update({ imported: null });
                        setImportWarnings([]);
                      }}
                    >
                      解绑 ×
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="tela-shot-bind-label tela-inline-icon">
                    <Icon name="film" size={12} />
                    <span>来源：自由创作</span>
                  </span>
                  <button
                    type="button"
                    className="tela-link-btn"
                    data-testid="tela-open-shot-picker-btn"
                    disabled={!project || !portfolio}
                    onClick={() => setPickerOpen(true)}
                  >
                    <span className="tela-inline-icon">
                      <Icon name="download" size={12} />
                      <span>从作品集导入镜头</span>
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Row 2: Scrollable Cockpit Body */}
          <div className="tela-cockpit-body">
            {!project && (
              <p className="tela-muted" role="status">
                打开作品项目即可提交任务并保存成片。
              </p>
            )}
            {project?.readOnly && (
              <p className="tela-muted" role="status">
                当前项目为只读。
              </p>
            )}
            {portfolioError && (
              <p className="tela-error" role="status">
                无法读取作品集：{portfolioError}
              </p>
            )}

            {importWarnings.length > 0 && (
              <ul className="tela-warnings">
                {importWarnings.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}

            <label>
              任务名称
              <input
                value={draft.label}
                maxLength={160}
                placeholder="Tela 视频"
                onChange={(event) => update({ label: event.target.value })}
              />
            </label>

            <label>
              提示词
              <textarea
                ref={promptRef}
                value={draft.prompt}
                rows={5}
                maxLength={8000}
                placeholder="描述主体、动作、运镜与光影氛围…"
                onChange={(event) => update({ prompt: event.target.value })}
              />
            </label>

            {draft.mode === 'r2v' && draft.references.length > 0 && (
              <div className="tela-actions" aria-label="插入参考图编号">
                {draft.references.map((image, index) => (
                  <button
                    type="button"
                    className="tela-link-btn"
                    key={`${image.assetVersionId}:${index}`}
                    onClick={() => insertPicture(index)}
                  >{`<Picture ${index + 1}>`}</button>
                ))}
              </div>
            )}
            {invalidPictureHint && (
              <p className="tela-error">提示词中的 &lt;Picture N&gt; 与参考图数量不一致。</p>
            )}

            {projectId && (
              <TelaReferenceInputs
                projectId={projectId}
                readOnly={!canEdit}
                mode={draft.mode}
                choices={choices}
                references={draft.references}
                first={draft.first}
                last={draft.last}
                onChange={update}
              />
            )}

            <div className="tela-fields">
              <label>
                画幅
                <select
                  value={draft.aspectRatio}
                  onChange={(event) => {
                    if (isTelaAspect(event.target.value)) {
                      update({ aspectRatio: event.target.value });
                    }
                  }}
                >
                  {Object.keys(DIMENSIONS)
                    .filter(isTelaAspect)
                    .map((ratio) => (
                      <option key={ratio} value={ratio}>
                        {ratio} · {DIMENSIONS[ratio][draft.sizePreset]}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                分辨率
                <select
                  value={draft.sizePreset}
                  onChange={(event) =>
                    update({ sizePreset: event.target.value === 'full' ? 'full' : 'preview' })
                  }
                >
                  <option value="preview">预览 · {DIMENSIONS[draft.aspectRatio].preview}</option>
                  <option value="full">高清 · {DIMENSIONS[draft.aspectRatio].full}</option>
                </select>
              </label>
              <div className="tela-field-box">
                <span className="tela-field-title">时长</span>
                <SegmentTileDropdown
                  id="tela-duration-select"
                  ariaLabel="视频时长"
                  dataOdId="tela-duration-picker"
                  className="tela-duration-dropdown"
                  value={String(draft.frameCount)}
                  options={durationTileOptions}
                  disabled={pending}
                  maxMenuWidth={320}
                  onChange={(nextValue) => {
                    const nextFrames = Number(nextValue);
                    if (Number.isFinite(nextFrames) && nextFrames > 0) {
                      update({ frameCount: nextFrames });
                    }
                  }}
                />
                <span className="tela-frames-auto" data-testid="tela-auto-frames">
                  自动帧数：{draft.frameCount} 帧
                  {draft.frameCount > 362 ? ' · 滑窗长镜' : ' · 24fps'}
                </span>
              </div>
              <label>
                声音
                <select
                  value={audio}
                  onChange={(event) => {
                    const value = event.target.value;
                    update({ audio: value === 'none' || value === 'forced' ? value : 'generate' });
                  }}
                >
                  <option value="generate">原生音画同出</option>
                  <option value="forced">必须含音轨</option>
                  <option value="none">静音</option>
                </select>
              </label>
              <label>
                配方
                <select
                  value={recipe}
                  onChange={(event) =>
                    update({
                      recipe:
                        event.target.value === 'fast_8s_lora' ? 'fast_8s_lora' : 'quality_25s',
                    })
                  }
                >
                  <option value="fast_8s_lora">
                    {draft.mode === 'r2v' ? '6 步 Pika 加速' : '8 步加速 LoRA'}
                  </option>
                  <option value="quality_25s">25 步标准基线</option>
                </select>
              </label>
              <label>
                Seed
                <input
                  inputMode="numeric"
                  placeholder="随机"
                  maxLength={16}
                  value={draft.seed}
                  onChange={(event) => update({ seed: event.target.value })}
                />
              </label>
            </div>

            {error && (
              <p className="tela-error" role="alert">
                {error}
              </p>
            )}
          </div>

          {/* Row 3: Pinned 62px Generate Footer */}
          <div className="tela-cockpit-foot">
            {cloud && runtime ? (
              <label className="tela-inline-label">
                <input
                  type="checkbox"
                  checked={runtime.config.autoStopColabOnIdle}
                  onChange={(event) =>
                    configureRuntime({ autoStopColabOnIdle: event.target.checked })
                  }
                />
                <span>跑完自停</span>
              </label>
            ) : (
              <span className="tela-muted">{cloud ? 'Colab' : '本地 GPU'}</span>
            )}
            <button type="submit" className="btn btn-primary" disabled={!canEdit || !runtime}>
              {pending ? '正在提交…' : ready ? '立即生成视频' : '一键冷启动并生成视频'}
            </button>
          </div>
        </form>
      </div>

      {/* Bottom Fixed 136px Horizontal Job Filmstrip Queue */}
      <section className="tela-queue-strip" aria-label="Tela 任务队列">
        <div className="tela-queue-head">
          <strong>
            Tela 任务队列（运行中 {activeJobsCount} · 已完成 {finishedJobsCount}）
          </strong>
          <div className="tela-queue-head-actions">
            {failedOrCancelledJobs.length > 0 && !readOnly && (
              <button
                type="button"
                className="tela-mini-btn is-danger"
                data-testid="tela-clear-failed-btn"
                disabled={pending}
                onClick={clearFailedJobs}
              >
                <Icon name="trash" size={11} />
                <span>清理失败 ({failedOrCancelledJobs.length})</span>
              </button>
            )}
            {draft.imported?.workId && (
              <button
                type="button"
                className={`tela-mini-btn${onlyCurrentWork ? ' is-active' : ''}`}
                onClick={() => setOnlyCurrentWork((v) => !v)}
              >
                仅看当前作品
              </button>
            )}
          </div>
        </div>

        <div className="tela-queue-scroll">
          {displayedJobs.length === 0 ? (
            <span className="tela-muted" style={{ alignSelf: 'center' }}>
              暂无 Tela 渲染任务，填写右侧参数即可一键提交。
            </span>
          ) : (
            displayedJobs.map((job) => {
              const isSelected = monitor?.jobId === job.jobId || selectedJobId === job.jobId;
              const active = isActiveTelaJob(job);
              const isFailed = job.status === 'FAILED' || job.status === 'CANCELLED';
              return (
                <div
                  key={job.jobId}
                  className={`tela-queue-card${isSelected ? ' is-selected' : ''}${isFailed ? ' is-failed' : ''}`}
                >
                  {!active && !readOnly && (
                    <button
                      type="button"
                      className="tela-queue-delete-btn"
                      aria-label={`删除任务 ${job.label}`}
                      title="删除此任务记录"
                      disabled={pending}
                      onClick={(event) => {
                        event.stopPropagation();
                        deleteJob(job);
                      }}
                    >
                      <Icon name="trash" size={11} />
                    </button>
                  )}
                  <div
                    role="button"
                    tabIndex={0}
                    className="tela-queue-thumb"
                    onClick={() => {
                      setSelectedJobId(job.jobId);
                      if (
                        job.prompt ||
                        job.referenceAssets?.length ||
                        job.firstFrameAssetId ||
                        job.lastFrameAssetId ||
                        job.workId
                      ) {
                        userEditedRef.current = false;
                        hydrateDraftFromJob(job);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        setSelectedJobId(job.jobId);
                        if (
                          job.prompt ||
                          job.referenceAssets?.length ||
                          job.firstFrameAssetId ||
                          job.lastFrameAssetId ||
                          job.workId
                        ) {
                          userEditedRef.current = false;
                          hydrateDraftFromJob(job);
                        }
                      }
                    }}
                  >
                    {job.result ? (
                      <video
                        muted
                        playsInline
                        preload="metadata"
                        src={assetUrl(job.projectId, job.result.assetId, job.result.assetVersionId)}
                      />
                    ) : (
                      <span>
                        {active && job.progressPercent !== null
                          ? `${Math.round(job.progressPercent)}%`
                          : STATUS_LABELS[job.status]}
                      </span>
                    )}
                  </div>
                  <div className="tela-queue-meta">
                    <span className="tela-queue-title" title={job.label}>
                      {job.label}
                    </span>
                    {active ? (
                      job.cancelRequested ? (
                        <span className="tela-guard-badge" title="GPU 正在采样，完成后自动清理">
                          采样保护中
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="tela-link-btn"
                          disabled={readOnly || pending}
                          onClick={() =>
                            runJob(() =>
                              api.CANCEL_JOB({ projectId: job.projectId, jobId: job.jobId }),
                            )
                          }
                        >
                          取消
                        </button>
                      )
                    ) : job.status === 'FAILED' || job.status === 'CANCELLED' ? (
                      <button
                        type="button"
                        className="tela-link-btn"
                        disabled={readOnly || pending}
                        onClick={() =>
                          runJob(() =>
                            api.RETRY_JOB({ projectId: job.projectId, jobId: job.jobId }),
                          )
                        }
                      >
                        重试
                      </button>
                    ) : (
                      <span className="tela-muted">{(job.frames / 24).toFixed(1)}s</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {runtime && (
        <TelaRuntimeDrawer
          open={drawerOpen}
          api={api}
          state={runtime}
          family={family}
          generationBusy={activeJobsCount > 0 || postProcessing}
          onState={setRuntime}
          onClose={() => setDrawerOpen(false)}
        />
      )}

      {faceZoom && monitor?.result && monitor.jobId === faceZoom.jobId && (
        <div className="tela-drawer-backdrop">
          <aside className="tela-runtime-drawer" role="dialog" aria-modal="true" aria-label="为成片设置人脸放大">
            <div className="tela-drawer-head">
              <h3>人脸放大</h3>
              <button type="button" className="btn btn-secondary sm" onClick={() => setFaceZoom(null)}>关闭</button>
            </div>
            <div className="tela-drawer-body">
              <p>在画面上选取取景中心，整条成片使用固定取景。</p>
              <div className="tela-face-preview">
                <video controls src={assetUrl(monitor.projectId, monitor.result.assetId, monitor.result.assetVersionId)} />
                <button type="button" className="tela-face-pick" aria-label="点击预览选取中心"
                  onClick={(event) => {
                    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
                    if (!bounds?.width || !bounds.height) return;
                    setFaceZoom({
                      ...faceZoom,
                      x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
                      y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)),
                    });
                  }} />
                <span className="tela-face-marker" aria-hidden="true"
                  style={{ left: faceZoom.x * 100 + '%', top: faceZoom.y * 100 + '%' }} />
              </div>
              <label>水平中心 <input type="range" min={0} max={1} step={0.01} value={faceZoom.x}
                onChange={(event) => setFaceZoom({ ...faceZoom, x: event.currentTarget.valueAsNumber })} /></label>
              <label>垂直中心 <input type="range" min={0} max={1} step={0.01} value={faceZoom.y}
                onChange={(event) => setFaceZoom({ ...faceZoom, y: event.currentTarget.valueAsNumber })} /></label>
              <label>放大倍率 <select className="tela-drawer-select" value={faceZoom.zoom} onChange={(event) =>
                setFaceZoom({ ...faceZoom, zoom: event.currentTarget.value === '2' ? 2 : 1.5 })}>
                <option value={1.5}>1.5×</option><option value={2}>2×</option>
              </select></label>
            </div>
            <div className="tela-drawer-foot">
              <button type="button" className="btn btn-primary" disabled={runtimeBusy}
                onClick={() => processResult(faceZoom)}>保存新样片</button>
            </div>
          </aside>
        </div>
      )}

      {project && portfolio && (
        <>
          <TelaShotPickerModal
            open={pickerOpen}
            project={project}
            portfolio={portfolio}
            onSelectShot={fromShot}
            onClose={() => setPickerOpen(false)}
          />
          <TelaAttachToShotModal
            open={attachOpen}
            projectId={project.projectId}
            portfolio={portfolio}
            job={monitor ?? null}
            onAttached={(target) => {
              setAttachNotice('已挂回作品集镜头');
              if (onOpenPortfolioShot) {
                void target;
              }
            }}
            onClose={() => setAttachOpen(false)}
          />
        </>
      )}
    </main>
  );
}
