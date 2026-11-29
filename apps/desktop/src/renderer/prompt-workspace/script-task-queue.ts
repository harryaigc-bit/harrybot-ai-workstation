import type {
  PortfolioLoadView,
  PromptModelOptions,
  PromptSourceOptions,
  PromptWorkspaceDraft,
} from '@hairuibo/ipc-contracts';
import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import { resolvePromptOutputLanguages } from '@hairuibo/prompt-domain';
import {
  resolveEffectiveMaxSegmentSeconds,
  type PromptSegmentationPrefs,
} from '../settings/settings-preferences';
import { defaultMaxSegmentSecondsForModel, type PromptPlatform } from './prompt-model';
import type { PromptCallLogLine } from './promptUiState';
import { notifyWorkflowTasks, taskStorageScopes } from '../shell/workflow-task-events';

export type ScriptTaskPolicy = 'smart' | 'resume' | 'reuse' | 'overwrite';
export type ScriptTaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExistingScriptSegmentSummary {
  readonly id: string;
  readonly order: number;
  readonly seconds: number;
  readonly occupied: boolean;
  readonly hasRealContent: boolean;
  readonly hasPrompt: boolean;
  readonly hasVideo: boolean;
  readonly hasDraftMeta: boolean;
}

export interface ScenePortfolioStatusSummary {
  readonly segments: ExistingScriptSegmentSummary[];
  readonly totalSegments: number;
  readonly filledPrompts: number;
  readonly missingPrompts: number;
  readonly hasAnyRealContent: boolean;
  readonly canResumeBreakpoint: boolean;
  readonly existingTotalSeconds: number;
  readonly completion: 'done' | 'partial' | 'empty_segments' | 'none';
}

export interface ScriptConversionTask {
  readonly id: string;
  readonly storyId: string;
  readonly scriptId: string;
  readonly scriptTitle: string;
  readonly sceneHeadingBlockId: string;
  readonly sceneTitle: string;
  readonly actTitle?: string;
  readonly sceneId?: string;
  readonly portfolioUnit?: { readonly id: string; readonly kind: 'SCENE' | 'EPISODE' };
  readonly portfolioSegmentId?: string;
  readonly portfolioSegmentIds?: readonly string[];
  readonly portfolioSegmentOrder?: number;
  readonly portfolioSegmentStartOrder?: number;
  readonly portfolioSegmentEndOrder?: number;
  readonly portfolioSegmentSeconds?: number;
  readonly estimatedSeconds: number | null;
  readonly policy: ScriptTaskPolicy;
  readonly direction: string;
  readonly status: ScriptTaskStatus;
  readonly createdAt: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly errorMessage?: string;
  readonly generatedSegmentCount?: number;
  readonly importedToPortfolio?: boolean;
}

export type ScriptTaskDraftInput = Omit<
  ScriptConversionTask,
  | 'id'
  | 'status'
  | 'createdAt'
  | 'startedAt'
  | 'finishedAt'
  | 'errorMessage'
  | 'generatedSegmentCount'
  | 'importedToPortfolio'
>;

export interface ScriptTaskQueueState {
  readonly tasks: readonly ScriptConversionTask[];
  readonly running: boolean;
  readonly activeTaskId: string | null;
  readonly pauseAfterCurrent: boolean;
  readonly continueOnError: boolean;
}

export const SCRIPT_TASK_POLICY_LABELS: Readonly<Record<ScriptTaskPolicy, string>> = {
  smart: '自动续跑',
  resume: '断点续跑',
  reuse: '沿用分段',
  overwrite: '覆盖重分',
};

