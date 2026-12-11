import type {
  PortfolioLoadView,
  PromptModelOptions,
  PromptWorkspaceDraft,
} from '@hairuibo/ipc-contracts';
import { promptScriptScenes } from '@hairuibo/prompt-domain';
import { ANTIGRAVITY_PLANNING_MODEL_ID, isCliPlanning } from '../../shared/prompt-planning';
import { requestAssistantCompose } from '../codex/assistant-compose';
import {
  readAntigravityPlanningModel,
  readPromptSegmentationPrefs,
  resolveEffectiveMaxSegmentSeconds,
} from '../settings/settings-preferences';
import {
  resolvePortfolioPlanningModelFromRoute,
  resolvePromptPlanningModelFromRoute,
} from '../settings/capability-routing';
import { emitStructureChanged } from '../shell/structure-events';
import { PROMPT_WORKSPACE_EXTERNAL_EVENT } from './prompt-handoff';
import { matchScriptSceneToPortfolioUnit } from './script-scene-match';
export function roundSegmentSeconds(value: number): number {
  return Math.round(value * 10) / 10;
}
export function resolvePortfolioPlanningModelId(models: PromptModelOptions | null): string {
  if (!models?.planning.length) return '';
  return resolvePortfolioPlanningModelFromRoute(models);
}
export function restorePromptPlanningModelId(
  projectId: string,
  models: PromptModelOptions | null,
): string {
  if (!models?.planning.length) return '';
  let saved: string | null = null;
  try {
    saved = globalThis.localStorage.getItem(`hairuibo.prompt.source.${projectId}`) ?? null;
  } catch {
    /* Device storage may be unavailable. */
  }
  if (saved === 'api') {
    return models.planning.find((item) => !isCliPlanning(item.id) && item.available)?.id ?? '';
  }
  if (saved && isCliPlanning(saved)) {
    const cli = models.planning.find((item) => item.id === saved && item.available);
    if (cli) return cli.id;
  }
  const routed = resolvePromptPlanningModelFromRoute(models);
  if (routed) return routed;
  return (
    models.planning.find((item) => !isCliPlanning(item.id) && item.available)?.id ??
    models.planning.find((item) => item.available)?.id ??
    ''
  );
}
export function buildUniformSegmentDurations(
  count: number,
  perSeconds: number,
): {
  readonly count: number;
  readonly perSeconds: number;
  readonly totalSeconds: number;
  readonly durations: number[];
  readonly maxSegmentSeconds: number;
} {
  if (!Number.isInteger(count) || count < 1 || count > 180) {
    throw new Error('段数需为 1–180 之间的整数。');
  }
  if (!Number.isFinite(perSeconds) || perSeconds < 3 || perSeconds > 30) {
    throw new Error('每段时长需在 3–30 秒之间。');
  }
  const per = roundSegmentSeconds(perSeconds);
  const totalSeconds = roundSegmentSeconds(count * per);
  return {
    count,
    perSeconds: per,
    totalSeconds,
    durations: Array.from({ length: count }, () => per),
    maxSegmentSeconds: Math.min(30, Math.max(15, Math.ceil(per))),
  };
}
export function scenePlanningModelLimit(videoEngine: 'TELA' | 'COMFYUI' | undefined, targetModel: string): number {
  if (videoEngine === 'TELA' || /tela/iu.test(targetModel)) return 30;
  if (/kling/iu.test(targetModel)) return 10;
  if (/veo/iu.test(targetModel)) return 8;
  return 15;
}
export interface PlanSceneSegmentsOptions {
  readonly projectId: string;
  readonly sessionId: string;
  readonly storyId: string;
  readonly divisionId: string;
  readonly divisionKind: 'SCENE' | 'EPISODE';
  readonly scriptId?: string;
  readonly headingBlockId?: string;
  readonly targetDurationSeconds?: number | null;
  readonly planningModelId?: string;
  readonly maxSegmentSeconds?: number;
  readonly videoEngine?: 'TELA' | 'COMFYUI';
  readonly minSegmentSeconds?: number;
  readonly portfolio?: PortfolioLoadView | null;
}
export interface PlanSceneSegmentsResult {
  readonly totalSeconds: number;
  readonly segmentCount: number;
  readonly segments: readonly { readonly seconds: number; readonly reason: string }[];
  readonly skippedReason?: string;
}
export interface PlanSceneCoverageResult {
  readonly totalSeconds: number;
  readonly maxSetupSeconds: number;
  readonly beatCount: number;
  readonly setupCount: number;
  readonly skippedReason?: string;
}
async function prepareScenePlanningDraft(options: PlanSceneSegmentsOptions): Promise<{
  readonly workspaceRevision: number;
  readonly draft: PromptWorkspaceDraft;
  readonly resolvedPlanningId: string;
  readonly maxSegmentSeconds: number;
}> {
  const api = window.hairuiboAPI;
  let portfolio = options.portfolio ?? null;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (!portfolio && typeof api.portfolio?.LOAD === 'function') {
    portfolio = await api.portfolio
      .LOAD({
        projectId: options.projectId,
        sessionId: options.sessionId,
        revision: 0,
        requestId: crypto.randomUUID(),
      })
      .catch(() => null);
  }
  let scriptId = options.scriptId;
  let headingBlockId = options.headingBlockId;
  let scriptEstimatedSeconds: number | null = null;
  if (!scriptId || !headingBlockId) {
    if (
      typeof api.listScriptDocuments === 'function' &&
      typeof api.getScriptDocument === 'function'
    ) {
      const docList = await api.listScriptDocuments({
        projectId: options.projectId,
        storyId: options.storyId,
      });
      const activeDocs = docList.records
        .filter(
          (doc) =>
            doc.projectId === options.projectId &&
            doc.storyId === options.storyId &&
            doc.status === 'ACTIVE',
        )
        .sort((a, b) =>
          a.documentType === b.documentType ? 0 : a.documentType === 'MAIN' ? -1 : 1,
        );
      for (const doc of activeDocs) {
        const fullDoc = await api.getScriptDocument({
          projectId: options.projectId,
          documentId: doc.id,
        });
        const scenes = promptScriptScenes(fullDoc.blocks);
        const matched = scenes.find(
          (scene) =>
            scene.sceneId === options.divisionId ||
            matchScriptSceneToPortfolioUnit(scene, options.storyId, portfolio)?.id ===
              options.divisionId,
        );
        if (matched) {
          scriptId = doc.id;
          headingBlockId = matched.headingBlockId;
          scriptEstimatedSeconds = matched.estimatedDurationSeconds ?? null;
          break;
        }
      }
    }
  }
  if (!scriptId || !headingBlockId) {
    throw new Error(
      '未找到本场对应的剧本内容，请先在写作台补充本场剧本，或使用「一键自主创建」手动创建分段。',
    );
  }
  const [workspaceView, models] = await Promise.all([
    api.promptWorkspace.LOAD({
      projectId: options.projectId,
      sessionId: options.sessionId,
      revision: 0,
      requestId: crypto.randomUUID(),
    }),
    api.promptWorkspace.MODEL_OPTIONS({
      projectId: options.projectId,
      sessionId: options.sessionId,
      revision: 0,
      requestId: crypto.randomUUID(),
    }),
  ]);
  const requestedPlanningId = options.planningModelId;
  const resolvedPlanningId =
    requestedPlanningId &&
    models.planning.some((item) => item.id === requestedPlanningId && item.available)
      ? requestedPlanningId
      : resolvePortfolioPlanningModelId(models);
  if (!resolvedPlanningId) {
    throw new Error('请先在「设置 → 能力渠道 → AI 助手 / 作品集」中配置可用的规划渠道。');
  }
  const base = workspaceView.state;
  const segPrefs = readPromptSegmentationPrefs();
  const modelMaxCap = scenePlanningModelLimit(options.videoEngine, base.configuration.targetModel);
  const maxSegmentSeconds =
    typeof options.maxSegmentSeconds === 'number' && Number.isFinite(options.maxSegmentSeconds)
      ? Math.min(30, Math.max(5, Math.round(options.maxSegmentSeconds)))
      : resolveEffectiveMaxSegmentSeconds(segPrefs, modelMaxCap);
  const portfolioEstimated =
    portfolio?.sources.divisions.find((div) => div.id === options.divisionId)?.scene
      ?.estimatedDurationSeconds ?? null;
  const rawTargetDuration =
    options.targetDurationSeconds === null
      ? null
      : (options.targetDurationSeconds ?? scriptEstimatedSeconds ?? portfolioEstimated);
  const selection = {
    ...base.selection,
    storyId: options.storyId,
    scriptId,
    ...(options.divisionKind === 'SCENE' ? { sceneId: options.divisionId } : {}),
  };
  delete selection.locationId;
  delete selection.anchorIds;
  delete selection.blockingPresetIds;
  const controls = {
    ...base.controls,
    maxSegmentSeconds,
    segmentationMode: segPrefs.segmentationMode,
  };
  delete controls.segmentPlan;
  delete controls.smartSegmentation;
  delete controls.overwriteExistingSegments;
  delete controls.resumeFromBreakpoint;
  if (
    typeof rawTargetDuration === 'number' &&
    Number.isFinite(rawTargetDuration) &&
    rawTargetDuration >= 3
  ) {
    controls.targetDuration = roundSegmentSeconds(rawTargetDuration);
  } else {
    delete controls.targetDuration;
  }
  const draft: PromptWorkspaceDraft = {
    configuration: base.configuration,
    selection,
    controls,
    input: {
      kind: 'SCRIPT',
      sceneHeadingBlockId: headingBlockId,
      portfolioUnit: { id: options.divisionId, kind: options.divisionKind },
      direction: '',
    },
    assetSelections: base.assetSelections ?? [],
    materialPlacements: base.materialPlacements ?? [],
  };
  return {
    workspaceRevision: workspaceView.revision,
    draft,
    resolvedPlanningId,
    maxSegmentSeconds,
  };
}
export async function planSceneSegmentsWithAi(
  options: PlanSceneSegmentsOptions,
): Promise<PlanSceneSegmentsResult> {
  const api = window.hairuiboAPI;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Test doubles or older hosts may omit PLAN_SEGMENTS.
  if (typeof api.promptWorkspace?.PLAN_SEGMENTS !== 'function') {
    throw new Error('当前环境暂不支持 AI 自动分段。');
  }
  const { workspaceRevision, draft, resolvedPlanningId, maxSegmentSeconds } =
    await prepareScenePlanningDraft(options);
  const response = await api.promptWorkspace.PLAN_SEGMENTS({
    projectId: options.projectId,
    sessionId: options.sessionId,
    revision: workspaceRevision,
    requestId: crypto.randomUUID(),
    draft,
    planningModelProfileId: resolvedPlanningId,
    ...(resolvedPlanningId === ANTIGRAVITY_PLANNING_MODEL_ID
      ? { antigravityModelId: readAntigravityPlanningModel() }
      : {}),
    maxSegmentSeconds,
    ...(options.minSegmentSeconds !== undefined
      ? { minSegmentSeconds: options.minSegmentSeconds }
      : {}),
    syncToPortfolio: true,
  });
  emitStructureChanged({
    projectId: options.projectId,
    storyId: options.storyId,
    source: 'prompts',
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
  }
  return {
    totalSeconds: response.totalSeconds,
    segmentCount: response.segments.length,
    segments: response.segments.map((item) => ({
      seconds: item.seconds,
      reason: item.reason,
    })),
    ...(response.syncedPortfolio?.skippedReason
      ? { skippedReason: response.syncedPortfolio.skippedReason }
      : {}),
  };
}
export async function planSceneCoverageWithAi(
  options: PlanSceneSegmentsOptions,
): Promise<PlanSceneCoverageResult> {
  const api = window.hairuiboAPI;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (typeof api.promptWorkspace?.PLAN_COVERAGE !== 'function') {
    throw new Error('当前环境暂不支持 AI 多机位拆表。');
  }
  const { workspaceRevision, draft, resolvedPlanningId, maxSegmentSeconds } =
    await prepareScenePlanningDraft(options);
  const response = await api.promptWorkspace.PLAN_COVERAGE({
    projectId: options.projectId,
    sessionId: options.sessionId,
    revision: workspaceRevision,
    requestId: crypto.randomUUID(),
    draft: {
      ...draft,
      configuration: {
        ...draft.configuration,
        creativeProfile: 'MOVIE',
      },
    },
    planningModelProfileId: resolvedPlanningId,
    ...(resolvedPlanningId === ANTIGRAVITY_PLANNING_MODEL_ID
      ? { antigravityModelId: readAntigravityPlanningModel() }
      : {}),
    maxSegmentSeconds,
    applyToPortfolio: true,
  });
  emitStructureChanged({
    projectId: options.projectId,
    storyId: options.storyId,
    source: 'prompts',
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
  }
  return {
    totalSeconds: response.appliedPortfolio?.totalSeconds ?? response.totalSeconds,
    maxSetupSeconds: response.maxSetupSeconds,
    beatCount: response.appliedPortfolio?.segmentCount ?? response.beats.length,
    setupCount:
      response.appliedPortfolio?.setupCount ??
      response.beats.reduce((sum, b) => sum + b.setups.length, 0),
  };
}
export interface CreateUniformSceneSegmentsOptions {
  readonly projectId: string;
  readonly sessionId: string;
  readonly revision?: number;
  readonly workId: string;
  readonly actOrEpisodeId: string;
  readonly segmentCount: number;
  readonly segmentDurationSeconds: number;
}
export async function createUniformSceneSegments(
  options: CreateUniformSceneSegmentsOptions,
): Promise<{
  readonly count: number;
  readonly perSeconds: number;
  readonly totalSeconds: number;
}> {
  const plan = buildUniformSegmentDurations(options.segmentCount, options.segmentDurationSeconds);
  const portfolio = window.hairuiboAPI.portfolio;
  let revision = options.revision;
  if (revision === undefined) {
    const loaded = await portfolio.LOAD({
      projectId: options.projectId,
      sessionId: options.sessionId,
      revision: 0,
      requestId: crypto.randomUUID(),
    });
    revision = loaded.production?.revision ?? 0;
  }
  await portfolio.MUTATE({
    projectId: options.projectId,
    sessionId: options.sessionId,
    revision,
    requestId: crypto.randomUUID(),
    command: {
      action: 'align-scene-duration',
      workId: options.workId,
      actOrEpisodeId: options.actOrEpisodeId,
      targetDurationSeconds: plan.totalSeconds,
      maxSegmentSeconds: plan.maxSegmentSeconds,
      replaceEmptySegments: true,
      segmentDurations: plan.durations,
    },
  });
  emitStructureChanged({
    projectId: options.projectId,
    storyId: options.workId,
    source: 'portfolio',
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
  }
  return {
    count: plan.count,
    perSeconds: plan.perSeconds,
    totalSeconds: plan.totalSeconds,
  };
}
export interface AssistantSceneAutomationOptions {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly sceneTitle: string;
  readonly workTitle?: string;
  readonly mode: 'segment-only' | 'segment-and-generate';
}
export function requestAssistantSceneAutomation(options: AssistantSceneAutomationOptions): void {
  const workPart = options.workTitle
    ? `《${options.workTitle}》（workId=${options.workId}）`
    : `作品（workId=${options.workId}）`;
  const text =
    options.mode === 'segment-and-generate'
      ? `请对${workPart}中的「${options.sceneTitle}」（actOrEpisodeId=${options.divisionId}）执行完整自动化创作流程：先根据剧本剧情节奏调用 promptWorkspace.PLAN_SEGMENTS 合理规划分段数与每段时长并写入作品集时间线，再为本场生成全部制作段的提示词并实时导入作品集、对齐各段人物/场景/道具素材。`
      : `请为${workPart}中的「${options.sceneTitle}」（actOrEpisodeId=${options.divisionId}）执行本场 AI 自动分段：读取该场剧本并结合单段时长上限规划合理段数与时长，并将分段直接创建到作品集时间线中。`;
  requestAssistantCompose({
    projectId: options.projectId,
    text,
    autoSend: true,
  });
}