export function roundScriptSeconds(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Summarizes Portfolio production segments and breakpoint readiness for one matched scene/episode unit. */
export function summarizeScenePortfolioStatus(
  unitId: string | undefined,
  portfolio: PortfolioLoadView | null,
): ScenePortfolioStatusSummary {
  const prod = portfolio?.production?.state;
  const segments: ExistingScriptSegmentSummary[] =
    unitId && prod
      ? prod.segments
          .filter((seg) => seg.actOrEpisodeId === unitId && seg.state === 'ACTIVE')
          .sort((a, b) => a.order - b.order)
          .map((seg, idx) => {
            const hasRealContent = Boolean(
              seg.adoptedPromptBindingId ||
                seg.plannedCharacters !== undefined ||
                [
                  ...prod.promptBindings,
                  ...prod.shots,
                  ...prod.generationSegments,
                  ...prod.packageBindings,
                  ...prod.results,
                ].some((binding) => binding.segmentId === seg.id),
            );
            const occupied = Boolean(
              hasRealContent ||
                portfolioSegmentAssetIds(prod, seg.id).length > 0 ||
                prod.characterBindings.some((binding) => binding.segmentId === seg.id),
            );
            const hasPrompt = Boolean(seg.adoptedPromptBindingId);
            const hasVideo = prod.results.some(
              (result) =>
                result.segmentId === seg.id &&
                result.status === 'SUCCEEDED' &&
                Boolean(result.assetId),
            );
            const hasDraftMeta =
              !hasPrompt &&
              !hasVideo &&
              Boolean(
                seg.plannedCharacters !== undefined ||
                  portfolioSegmentAssetIds(prod, seg.id).length > 0 ||
                  prod.characterBindings.some(
                    (binding) => binding.segmentId === seg.id && binding.state !== 'ARCHIVED',
                  ),
              );
            return {
              id: seg.id,
              order: idx + 1,
              seconds: roundScriptSeconds(seg.durationSeconds),
              occupied,
              hasRealContent,
              hasPrompt,
              hasVideo,
              hasDraftMeta,
            };
          })
      : [];

  const totalSegments = segments.length;
  const hasAnyRealContent = segments.some((seg) => seg.hasRealContent);
  const filledPrompts = segments.filter((seg) => seg.hasPrompt).length;
  const missingPrompts = totalSegments - filledPrompts;
  const canResumeBreakpoint = filledPrompts > 0 && missingPrompts > 0;
  const existingTotalSeconds = roundScriptSeconds(
    segments.reduce((sum, seg) => sum + seg.seconds, 0),
  );

  let completion: ScenePortfolioStatusSummary['completion'] = 'none';
  if (totalSegments > 0) {
    if (missingPrompts === 0) {
      completion = 'done';
    } else if (hasAnyRealContent || filledPrompts > 0) {
      completion = 'partial';
    } else {
      completion = 'empty_segments';
    }
  }

  return {
    segments,
    totalSegments,
    filledPrompts,
    missingPrompts,
    hasAnyRealContent,
    canResumeBreakpoint,
    existingTotalSeconds,
    completion,
  };
}

export function scriptTaskDedupeKey(
  item: Pick<
    ScriptConversionTask,
    'scriptId' | 'sceneHeadingBlockId' | 'portfolioSegmentId' | 'portfolioSegmentIds'
  >,
): string {
  const segScopeKey = item.portfolioSegmentIds?.length
    ? item.portfolioSegmentIds.join(',')
    : (item.portfolioSegmentId ?? '');
  return `${item.scriptId}:${item.sceneHeadingBlockId}:${segScopeKey}`;
}

function storageKey(projectId: string, storyId: string, platform: PromptPlatform): string {
  return `${scriptTaskPrefix(projectId)}${storyId}.${platform}`;
}

const scriptTaskPrefix = (projectId: string): string => `hairuibo.prompt.scriptTasks.${projectId}.`;
const liveScriptQueues = new Set<string>();

const VALID_POLICIES = new Set<string>(['smart', 'resume', 'reuse', 'overwrite']);
const VALID_STATUSES = new Set<string>(['pending', 'running', 'done', 'failed', 'cancelled']);

/** Reads persisted script tasks for a project/work/platform scope and resets interrupted running rows to pending. */
export function readStoredScriptTasks(
  projectId: string,
  storyId: string,
  platform: PromptPlatform,
  preserveLiveStatus = false,
): ScriptConversionTask[] {
  if (!projectId || !storyId) return [];
  try {
    const raw = globalThis.localStorage.getItem(storageKey(projectId, storyId, platform));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const tasks: ScriptConversionTask[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const id = rec['id'];
      const recStoryId = rec['storyId'];
      const scriptId = rec['scriptId'];
      const sceneHeadingBlockId = rec['sceneHeadingBlockId'];
      const sceneTitle = rec['sceneTitle'];
      if (
        typeof id !== 'string' ||
        typeof recStoryId !== 'string' ||
        typeof scriptId !== 'string' ||
        typeof sceneHeadingBlockId !== 'string' ||
        typeof sceneTitle !== 'string'
      ) {
        continue;
      }
      const rawPolicy = rec['policy'];
      const policy =
        typeof rawPolicy === 'string' && VALID_POLICIES.has(rawPolicy)
          ? (rawPolicy as ScriptTaskPolicy)
          : 'smart';
      const rawStatusVal = rec['status'];
      const rawStatus =
        typeof rawStatusVal === 'string' && VALID_STATUSES.has(rawStatusVal)
          ? (rawStatusVal as ScriptTaskStatus)
          : 'pending';
      const status: ScriptTaskStatus =
        rawStatus === 'running' &&
        !(preserveLiveStatus && liveScriptQueues.has(storageKey(projectId, storyId, platform)))
          ? 'pending'
          : rawStatus;
      const rawUnit = rec['portfolioUnit'];
      const unitRaw =
        rawUnit && typeof rawUnit === 'object' ? (rawUnit as Record<string, unknown>) : null;
      const unitId = unitRaw?.['id'];
      const unitKind = unitRaw?.['kind'];
      const portfolioUnit =
        typeof unitId === 'string' && (unitKind === 'SCENE' || unitKind === 'EPISODE')
          ? ({ id: unitId, kind: unitKind } as const)
          : undefined;
      const scriptTitle = rec['scriptTitle'];
      const actTitle = rec['actTitle'];
      const sceneId = rec['sceneId'];
      const segId = rec['portfolioSegmentId'];
      const rawSegIds = rec['portfolioSegmentIds'];
      const segIds =
        Array.isArray(rawSegIds) &&
        rawSegIds.every((entry): entry is string => typeof entry === 'string' && entry.length > 0)
          ? rawSegIds
          : undefined;
      const segOrder = rec['portfolioSegmentOrder'];
      const segStartOrder = rec['portfolioSegmentStartOrder'];
      const segEndOrder = rec['portfolioSegmentEndOrder'];
      const segSec = rec['portfolioSegmentSeconds'];
      const estSec = rec['estimatedSeconds'];
      const directionVal = rec['direction'];
      const createdAtVal = rec['createdAt'];
      const startedAtVal = rec['startedAt'];
      const finishedAtVal = rec['finishedAt'];
      const errorMessageVal = rec['errorMessage'];
      const genCountVal = rec['generatedSegmentCount'];
      const importedVal = rec['importedToPortfolio'];

      tasks.push({
        id,
        storyId: recStoryId,
        scriptId,
        scriptTitle: typeof scriptTitle === 'string' ? scriptTitle : '',
        sceneHeadingBlockId,
        sceneTitle,
        ...(typeof actTitle === 'string' && actTitle ? { actTitle } : {}),
        ...(typeof sceneId === 'string' && sceneId ? { sceneId } : {}),
        ...(portfolioUnit ? { portfolioUnit } : {}),
        ...(typeof segId === 'string' && segId ? { portfolioSegmentId: segId } : {}),
        ...(segIds && segIds.length > 0 ? { portfolioSegmentIds: segIds } : {}),
        ...(typeof segOrder === 'number' && Number.isFinite(segOrder)
          ? { portfolioSegmentOrder: segOrder }
          : {}),
        ...(typeof segStartOrder === 'number' && Number.isFinite(segStartOrder)
          ? { portfolioSegmentStartOrder: segStartOrder }
          : {}),
        ...(typeof segEndOrder === 'number' && Number.isFinite(segEndOrder)
          ? { portfolioSegmentEndOrder: segEndOrder }
          : {}),
        ...(typeof segSec === 'number' && Number.isFinite(segSec)
          ? { portfolioSegmentSeconds: segSec }
          : {}),
        estimatedSeconds:
          typeof estSec === 'number' && Number.isFinite(estSec) ? estSec : null,
        policy,
        direction: typeof directionVal === 'string' ? directionVal : '',
        status,
        createdAt:
          typeof createdAtVal === 'string' ? createdAtVal : new Date().toISOString(),
        ...(status !== 'pending' && typeof startedAtVal === 'string'
          ? { startedAt: startedAtVal }
          : {}),
        ...(typeof finishedAtVal === 'string' ? { finishedAt: finishedAtVal } : {}),
        ...(typeof errorMessageVal === 'string' ? { errorMessage: errorMessageVal } : {}),
        ...(typeof genCountVal === 'number' && Number.isFinite(genCountVal)
          ? { generatedSegmentCount: genCountVal }
          : {}),
        ...(typeof importedVal === 'boolean' ? { importedToPortfolio: importedVal } : {}),
      });
    }
    return tasks;
  } catch {
    return [];
  }
}

export function writeStoredScriptTasks(
  projectId: string,
  storyId: string,
  platform: PromptPlatform,
  tasks: readonly ScriptConversionTask[],
): void {
  if (!projectId || !storyId) return;
  try {
    const key = storageKey(projectId, storyId, platform);
    globalThis.localStorage.setItem(key, JSON.stringify(tasks));
    if (tasks.some((task) => task.status === 'running')) liveScriptQueues.add(key);
    else liveScriptQueues.delete(key);
    notifyWorkflowTasks(projectId);
  } catch {
    /* Device storage can be unavailable. */
  }
}

export function listProjectScriptTasks(projectId: string): ScriptConversionTask[] {
  return taskStorageScopes(scriptTaskPrefix(projectId)).flatMap((scope) => {
    const separator = scope.lastIndexOf('.');
    if (separator < 1) return [];
    return readStoredScriptTasks(
      projectId,
      scope.slice(0, separator),
      scope.slice(separator + 1) as PromptPlatform,
      true,
    );
  });
}

/** Appends new pending tasks while skipping targets already queued as pending or running. */
export function enqueueScriptTasks(
  existing: readonly ScriptConversionTask[],
  incoming: readonly ScriptTaskDraftInput[],
): { tasks: ScriptConversionTask[]; addedCount: number; skippedCount: number } {
  const activeKeys = new Set(
    existing
      .filter((item) => item.status === 'pending' || item.status === 'running')
      .map((item) => scriptTaskDedupeKey(item)),
  );
  const next = [...existing];
  let addedCount = 0;
  let skippedCount = 0;
  const now = new Date().toISOString();

  for (const item of incoming) {
    const key = scriptTaskDedupeKey(item);
    if (activeKeys.has(key)) {
      skippedCount += 1;
      continue;
    }
    activeKeys.add(key);
    next.push({
      ...item,
      id: crypto.randomUUID(),
      status: 'pending',
      createdAt: now,
    });
    addedCount += 1;
  }

  return { tasks: next, addedCount, skippedCount };
}

/** Reorders a pending task relative to adjacent pending tasks without crossing a running item. */
export function moveScriptTask(
  tasks: readonly ScriptConversionTask[],
  taskId: string,
  direction: 'up' | 'down',
): ScriptConversionTask[] {
  const index = tasks.findIndex((item) => item.id === taskId);
  if (index < 0 || tasks[index]?.status !== 'pending') return [...tasks];

  const step = direction === 'up' ? -1 : 1;
  let targetIndex = index + step;
  while (targetIndex >= 0 && targetIndex < tasks.length) {
    const candidate = tasks[targetIndex]!;
    if (candidate.status === 'running') return [...tasks];
    if (candidate.status === 'pending') {
      const copy = [...tasks];
      copy[index] = candidate;
      copy[targetIndex] = tasks[index]!;
      return copy;
    }
    targetIndex += step;
  }

  return [...tasks];
}

/** Moves a pending task to the front of the pending queue without jumping ahead of an active running task. */
export function moveScriptTaskToTop(
  tasks: readonly ScriptConversionTask[],
  taskId: string,
): ScriptConversionTask[] {
  const index = tasks.findIndex((item) => item.id === taskId);
  if (index < 0 || tasks[index]?.status !== 'pending') return [...tasks];

  const firstPendingIndex = tasks.findIndex((item) => item.status === 'pending');
  if (firstPendingIndex < 0 || firstPendingIndex >= index) return [...tasks];

  const copy = [...tasks];
  const [picked] = copy.splice(index, 1);
  if (!picked) return [...tasks];
  copy.splice(firstPendingIndex, 0, picked);
  return copy;
}

/** Removes all non-running, non-done tasks (pending, failed, cancelled) from the transfer list. */
export function clearPendingScriptTasks(
  tasks: readonly ScriptConversionTask[],
): ScriptConversionTask[] {
  return tasks.filter((item) => item.status === 'running' || item.status === 'done');
}

export interface ScriptTransferProgress {
  readonly percent: number;
  readonly stageText: string;
  readonly importedSegments?: number;
  readonly totalSegments?: number;
  readonly batchLabel?: string;
}

/** Extracts monotonic progress percentage and stage status from live main/renderer call log lines. */
export function parseScriptTransferProgress(
  lines: readonly PromptCallLogLine[],
): ScriptTransferProgress {
  let percent = 5;
  let stageText = '正在准备生成…';
  let importedSegments: number | undefined;
  let totalSegments: number | undefined;
  let batchLabel: string | undefined;

  const advance = (nextPct: number, nextStage: string): void => {
    if (nextPct >= percent) {
      percent = Math.min(100, Math.max(percent, nextPct));
      stageText = nextStage;
    }
  };

  for (const line of lines) {
    const text = line.text;
    if (text.includes('全部完成') || text.includes('已自动导入作品集')) {
      advance(100, '已完成并导入作品集');
      continue;
    }
    const streamedBatch = text.match(
      /第\s*(\d+)\s*\/\s*(\d+)\s*批已实时编译并入库作品集（累计\s*(\d+)\s*\/\s*(\d+)\s*段）/,
    );
    if (streamedBatch) {
      const b = Number(streamedBatch[1]);
      const n = Math.max(1, Number(streamedBatch[2]));
      const doneSeg = Number(streamedBatch[3]);
      const totalSeg = Number(streamedBatch[4]);
      importedSegments = doneSeg;
      totalSegments = totalSeg;
      batchLabel = `第 ${b}/${n} 批`;
      advance(
        Math.round(25 + (b / n) * 70),
        `已实时导入作品集（累计 ${doneSeg}/${totalSeg} 段）`,
      );
      continue;
    }
    const streamedSingle = text.match(/提示词已实时编译并入库作品集（共\s*(\d+)\s*条/);
    if (streamedSingle) {
      const segs = Number(streamedSingle[1]);
      importedSegments = segs;
      advance(96, `已实时导入作品集（共 ${segs} 段）`);
      continue;
    }
    if (text.includes('正在自动写入作品集')) {
      advance(92, '正在导入作品集并补齐素材…');
      continue;
    }
    const compileShot = text.match(/编译镜头\s*(\d+)\s*\/\s*(\d+)/);
    if (compileShot) {
      const i = Number(compileShot[1]);
      const n = Math.max(1, Number(compileShot[2]));
      advance(Math.round(65 + (i / n) * 25), `编译镜头 ${i} / ${n}`);
      continue;
    }
    const planningBatch = text.match(/正在规划第\s*(\d+)\s*\/\s*(\d+)\s*批/);
    if (planningBatch) {
      const b = Number(planningBatch[1]);
      const n = Math.max(1, Number(planningBatch[2]));
      batchLabel = `第 ${b}/${n} 批`;
      advance(Math.round(25 + ((b - 1) / n) * 70 + (0.25 / n) * 70), `正在生成第 ${b}/${n} 批…`);
      continue;
    }
    if (text.includes('开始导演规划')) {
      advance(22, '导演分段规划中…');
      continue;
    }
    if (text.includes('角色形象资料已读取')) {
      advance(18, '角色形象资料已读取');
      continue;
    }
    if (text.includes('创作上下文已整理完成')) {
      advance(14, '创作上下文已整理');
      continue;
    }
    if (text.includes('开始生成：读取创作来源')) {
      advance(8, '读取剧本与创作上下文…');
      continue;
    }
    if (text.includes('已提交')) {
      advance(5, '已提交，准备生成…');
    }
  }

  return {
    percent,
    stageText,
    ...(importedSegments !== undefined ? { importedSegments } : {}),
    ...(totalSegments !== undefined ? { totalSegments } : {}),
    ...(batchLabel !== undefined ? { batchLabel } : {}),
  };
}

export interface BuildDraftForScriptTaskOptions {
  readonly platform: PromptPlatform;
  readonly models: PromptModelOptions | null;
  readonly sources: PromptSourceOptions | null;
  readonly portfolio: PortfolioLoadView | null;
  readonly segPrefs: PromptSegmentationPrefs;
}

/** Builds a clean `SCRIPT` draft for a queued task with auto-import enabled and live Portfolio policy resolved. */
export function buildDraftForScriptTask(
  baseDraft: PromptWorkspaceDraft,
  task: ScriptConversionTask,
  options: BuildDraftForScriptTaskOptions,
): PromptWorkspaceDraft {
  const configuration = {
    ...baseDraft.configuration,
    creativeProfile: options.platform,
    outputLanguages: resolvePromptOutputLanguages(baseDraft.configuration.outputLanguages),
  };

  const resolvedUnit =
    task.portfolioUnit ??
    (() => {
      const unit = options.portfolio?.production?.state.divisions.find(
        (div) =>
          div.workId === task.storyId &&
          !div.detachedAt &&
          (div.kind === 'SCENE' || div.kind === 'EPISODE') &&
          div.id === task.sceneId,
      );
      return unit && (unit.kind === 'SCENE' || unit.kind === 'EPISODE')
        ? { id: unit.id, kind: unit.kind }
        : undefined;
    })();

  const selection = {
    ...baseDraft.selection,
    storyId: task.storyId,
    scriptId: task.scriptId,
  };
  delete selection.sceneId;
  delete selection.locationId;
  delete selection.anchorIds;
  delete selection.blockingPresetIds;
  if (task.sceneId && options.sources?.scenes.some((item) => item.id === task.sceneId)) {
    selection.sceneId = task.sceneId;
  } else if (resolvedUnit?.kind === 'SCENE') {
    selection.sceneId = resolvedUnit.id;
  }

  const controls = { ...baseDraft.controls };
  delete controls.segmentPlan;
  delete controls.overwriteExistingSegments;
  delete controls.resumeFromBreakpoint;
  delete controls.targetDuration;
  delete controls.autoImportPortfolio;
  const isSpecificSegmentTarget = Boolean(
    (task.portfolioSegmentIds && task.portfolioSegmentIds.length > 0) || task.portfolioSegmentId,
  );
  const summary = !isSpecificSegmentTarget
    ? summarizeScenePortfolioStatus(resolvedUnit?.id, options.portfolio)
    : null;
  if (
    !isSpecificSegmentTarget &&
    summary?.totalSegments === 0 &&
    baseDraft.controls.smartSegmentation === true
  ) {
    controls.smartSegmentation = true;
  } else {
    delete controls.smartSegmentation;
  }

  const modelCap = defaultMaxSegmentSecondsForModel(
    configuration.targetModel,
    options.models,
  );
  controls.maxSegmentSeconds = resolveEffectiveMaxSegmentSeconds(options.segPrefs, modelCap);
  controls.segmentationMode = options.segPrefs.segmentationMode;

  if (task.portfolioSegmentIds && task.portfolioSegmentIds.length > 1) {
    controls.targetDuration = Math.max(
      5,
      roundScriptSeconds(task.portfolioSegmentSeconds ?? task.estimatedSeconds ?? 10),
    );
  } else if (task.portfolioSegmentId || task.portfolioSegmentIds?.length === 1) {
    controls.targetDuration = Math.max(5, task.portfolioSegmentSeconds ?? 10);
  } else {
    const estimated =
      task.estimatedSeconds ??
      options.portfolio?.sources.divisions.find((div) => div.id === resolvedUnit?.id)?.scene
        ?.estimatedDurationSeconds ??
      null;
    if (estimated !== null && estimated >= 5) {
      controls.targetDuration = roundScriptSeconds(estimated);
    }

    if (summary && summary.totalSegments > 0) {
      if (task.policy === 'smart') {
        if (summary.canResumeBreakpoint) {
          controls.resumeFromBreakpoint = true;
        } else if (!summary.hasAnyRealContent) {
          controls.overwriteExistingSegments = true;
        }
      } else if (task.policy === 'resume') {
        if (summary.canResumeBreakpoint) {
          controls.resumeFromBreakpoint = true;
        } else if (!summary.hasAnyRealContent) {
          controls.overwriteExistingSegments = true;
        }
      } else if (task.policy === 'overwrite') {
        controls.overwriteExistingSegments = true;
      }
    }
  }

  const singleSegId =
    task.portfolioSegmentIds && task.portfolioSegmentIds.length === 1
      ? task.portfolioSegmentIds[0]
      : task.portfolioSegmentId;

  return {
    ...baseDraft,
    configuration,
    selection,
    controls,
    input: {
      kind: 'SCRIPT',
      sceneHeadingBlockId: task.sceneHeadingBlockId,
      ...(resolvedUnit ? { portfolioUnit: resolvedUnit } : {}),
      ...(task.portfolioSegmentIds && task.portfolioSegmentIds.length > 1
        ? { portfolioSegmentIds: [...task.portfolioSegmentIds] }
        : singleSegId
          ? { portfolioSegmentId: singleSegId }
          : {}),
      direction: task.direction,
    },
  };
}
