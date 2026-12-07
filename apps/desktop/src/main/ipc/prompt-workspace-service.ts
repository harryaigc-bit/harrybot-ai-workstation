import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { randomUUID } from 'node:crypto';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import { promptScriptScenes, resolvePromptOutputLanguages } from '@hairuibo/prompt-domain';
import type {
  PromptRequestScope,
  PromptWorkspaceView,
  PromptWorkspaceDraft,
  PromptGenerateRequest,
  PromptPlanSegmentsRequest,
  PromptPlanCoverageRequest,
  PromptPlanCoverageResponse,
  PromptPlanSegmentsResponse,
  PromptCompileRequest,
  PromptVersionRequest,
  PromptEditRequest,
  PromptClearVersionsRequest,
  PromptExecutionRequest,
  PromptProviderRequest,
  PromptModelOptions,
  PromptCallLogRequest,
  PromptCallLogView,
} from '@hairuibo/ipc-contracts';
import {
  readPromptFactsSync,
  createPromptSourceFingerprint,
  createLegacyPromptSourceFingerprint,
  generateWorkspaceDirector,
  mergeBatchedDirectorPlans,
  compileWorkspaceModel,
  activateWorkspacePromptVersion,
  editWorkspacePromptVersion,
  keepOnlyWorkspacePromptVersions,
  createWorkspaceExecutionHandoff,
  buildWorkspaceExecutionPackage,
  resolveModelModeMaxSegmentSeconds,
  planSegmentation,
  planCoverageSheet,
  sanitizeBatchDirectorSubjects,
} from '@hairuibo/prompt-engine';
import type {
  SegmentationEntityCatalog,
  SmartSegmentation,
  WorkspaceProviderResolver,
} from '@hairuibo/prompt-engine';
import type { PromptOperationToken } from './prompt-session-guard';
import { initialPromptWorkspace, buildWorkspaceDraft } from './prompt-context-builder';
import type { PromptWorkspaceDependencies } from './prompt-workspace-dependencies';
import {
  mapClipsToPortfolioTargets,
  planH3SegmentDurations,
  portfolioSegmentIsEmpty,
} from '@hairuibo/portfolio-production';
import { PromptCallLog } from './prompt-call-log';
/** Main-owned working snapshot. Canonical facts and all planning remain in their existing owners. */
export class PromptWorkspaceService {
  private view: PromptWorkspaceView | null = null;
  private readonly calls = new PromptCallLog();
  constructor(private readonly deps: PromptWorkspaceDependencies) {}
  async load(request: PromptRequestScope): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, false);
    await this.ensure(token, false);
    this.deps.guard.check(token);
    return this.snapshot();
  }
  async models(request: PromptRequestScope & { discoverCliModels?: boolean }): Promise<PromptModelOptions> {
    const token = this.deps.guard.begin(request, false);
    const result = await this.deps.modelOptions(request.discoverCliModels);
    this.deps.guard.check(token);
    return result;
  }
  /** Rechecked by cross-module publication immediately before its transaction commits. */
  async sourceGuard(request: PromptRequestScope): Promise<() => void> {
    const token = this.deps.guard.begin(request, false);
    await this.ensure(token, false);
    const state = this.snapshot().state;
    const check = (): void => this.fresh(token, state);
    check();
    return check;
  }
  async context(
    request: PromptRequestScope & { draft: PromptWorkspaceDraft },
  ): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, true);
    await this.ensure(token);
    const state = await this.build(token, request.draft);
    return this.publish(token, state);
  }
  async planSegments(
    request: PromptPlanSegmentsRequest,
    planning = this.deps.planning,
  ): Promise<PromptPlanSegmentsResponse> {
    const token = this.deps.guard.begin(request, true);
    let adapter: Awaited<ReturnType<PromptWorkspaceDependencies['planning']>> | undefined;
    try {
      await this.ensure(token, false);
      const state = await this.build(token, request.draft);
      if (!state.context) return this.missing();
      const maxSegmentSeconds = resolveModelModeMaxSegmentSeconds(
        state.configuration.targetModel,
        state.configuration.generationMode,
        request.maxSegmentSeconds ?? state.controls.maxSegmentSeconds,
      );
      const sceneTarget = this.resolveSceneTargetDuration(state);
      const explicitFromControls =
        typeof state.controls.targetDuration === 'number' &&
        Number.isFinite(state.controls.targetDuration) &&
        state.controls.targetDuration >= 5
          ? Math.round(state.controls.targetDuration * 10) / 10
          : undefined;
      const explicitSeconds =
        sceneTarget ?? explicitFromControls ?? state.context.coreContext.targetDuration;
      adapter = await planning(
        request.planningModelProfileId,
        token.controller.signal,
        undefined,
        request.antigravityModelId,
      );
      this.fresh(token, state);
      const entityCatalog = this.loadSegmentationEntityCatalog(state);
      const plan = await planSegmentation(adapter, {
        creationText: state.context.coreContext.creationText,
        ...(state.configuration.creativeProfile ? { creativeProfile: state.configuration.creativeProfile } : {}),
        ...(explicitSeconds !== undefined ? { explicitSeconds } : {}),
        maxSegmentSeconds,
        minSegmentSeconds: 5,
        ...(entityCatalog ? { entityCatalog } : {}),
        signal: token.controller.signal,
      });
      this.fresh(token, state);
      const syncedPortfolio =
        request.syncToPortfolio !== false
          ? await this.syncPortfolioSegments(state, plan.segments, maxSegmentSeconds)
          : undefined;
      return {
        totalSeconds: plan.totalSeconds,
        maxSegmentSeconds,
        requestedByUser: plan.requestedByUser,
        segments: plan.segments.map((item) => ({
          seconds: item.seconds,
          reason: item.reason,
          ...(item.characters !== undefined ? { characters: [...item.characters] } : {}),
          ...(item.scenes !== undefined ? { scenes: [...item.scenes] } : {}),
          ...(item.props !== undefined ? { props: [...item.props] } : {}),
        })),
        ...(syncedPortfolio ? { syncedPortfolio } : {}),
      };
    } finally {
      adapter?.dispose?.();
    }
  }
  async generate(
    request: PromptGenerateRequest,
    planning?: PromptWorkspaceDependencies['planning'],
  ): Promise<PromptWorkspaceView> {
    const planner = planning ?? this.deps.planning;
    const id = request.requestId;
    const token = this.deps.guard.begin(request, true);
    this.calls.begin(id);
    const say = (level: 'info' | 'ok' | 'error', text: string): void =>
      this.calls.add(id, { level, text });
    let step = '读取创作来源并整理上下文';
    let adapter: Awaited<ReturnType<PromptWorkspaceDependencies['planning']>> | undefined;
    let releaseWakeLock: (() => void) | undefined;
    try {
      releaseWakeLock = this.deps.acquireWakeLock?.();
      say('info', '开始生成：读取创作来源并整理上下文');
      await this.ensure(token);
      const state = await this.build(token, request.draft);
      say('ok', '创作上下文已整理完成');
      if (state.input.kind === 'SCRIPT' && state.selection.characters.length) {
        const ids = new Set(state.selection.characters.map((item) => item.characterId));
        const names =
          state.context?.coreContext.characters
            .filter((item) => ids.has(item.characterId))
            .map((item) => item.displayName) ?? [];
        say('ok', `剧本角色已绑定：${names.join('、')}（${ids.size} 人）`);
      }
      if (state.input.kind === 'SCRIPT' && state.input.sceneHeadingBlockId && state.context?.script)
        say(
          'ok',
          `所选剧本场次已读取：${state.context.coreContext.chapter?.name ?? '当前场次'}（${state.context.script.parsed.sourceText.length}字符）`,
        );
      if (state.context?.characterBehaviors?.length) {
        say(
          'ok',
          `角色特征行为已命中：${state.context.characterBehaviors
            .map((item) =>
              item.targetStateName
                ? `${item.characterName} · ${item.name}（→ ${item.targetStateName}）`
                : `${item.characterName} · ${item.name}`,
            )
            .join('；')}`,
        );
      }
      const languages = resolvePromptOutputLanguages(state.configuration.outputLanguages);
      const languageName = (language: 'zh' | 'en'): string =>
        language === 'zh' ? '中文' : 'English';
      say(
        'info',
        state.configuration.creativeProfile === 'SHORT_DRAMA'
          ? `输出语言：最终提示词 ${languageName(languages.final)}`
          : `输出语言：最终提示词 ${languageName(languages.final)}；八维公式 ${languageName(languages.dimensions)}；情绪弧线 ${languageName(languages.emotion)}`,
      );
      step = '准备规划模型';
      adapter = await planner(
        request.planningModelProfileId,
        token.controller.signal,
        (event) => this.calls.add(id, event),
        request.antigravityModelId,
      );
      this.fresh(token, state);
      if (!state.context) return this.missing();
      const roleImages =
        state.context.coreContext.materials.referenceImages?.filter(
          (item) => item.subjectBindings?.length,
        ) ?? [];
      const supportsImages =
        (adapter.capabilities?.supportsImages ?? adapter.capabilities?.multimodal) === true;
      if (roleImages.length) {
        const charSummary = state.context.coreContext.characters
          .map((item) => `${item.displayName} · ${item.currentState ?? '默认形象'}`)
          .join('；');
        if (supportsImages && state.input.kind === 'SCRIPT') {
          say(
            'info',
            `剧本模式节省 Token 优化：角色形象资料已改为文字形态设定输入（${charSummary}，跳过重复角色原图），场景/道具参考图保持原图识别；作品集各段仍自动关联角色四视图`,
          );
        } else if (supportsImages) {
          say('ok', `角色形象资料已读取：${charSummary}；角色参考图 ${roleImages.length} 张`);
        } else {
          say(
            'info',
            `当前规划模型仅支持文本，已自动转为角色文字外貌与形态设定输入（${charSummary}）；作品集各段仍会自动关联角色四视图`,
          );
        }
      }
      if (!planning && !supportsImages && this.deps.describeImageAsset) {
        const imageItems = [
          ...(state.context.coreContext.materials.referenceImages ?? []),
          ...(state.context.coreContext.materials.inputImage
            ? [state.context.coreContext.materials.inputImage]
            : []),
          ...(state.context.coreContext.materials.firstFrame
            ? [state.context.coreContext.materials.firstFrame]
            : []),
          ...(state.context.coreContext.materials.lastFrame
            ? [state.context.coreContext.materials.lastFrame]
            : []),
        ].filter(
          (item) =>
            !item.subjectBindings?.length &&
            !item.description?.trim() &&
            item.modelInput?.kind === 'image' &&
            Boolean(item.modelInput.data),
        );
        if (imageItems.length > 0) {
          const describedLabels: string[] = [];
          const captionByAssetId = new Map<string, string | null>();
          for (const item of imageItems) {
            this.fresh(token, state);
            const assetId = item.materialId;
            const imageData = item.modelInput?.data;
            if (!assetId || !imageData) continue;
            const label = item.label ?? assetId;
            if (!captionByAssetId.has(assetId)) {
              const caption = await this.deps.describeImageAsset({
                projectId: request.projectId,
                assetId,
                base64: imageData,
                mimeType: item.modelInput?.mimeType ?? 'image/png',
                label,
                signal: token.controller.signal,
              });
              captionByAssetId.set(assetId, caption);
            }
            const resolved = captionByAssetId.get(assetId);
            if (resolved) {
              (item as { description?: string }).description = resolved;
              if (!describedLabels.includes(label)) {
                describedLabels.push(label);
              }
            }
          }
          if (describedLabels.length > 0) {
            say(
              'info',
              `已为非视觉模型提取参考图文字描述（${describedLabels.join('、')}）并缓存到素材库`,
            );
          }
        }
      }
      // 智能分段 ON: the API-called model decides the total duration and the segments (a duration stated in the
      // brief is honored; the user's own target wins); the app uses its answer as it is
      let segmentation: SmartSegmentation | undefined;
      const scriptHeadingBlockId =
        state.input.kind === 'SCRIPT' ? state.input.sceneHeadingBlockId : undefined;
      const requestedSegmentIds =
        state.input.kind === 'SCRIPT'
          ? state.input.portfolioSegmentIds?.length
            ? state.input.portfolioSegmentIds
            : state.input.portfolioSegmentId
              ? [state.input.portfolioSegmentId]
              : undefined
          : undefined;
      const targetSegmentId =
        requestedSegmentIds?.length === 1 ? requestedSegmentIds[0] : undefined;
      const isScriptScene = Boolean(scriptHeadingBlockId);
      const sceneTargetDuration = this.resolveSceneTargetDuration(state);
      const maxSegmentSeconds = resolveModelModeMaxSegmentSeconds(
        state.configuration.targetModel,
        state.configuration.generationMode,
        state.controls.maxSegmentSeconds,
      );
      const segmentationMode = state.controls.segmentationMode ?? 'story_beat';
      const overwriteExisting = state.controls.overwriteExistingSegments === true;
      const resumeFromBreakpoint = state.controls.resumeFromBreakpoint === true;
      const confirmedPlan =
        state.controls.segmentPlan && state.controls.segmentPlan.length > 0
          ? state.controls.segmentPlan
          : undefined;
      const existingPortfolio = this.resolveExistingPortfolioSegments(state);
      let finalRevision = token.scope.revision;
      let portfolioStreamed = false;

      if (
        isScriptScene ||
        confirmedPlan !== undefined ||
        existingPortfolio !== null ||
        requestedSegmentIds !== undefined
      ) {
        let planItems: {
          seconds: number;
          reason: string;
          characters?: string[];
          scenes?: string[];
          props?: string[];
        }[];
        const entityCatalog = this.loadSegmentationEntityCatalog(state);
        let plannedFromConfirmed = false;
        let lockedPortfolio: ReturnType<
          PromptWorkspaceService['resolveExistingPortfolioSegments']
        > = null;
        let lockedLogText: string | null = null;
        let singleSegmentInfo:
          | {
              index: number;
              totalSegments: number;
              fullSceneDurationSeconds: number;
              previousPrompt?: string;
              nextPrompt?: string;
              existingPrompt?: string;
            }
          | undefined;
        let resumeFullSceneDuration: number | undefined;
        let initialPreviousBatchEnding = '';

        if (targetSegmentId !== undefined) {
          const segIndex =
            existingPortfolio?.segments.findIndex((seg) => seg.segmentId === targetSegmentId) ?? -1;
          if (!existingPortfolio || segIndex < 0) {
            throw new HairuiboError(
              PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
              '作品集中未找到所选制作段，请刷新后重试。',
            );
          }
          const targetSeg = existingPortfolio.segments[segIndex]!;
          const prevSeg = segIndex > 0 ? existingPortfolio.segments[segIndex - 1] : undefined;
          const nextSeg =
            segIndex + 1 < existingPortfolio.segments.length
              ? existingPortfolio.segments[segIndex + 1]
              : undefined;
          const singleLock = {
            ...existingPortfolio,
            segments: [targetSeg],
            hasOccupied: targetSeg.occupied,
          };
          lockedPortfolio = singleLock;
          planItems = [
            {
              seconds: targetSeg.durationSeconds,
              reason: targetSeg.endLabel ?? '',
              ...(targetSeg.plannedCharacters !== undefined
                ? { characters: [...targetSeg.plannedCharacters] }
                : {}),
              ...(targetSeg.plannedScenes !== undefined
                ? { scenes: [...targetSeg.plannedScenes] }
                : {}),
              ...(targetSeg.plannedProps !== undefined ? { props: [...targetSeg.plannedProps] } : {}),
            },
          ];
          singleSegmentInfo = {
            index: segIndex,
            totalSegments: existingPortfolio.segments.length,
            fullSceneDurationSeconds: existingPortfolio.totalDurationSeconds,
            ...(prevSeg?.adoptedPromptText
              ? { previousPrompt: prevSeg.adoptedPromptText.slice(0, 400) }
              : {}),
            ...(nextSeg?.adoptedPromptText
              ? { nextPrompt: nextSeg.adoptedPromptText.slice(0, 400) }
              : {}),
            ...(targetSeg.adoptedPromptText
              ? { existingPrompt: targetSeg.adoptedPromptText.slice(0, 400) }
              : {}),
          };
          lockedLogText = `单段重生成：仅针对作品集第 ${segIndex + 1}/${existingPortfolio.segments.length} 段（${targetSeg.startSeconds}s–${Math.round((targetSeg.startSeconds + targetSeg.durationSeconds) * 10) / 10}s，共 ${targetSeg.durationSeconds} 秒）`;
        } else if (requestedSegmentIds !== undefined && requestedSegmentIds.length > 1) {
          const wantedSet = new Set(requestedSegmentIds);
          const rangeEntries =
            existingPortfolio?.segments
              .map((seg, idx) => ({ seg, idx }))
              .filter(({ seg }) => wantedSet.has(seg.segmentId)) ?? [];
          if (!existingPortfolio || rangeEntries.length === 0) {
            throw new HairuiboError(
              PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
              '作品集中未找到所选区间内的制作段，请刷新后重试。',
            );
          }
          lockedPortfolio = {
            ...existingPortfolio,
            segments: rangeEntries.map((entry) => entry.seg),
            hasOccupied: rangeEntries.some((entry) => entry.seg.occupied),
          };
          planItems = rangeEntries.map(({ seg }) => ({
            seconds: seg.durationSeconds,
            reason: seg.endLabel ?? '',
            ...(seg.plannedCharacters !== undefined
              ? { characters: [...seg.plannedCharacters] }
              : {}),
            ...(seg.plannedScenes !== undefined ? { scenes: [...seg.plannedScenes] } : {}),
            ...(seg.plannedProps !== undefined ? { props: [...seg.plannedProps] } : {}),
          }));
          resumeFullSceneDuration = existingPortfolio.totalDurationSeconds;
          const firstEntry = rangeEntries[0]!;
          const lastEntry = rangeEntries.at(-1)!;
          const prevDoneSeg = [...existingPortfolio.segments.slice(0, firstEntry.idx)]
            .reverse()
            .find((seg) => Boolean(seg.adoptedPromptText));
          if (prevDoneSeg?.adoptedPromptText) {
            initialPreviousBatchEnding = prevDoneSeg.adoptedPromptText.trim().slice(-300);
          }
          const rangeEndSeconds =
            Math.round((lastEntry.seg.startSeconds + lastEntry.seg.durationSeconds) * 10) / 10;
          const rangeSeconds =
            Math.round(planItems.reduce((sum, item) => sum + item.seconds, 0) * 10) / 10;
          lockedLogText = `区间重生成：仅针对作品集第 ${firstEntry.idx + 1}–${lastEntry.idx + 1} 段（共 ${rangeEntries.length} 段，${firstEntry.seg.startSeconds}s–${rangeEndSeconds}s，合计 ${rangeSeconds} 秒，不改其他段）`;
        } else if (
          resumeFromBreakpoint &&
          !overwriteExisting &&
          existingPortfolio &&
          existingPortfolio.segments.length > 0
        ) {
          const unfilledEntries = existingPortfolio.segments
            .map((seg, idx) => ({ seg, idx }))
            .filter(({ seg }) => !seg.hasPrompt);
          if (unfilledEntries.length === 0) {
            throw new HairuiboError(
              PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
              '本场所有分段均已有提示词，无需断点续生成；如需重做请选择「沿用已有分段生成新版本」或单段重生成。',
            );
          }
          lockedPortfolio = {
            ...existingPortfolio,
            segments: unfilledEntries.map((entry) => entry.seg),
            hasOccupied: unfilledEntries.some((entry) => entry.seg.occupied),
          };
          planItems = unfilledEntries.map(({ seg }) => ({
            seconds: seg.durationSeconds,
            reason: seg.endLabel ?? '',
            ...(seg.plannedCharacters !== undefined
              ? { characters: [...seg.plannedCharacters] }
              : {}),
            ...(seg.plannedScenes !== undefined ? { scenes: [...seg.plannedScenes] } : {}),
            ...(seg.plannedProps !== undefined ? { props: [...seg.plannedProps] } : {}),
          }));
          resumeFullSceneDuration = existingPortfolio.totalDurationSeconds;
          const firstUnfilledIdx = unfilledEntries[0]!.idx;
          const prevDoneSeg = [...existingPortfolio.segments.slice(0, firstUnfilledIdx)]
            .reverse()
            .find((seg) => Boolean(seg.adoptedPromptText));
          if (prevDoneSeg?.adoptedPromptText) {
            initialPreviousBatchEnding = prevDoneSeg.adoptedPromptText.trim().slice(-300);
          }
          const remainingSeconds =
            Math.round(planItems.reduce((sum, item) => sum + item.seconds, 0) * 10) / 10;
          lockedLogText = `断点续生成：保留已有提示词的 ${
            existingPortfolio.segments.length - unfilledEntries.length
          } 段，从第 ${firstUnfilledIdx + 1}/${existingPortfolio.segments.length} 段（${
            unfilledEntries[0]!.seg.startSeconds
          }s 起）继续生成剩余 ${unfilledEntries.length} 段（共 ${remainingSeconds} 秒）`;
        } else if (!overwriteExisting && existingPortfolio?.hasOccupied) {
          if (confirmedPlan && !this.plansMatch(existingPortfolio.segments, confirmedPlan)) {
            const existingSummary = existingPortfolio.segments
              .map((seg) => `${seg.durationSeconds}s`)
              .join(' / ');
            throw new HairuiboError(
              PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
              `本场作品集已有 ${existingPortfolio.segments.length} 个已制作段（${existingSummary}），与新提交的 ${confirmedPlan.length} 段不一致。请直接沿用现有分段，或在生成前选择「覆盖重新分段」。`,
            );
          }
          lockedPortfolio = existingPortfolio;
          planItems = existingPortfolio.segments.map((seg, idx) => {
            const chars = confirmedPlan?.[idx]?.characters ?? seg.plannedCharacters;
            const scenes = confirmedPlan?.[idx]?.scenes ?? seg.plannedScenes;
            const props = confirmedPlan?.[idx]?.props ?? seg.plannedProps;
            return {
              seconds: seg.durationSeconds,
              reason: confirmedPlan?.[idx]?.reason?.trim() ?? '',
              ...(chars !== undefined ? { characters: [...chars] } : {}),
              ...(scenes !== undefined ? { scenes: [...scenes] } : {}),
              ...(props !== undefined ? { props: [...props] } : {}),
            };
          });
          lockedLogText = `沿用作品集已有 ${planItems.length} 个已制作段（${planItems
            .map((item) => `${item.seconds}s`)
            .join(' / ')}）生成新版本提示词，不改动时间线`;
        } else if (!overwriteExisting && existingPortfolio && existingPortfolio.segments.length > 0 && !confirmedPlan) {
          lockedPortfolio = existingPortfolio;
          planItems = existingPortfolio.segments.map((seg) => ({
            seconds: seg.durationSeconds,
            reason: '',
            ...(seg.plannedCharacters !== undefined
              ? { characters: [...seg.plannedCharacters] }
              : {}),
            ...(seg.plannedScenes !== undefined ? { scenes: [...seg.plannedScenes] } : {}),
            ...(seg.plannedProps !== undefined ? { props: [...seg.plannedProps] } : {}),
          }));
          lockedLogText = `沿用作品集现有分段：共 ${planItems.length} 段（${planItems
            .map((item) => `${item.seconds}s`)
            .join(' / ')}），无需重新分段`;
        } else if (confirmedPlan) {
          plannedFromConfirmed = true;
          planItems = confirmedPlan.map((item) => ({
            seconds: Math.round(item.seconds * 10) / 10,
            reason: typeof item.reason === 'string' ? item.reason.trim() : '',
            ...(item.characters !== undefined ? { characters: [...item.characters] } : {}),
            ...(item.scenes !== undefined ? { scenes: [...item.scenes] } : {}),
            ...(item.props !== undefined ? { props: [...item.props] } : {}),
          }));
        } else if (
          isScriptScene &&
          existingPortfolio === null &&
          state.controls.smartSegmentation !== true
        ) {
          throw new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
            '本场尚未在作品集创建分段（时间线）。请先完成「AI 自动分段」或「一键自主创建」，或在提示词设置中开启「智能分段」自动流程。',
          );
        } else if (segmentationMode === 'fixed_duration') {
          let totalToSplit = sceneTargetDuration;
          if (totalToSplit === undefined) {
            step = '估算固定分段总时长';
            const fallbackEst = Math.max(
              15,
              Math.min(
                90,
                Math.round(
                  (state.context.script?.parsed.sourceText.length ??
                    state.context.coreContext.creationText.length) / 8,
                ),
              ),
            );
            try {
              const durationPlan = await planSegmentation(adapter, {
                creationText: state.context.coreContext.creationText,
                ...(state.configuration.creativeProfile ? { creativeProfile: state.configuration.creativeProfile } : {}),
                maxSegmentSeconds,
                minSegmentSeconds: 5,
                ...(entityCatalog ? { entityCatalog } : {}),
                signal: token.controller.signal,
              });
              this.fresh(token, state);
              totalToSplit = durationPlan.totalSeconds;
            } catch (segError) {
              if (
                token.controller.signal.aborted ||
                (segError instanceof HairuiboError &&
                  segError.code === PROMPT_ERROR_CODES.PROMPT_STALE_SESSION)
              ) {
                throw segError;
              }
              totalToSplit = fallbackEst;
            }
          }
          planItems = planH3SegmentDurations(totalToSplit, maxSegmentSeconds).map((seconds) => ({
            seconds,
            reason: '',
          }));
          say(
            'ok',
            `按固定上限 ${maxSegmentSeconds} 秒均匀分段：共 ${planItems.length} 段（${planItems
              .map((item) => `${item.seconds}s`)
              .join(' / ')}），总时长 ${Math.round(planItems.reduce((sum, item) => sum + item.seconds, 0) * 10) / 10} 秒`,
          );
        } else {
          step = '智能按剧情规划分段';
          const scriptTextLen =
            state.context.script?.parsed.sourceText.length ??
            state.context.coreContext.creationText.length;
          const fallbackTotal =
            sceneTargetDuration ?? Math.max(15, Math.min(90, Math.round(scriptTextLen / 8)));
          say(
            'info',
            sceneTargetDuration !== undefined
              ? `正在按剧情节奏规划分段：目标 ${sceneTargetDuration} 秒，单段上限 ${maxSegmentSeconds} 秒`
              : `正在按剧本内容自动规划总时长与剧情分段（单段上限 ${maxSegmentSeconds} 秒）`,
          );
          try {
            const autoPlan = await planSegmentation(adapter, {
              creationText: state.context.coreContext.creationText,
              ...(state.configuration.creativeProfile ? { creativeProfile: state.configuration.creativeProfile } : {}),
              ...(sceneTargetDuration !== undefined
                ? { explicitSeconds: sceneTargetDuration }
                : {}),
              maxSegmentSeconds,
              minSegmentSeconds: 5,
              ...(entityCatalog ? { entityCatalog } : {}),
              signal: token.controller.signal,
            });
            this.fresh(token, state);
            planItems = autoPlan.segments.map((item) => ({
              seconds: Math.round(item.seconds * 10) / 10,
              reason: item.reason,
              ...(item.characters !== undefined ? { characters: [...item.characters] } : {}),
              ...(item.scenes !== undefined ? { scenes: [...item.scenes] } : {}),
              ...(item.props !== undefined ? { props: [...item.props] } : {}),
            }));
          } catch (segError) {
            if (
              token.controller.signal.aborted ||
              (segError instanceof HairuiboError &&
                segError.code === PROMPT_ERROR_CODES.PROMPT_STALE_SESSION)
            ) {
              throw segError;
            }
            const fallbackDurations = planH3SegmentDurations(fallbackTotal, maxSegmentSeconds);
            planItems = fallbackDurations.map((seconds) => ({ seconds, reason: '' }));
            say(
              'info',
              `按剧情智能分段未返回可用方案，已按单段上限 ${maxSegmentSeconds} 秒拆分为 ${planItems.length} 段`,
            );
          }
        }

        const effectiveTotalDuration =
          Math.round(planItems.reduce((sum, item) => sum + item.seconds, 0) * 10) / 10;
        const effectiveMaxSeconds = Math.min(
          30,
          Math.max(maxSegmentSeconds, ...planItems.map((item) => Math.ceil(item.seconds))),
        );
        let cursor = 0;
        const allTargets = planItems.map((item, index) => {
          const lockedSeg = lockedPortfolio?.segments[index];
          const targetItem = {
            segmentId: lockedSeg?.segmentId ?? `beat-plan-${index + 1}`,
            sourceRevision: lockedSeg?.sourceRevision ?? 1,
            startSeconds: lockedSeg?.startSeconds ?? cursor,
            durationSeconds: item.seconds,
            reason: item.reason,
            ...(item.characters !== undefined ? { characters: item.characters } : {}),
            ...(item.scenes !== undefined ? { scenes: item.scenes } : {}),
            ...(item.props !== undefined ? { props: item.props } : {}),
          };
          cursor = Math.round((cursor + item.seconds) * 10) / 10;
          return targetItem;
        });
        const BATCH_WINDOW_SECONDS = 60;
        const batches: (typeof allTargets)[] = [];
        let currentBatch: typeof allTargets = [];
        let batchSum = 0;
        for (const item of allTargets) {
          if (currentBatch.length > 0 && batchSum + item.durationSeconds > BATCH_WINDOW_SECONDS) {
            batches.push(currentBatch);
            currentBatch = [];
            batchSum = 0;
          }
          currentBatch.push(item);
          batchSum = Math.round((batchSum + item.durationSeconds) * 10) / 10;
        }
        if (currentBatch.length > 0) batches.push(currentBatch);

        state.context = {
          ...state.context,
          coreContext: { ...state.context.coreContext, targetDuration: effectiveTotalDuration },
        };
        const planSummary = allTargets.map((item) => `${item.durationSeconds}s`).join(' / ');
        let boundPortfolioTargets: { segmentId: string; sourceRevision: number }[] | null = null;
        if (lockedPortfolio) {
          say('ok', lockedLogText!);
          boundPortfolioTargets = lockedPortfolio.segments.map((seg) => ({
            segmentId: seg.segmentId,
            sourceRevision: seg.sourceRevision,
          }));
        } else {
          say(
            'ok',
            plannedFromConfirmed
              ? `复用已确认剧情分段：共 ${allTargets.length} 段（${planSummary}），总计 ${effectiveTotalDuration} 秒（单段上限 ${effectiveMaxSeconds} 秒${
                  batches.length > 1 ? `，自动分 ${batches.length} 批续写` : ''
                }）`
              : `已按剧情节奏完成分段规划：预计 ${effectiveTotalDuration} 秒 → 共 ${allTargets.length} 段（${planSummary}，单段上限 ${effectiveMaxSeconds} 秒${
                  batches.length > 1 ? `，自动分 ${batches.length} 批续写` : ''
                }）`,
          );
          if (
            planItems.some(
              (item) => item.characters?.length || item.scenes?.length || item.props?.length,
            )
          ) {
            const entityNotes = planItems
              .map((item, idx) => {
                const segParts: string[] = [];
                if (item.characters?.length) segParts.push(`角色:${item.characters.join('/')}`);
                if (item.scenes?.length) segParts.push(`场景:${item.scenes.join('/')}`);
                if (item.props?.length) segParts.push(`道具:${item.props.join('/')}`);
                return segParts.length > 0 ? `第${idx + 1}段(${segParts.join(' · ')})` : null;
              })
              .filter(Boolean);
            if (entityNotes.length > 0) {
              say('ok', `每段素材实体识别：${entityNotes.join('；')}`);
            }
          }

          const synced = await this.syncPortfolioSegments(state, planItems, effectiveMaxSeconds, {
            overwriteExisting,
            ...(overwriteExisting ? { snapshotReason: '剧本重新生成覆盖前自动备份' } : {}),
          });
          if (synced?.changed) {
            say(
              'ok',
              overwriteExisting
                ? `已覆盖重建作品集时间线（旧版已自动备份，可在作品集一键回退）：共 ${synced.count} 段（${planSummary}），合计 ${synced.totalSeconds} 秒`
                : `已按分段结果直接创建作品集时间线：共 ${synced.count} 段（${planSummary}），合计 ${synced.totalSeconds} 秒`,
            );
          } else if (synced?.skippedReason) {
            say('info', `作品集保留现有已制作段未覆盖：${synced.skippedReason}`);
          } else if (synced) {
            say(
              'info',
              `作品集时间线已与当前分段一致（共 ${synced.count} 段，合计 ${synced.totalSeconds} 秒）`,
            );
          }
          if (synced?.segmentIds?.length === allTargets.length) {
            boundPortfolioTargets = synced.segmentIds.map((segmentId) => ({
              segmentId,
              sourceRevision: 1,
            }));
          }
        }

        step = '生成提示词方案与方案校验';
        let selectedAdapter = adapter;
        const batchPlannings: Awaited<ReturnType<typeof generateWorkspaceDirector>>['planning'][] = [];
        const batchMappedGroups: ((typeof allTargets)[number] & { coreSegmentIds: string[] })[][] = [];
        let previousBatchEnding = initialPreviousBatchEnding;
        const directorContext = state.context;
        const portfolioFillUnitId =
          lockedPortfolio?.actOrEpisodeId ??
          (state.input.kind === 'SCRIPT'
            ? (state.input.portfolioUnit?.id ?? state.selection.sceneId)
            : undefined);
        const runResultId = randomUUID();
        let persistedRevision =
          typeof this.deps.repository.readRevision === 'function'
            ? this.deps.repository.readRevision(request.projectId)
            : token.scope.revision;
        finalRevision = persistedRevision;
        const streamedVersionByShot = new Map<string, string>();
        let streamedFinalBatch = false;
        const shouldStreamToPortfolio = Boolean(
          state.input.kind === 'SCRIPT' &&
            this.deps.fillPortfolioBatch &&
            boundPortfolioTargets &&
            portfolioFillUnitId &&
            state.selection.storyId &&
            state.controls.autoImportPortfolio !== false &&
            boundPortfolioTargets.every(
              (item) => Boolean(item.segmentId) && !item.segmentId.startsWith('beat-plan-'),
            ),
        );
        const streamingExecutionTarget =
          shouldStreamToPortfolio && request.targetModelProfileId
            ? await this.deps.execution(
                request.targetModelProfileId,
                state.configuration.targetModel,
                state.configuration.modelVersion,
              )
            : null;
        const buildDirectorPayload = (
          merged: Awaited<ReturnType<typeof mergeBatchedDirectorPlans>>,
        ): NonNullable<PromptWorkspaceState['director']> => {
          const plannedSegments = batchMappedGroups.flatMap((targetsOfBatch, batchIdx) => {
            const idMap = merged.segmentIdMaps[batchIdx]!;
            return targetsOfBatch.map((target) => ({
              durationSeconds: target.durationSeconds,
              startSeconds: target.startSeconds,
              coreSegmentIds: target.coreSegmentIds.map((itemId) => idMap.get(itemId) ?? itemId),
              ...(target.characters !== undefined ? { characters: target.characters } : {}),
              ...(target.scenes !== undefined ? { scenes: target.scenes } : {}),
              ...(target.props !== undefined ? { props: target.props } : {}),
            }));
          });
          const portfolioFill =
            boundPortfolioTargets && portfolioFillUnitId && state.selection.storyId
              ? {
                  workId: state.selection.storyId,
                  actOrEpisodeId: portfolioFillUnitId,
                  targets: plannedSegments.map((seg, idx) => ({
                    segmentId: boundPortfolioTargets[idx]!.segmentId,
                    sourceRevision: boundPortfolioTargets[idx]!.sourceRevision,
                    durationSeconds: seg.durationSeconds,
                    startSeconds: seg.startSeconds,
                    coreSegmentIds: seg.coreSegmentIds,
                    ...(seg.characters !== undefined ? { characters: seg.characters } : {}),
                    ...(seg.scenes !== undefined ? { scenes: seg.scenes } : {}),
                    ...(seg.props !== undefined ? { props: seg.props } : {}),
                  })),
                }
              : undefined;
          return {
            resultId: runResultId,
            planning: merged.planning,
            sourceFingerprint: directorContext.sourceFingerprint,
            context: directorContext,
            generationPlanning: merged.generationPlanning,
            plannedSegments,
            ...(portfolioFill ? { portfolioFill } : {}),
          };
        };

        for (const [batchIndex, batchTargets] of batches.entries()) {
          this.fresh(token, state);
          const batchStart = batchTargets[0]!.startSeconds;
          const batchLast = batchTargets.at(-1)!;
          const batchEnd = Math.round((batchLast.startSeconds + batchLast.durationSeconds) * 10) / 10;
          const batchDuration =
            Math.round(batchTargets.reduce((sum, item) => sum + item.durationSeconds, 0) * 10) / 10;
          const pctScaleTotal = singleSegmentInfo
            ? singleSegmentInfo.fullSceneDurationSeconds
            : (resumeFullSceneDuration ?? effectiveTotalDuration);
          const pctStart =
            pctScaleTotal > 0 ? Math.round((batchStart / pctScaleTotal) * 100) : 0;
          const pctEnd =
            pctScaleTotal > 0 ? Math.min(100, Math.round((batchEnd / pctScaleTotal) * 100)) : 100;

          if (singleSegmentInfo) {
            say(
              'info',
              `正在单独生成第 ${singleSegmentInfo.index + 1}/${singleSegmentInfo.totalSegments} 段提示词（${batchStart}s–${batchEnd}s，时长 ${batchDuration}s）`,
            );
          } else if (batches.length > 1) {
            say(
              'info',
              `正在规划第 ${batchIndex + 1}/${batches.length} 批（${batchStart}s–${batchEnd}s / 共 ${pctScaleTotal}s，本批 ${batchTargets.length} 段）`,
            );
          } else {
            say('info', `导演目标总时长：${effectiveTotalDuration} 秒`);
            say('info', '开始导演规划：导演引擎会依次调用规划模型，每一步见下方');
          }

          const layoutMeta = {
            fullSceneDurationSeconds: pctScaleTotal,
            batchWindowSeconds: [batchStart, batchEnd],
            batchStoryProgress: `${pctStart}%-${pctEnd}%`,
            ...(singleSegmentInfo
              ? {
                  singleSegmentRegeneration: true,
                  segmentPosition: `${singleSegmentInfo.index + 1}/${singleSegmentInfo.totalSegments}`,
                  ...(singleSegmentInfo.previousPrompt
                    ? { previousSegmentPrompt: singleSegmentInfo.previousPrompt }
                    : {}),
                  ...(singleSegmentInfo.nextPrompt
                    ? { nextSegmentPrompt: singleSegmentInfo.nextPrompt }
                    : {}),
                  ...(singleSegmentInfo.existingPrompt
                    ? { existingSegmentPrompt: singleSegmentInfo.existingPrompt }
                    : {}),
                }
              : {}),
            ...(previousBatchEnding ? { previousBatchEnding } : {}),
            targets: batchTargets.map((target, index) => ({
              target: index + 1,
              sourceSceneStartSeconds: target.startSeconds,
              durationSeconds: target.durationSeconds,
              ...(target.reason ? { narrativeBeatReason: target.reason } : {}),
              ...(target.characters !== undefined ? { characters: target.characters } : {}),
              ...(target.scenes !== undefined ? { scenes: target.scenes } : {}),
              ...(target.props !== undefined ? { props: target.props } : {}),
            })),
          };
          const hasBeatReasons = batchTargets.some((target) => Boolean(target.reason));
          const hostLayoutSuffix =
            '\n\nHOST PRODUCTION LAYOUT (author-owned, mandatory):\n' +
            JSON.stringify(layoutMeta) +
            `\nReturn EXACTLY ${batchTargets.length} planned segments in order matching these targets 1-to-1 (each segment durationSeconds MUST equal the target durationSeconds <= ${effectiveMaxSeconds}s).` +
            (hasBeatReasons
              ? ' Follow each target narrativeBeatReason when placing Story Beat boundaries.'
              : '') +
            (singleSegmentInfo
              ? ` SINGLE-SEGMENT REGENERATION: Generate prompts ONLY for segment ${singleSegmentInfo.index + 1} of ${singleSegmentInfo.totalSegments} (${batchStart}s–${batchEnd}s of the ${pctScaleTotal}s scene, exact duration ${batchDuration}s) matching the script beat for that slice while keeping continuity with neighboring segments.`
              : ` This batch covers the slice [${batchStart}s, ${batchEnd}s] (${pctStart}%-${pctEnd}% of the ${pctScaleTotal}s scene). Adapt ONLY the authored script actions/dialogue corresponding to this slice window; do NOT compress the whole scene into one batch.`) +
            (previousBatchEnding
              ? ' Continue visually and narratively from previousBatchEnding.'
              : '') +
            (singleSegmentInfo || batchTargets.some((target) => target.characters !== undefined)
              ? ' Respect each target characters list strictly: only assign characters listed for that segment (plus minor unnamed extras explicitly acting in that slice) to shot subjectIds and visual descriptions; if a target has characters:[], do NOT place off-screen main cast characters in its shots.'
              : '') +
            ' The batch output timeline starts at zero and concatenates these targets in order. Keep character identity, costumes, props and continuation states coherent. Use human character display names in prose descriptions and dialogue; use internal character IDs only in typed reference fields. Never embed script-character IDs or UUIDs in human-facing prose.';

          const batchContext = {
            ...state.context,
            coreContext: { ...state.context.coreContext, targetDuration: batchDuration },
          };
          const MAX_BATCH_RETRIES = 2;
          const retryDelayMs = this.deps.batchRetryDelayMs ?? 2_000;
          const isNonRetryable = (err: unknown): boolean => {
            if (token.controller.signal.aborted) return true;
            if (!(err instanceof HairuiboError)) return false;
            return (
              err.code === PROMPT_ERROR_CODES.PROMPT_STALE_SESSION ||
              err.code === PROMPT_ERROR_CODES.PROMPT_PROVIDER_AUTH_REJECTED ||
              err.code === PROMPT_ERROR_CODES.PROMPT_PROVIDER_QUOTA_EXCEEDED ||
              err.code === PROMPT_ERROR_CODES.PROMPT_CREDENTIAL_UNAVAILABLE ||
              err.code === PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE
            );
          };

          let batchDirector!: Awaited<ReturnType<typeof generateWorkspaceDirector>>;
          for (let attempt = 0; ; attempt += 1) {
            try {
              const currentAdapter = selectedAdapter;
              const batchAdapter = {
                ...currentAdapter,
                generate: (modelRequest: Parameters<typeof currentAdapter.generate>[0]) =>
                  currentAdapter.generate(
                    modelRequest.metadata?.['stage'] === 'semantic_envelope'
                      ? modelRequest
                      : {
                          ...modelRequest,
                          prompt: modelRequest.prompt + hostLayoutSuffix,
                        },
                  ),
              };
              batchDirector = await generateWorkspaceDirector(batchContext, batchAdapter, {
                signal: token.controller.signal,
                skipCharacterSheetImages: state.input.kind === 'SCRIPT',
                onIgnoredKnowledgeSelections: (count) =>
                  say(
                    'info',
                    `模型在方案里选择了 ${count} 个导演引擎没有提供的知识选项（多为资料库条目编号），已忽略，不影响方案校验`,
                  ),
              });
              this.fresh(token, state);
              try {
                const mapped = mapClipsToPortfolioTargets(
                  batchTargets,
                  batchDirector.planning.directorIR.legacy.segments,
                );
                const sanitizedPlanning = await sanitizeBatchDirectorSubjects(
                  batchDirector.planning,
                  mapped.targets,
                  state.context.coreContext.characters,
                );
                batchDirector = { ...batchDirector, planning: sanitizedPlanning };
                batchPlannings.push(sanitizedPlanning);
                batchMappedGroups.push(mapped.targets);
              } catch (mapErr) {
                throw new HairuiboError(
                  PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
                  mapErr instanceof Error ? mapErr.message : '本批片段时长规划未对齐，请重试。',
                );
              }
              break;
            } catch (batchError) {
              if (attempt >= MAX_BATCH_RETRIES || isNonRetryable(batchError)) {
                throw batchError;
              }
              say(
                'info',
                `第 ${batchIndex + 1}/${batches.length} 批未完成，保留已完成的前 ${batchIndex} 批，正在自动重建连接并重试（第 ${attempt + 1}/${MAX_BATCH_RETRIES} 次）…`,
              );
              if (retryDelayMs > 0) {
                await new Promise<void>((resolve, reject) => {
                  if (token.controller.signal.aborted) {
                    reject(
                      new HairuiboError(
                        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
                        'Prompt request was cancelled.',
                      ),
                    );
                    return;
                  }
                  const onAbort = (): void => {
                    clearTimeout(waitTimer);
                    reject(
                      new HairuiboError(
                        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
                        'Prompt request was cancelled.',
                      ),
                    );
                  };
                  const waitTimer = setTimeout(() => {
                    token.controller.signal.removeEventListener('abort', onAbort);
                    resolve();
                  }, retryDelayMs);
                  token.controller.signal.addEventListener('abort', onAbort, { once: true });
                });
              }
              this.fresh(token, state);
              selectedAdapter.dispose?.();
              adapter = undefined;
              selectedAdapter = await planner(
                request.planningModelProfileId,
                token.controller.signal,
                (event) => this.calls.add(id, event),
                request.antigravityModelId,
              );
              adapter = selectedAdapter;
              this.fresh(token, state);
            }
          }

          const lastClip = batchDirector.planning.directorIR.legacy.segments.at(-1);
          if (lastClip) {
            const nameBySubjectId = new Map(
              batchDirector.planning.directorIR.legacy.subjects.map((subject) => [
                subject.id,
                subject.identity.name,
              ]),
            );
            const rawEnding = [
              lastClip.narrativePurpose,
              ...(lastClip.shots.at(-1)?.actions.events.map((evt) => evt.description) ?? []),
            ]
              .filter(Boolean)
              .join('；');
            previousBatchEnding = rawEnding
              .replace(/\{\{subject:([^{}]+)\}\}/g, (_match, subjectId: string) =>
                nameBySubjectId.get(subjectId) ?? '',
              )
              .replace(/\{\{[^{}]+\}\}/g, '')
              .trim()
              .slice(-200);
          }

          if (shouldStreamToPortfolio) {
            try {
              const mergedSoFar = await mergeBatchedDirectorPlans(batchPlannings, directorContext, {
                forceBatchNumbering: batches.length > 1,
              });
              state.director = buildDirectorPayload(mergedSoFar);
              let newCompiledCount = 0;
              for (const segment of mergedSoFar.planning.directorIR.legacy.segments) {
                for (const shot of segment.shots) {
                  if (streamedVersionByShot.has(shot.id)) continue;
                  this.fresh(token, state);
                  const compiled = await compileWorkspaceModel({
                    director: state.director,
                    selection: state.configuration,
                    history: state.history,
                    createdAt: new Date().toISOString(),
                    shotId: shot.id,
                    ...(streamingExecutionTarget
                      ? {
                          adapterOptions: {
                            targetCapabilityOverride: {
                              profile: streamingExecutionTarget.profile,
                              source:
                                streamingExecutionTarget.source === 'bundled_default'
                                  ? 'host_override'
                                  : streamingExecutionTarget.source,
                            },
                          },
                        }
                      : {}),
                  });
                  const compiledOrigin = compiled.history.origins[compiled.version.id];
                  if (compiledOrigin) {
                    compiled.history.origins[compiled.version.id] = {
                      ...compiledOrigin,
                      ...(state.director.plannedSegments
                        ? { plannedSegments: structuredClone(state.director.plannedSegments) }
                        : {}),
                      ...(state.director.portfolioFill
                        ? { portfolioFill: structuredClone(state.director.portfolioFill) }
                        : {}),
                    };
                  }
                  state.history = compiled.history;
                  streamedVersionByShot.set(shot.id, compiled.version.id);
                  newCompiledCount += 1;
                }
              }
              this.fresh(token, state);
              const saved = await this.deps.repository.save(
                request.projectId,
                state,
                persistedRevision,
                () => this.fresh(token, state),
              );
              persistedRevision = saved.revision;
              finalRevision = persistedRevision;
              this.view = { revision: saved.revision, state: structuredClone(state) };
              const orderedVersionIds = mergedSoFar.planning.directorIR.legacy.segments
                .flatMap((segment) => segment.shots.map((shot) => streamedVersionByShot.get(shot.id)))
                .filter((versionId): versionId is string => Boolean(versionId));
              await this.deps.fillPortfolioBatch!({
                projectId: request.projectId,
                workId: state.selection.storyId!,
                actOrEpisodeId: portfolioFillUnitId!,
                resultId: runResultId,
                versionIds: orderedVersionIds,
              });
              streamedFinalBatch = batchIndex === batches.length - 1;
              say(
                'ok',
                batches.length > 1
                  ? `第 ${batchIndex + 1}/${batches.length} 批已实时编译并入库作品集（累计 ${state.director.plannedSegments?.length ?? 0}/${allTargets.length} 段，本批新增 ${newCompiledCount} 条提示词）`
                  : `提示词已实时编译并入库作品集（共 ${newCompiledCount} 条提示词）`,
              );
            } catch (streamErr) {
              if (
                token.controller.signal.aborted ||
                (streamErr instanceof HairuiboError &&
                  streamErr.code === PROMPT_ERROR_CODES.PROMPT_STALE_SESSION)
              ) {
                throw streamErr;
              }
              streamedFinalBatch = false;
              say(
                'info',
                `第 ${batchIndex + 1}/${batches.length} 批实时入库作品集未完成（${
                  streamErr instanceof Error ? streamErr.message : '稍后将重试'
                }），继续生成后续批次`,
              );
            }
          }
        }

        if (!streamedFinalBatch) {
          const merged = await mergeBatchedDirectorPlans(batchPlannings, directorContext, {
            forceBatchNumbering: batches.length > 1,
          });
          state.director = buildDirectorPayload(merged);
        }
        portfolioStreamed = streamedFinalBatch;
      } else {
        if (state.controls.smartSegmentation === true) {
          step = '规划总时长与分段';
          const explicit = state.controls.targetDuration;
          say(
            'info',
            `智能分段已开启：请 API 模型按内容决定总时长和分段${
              explicit !== undefined
                ? `（你设定的目标时长 ${explicit} 秒优先）`
                : '（简介里写明的时长会被采用）'
            }`,
          );
          const entityCatalog = this.loadSegmentationEntityCatalog(state);
          const plan = await planSegmentation(adapter, {
            creationText: state.context.coreContext.creationText,
            ...(state.configuration.creativeProfile ? { creativeProfile: state.configuration.creativeProfile } : {}),
            ...(explicit !== undefined ? { explicitSeconds: explicit } : {}),
            maxSegmentSeconds,
            ...(entityCatalog ? { entityCatalog } : {}),
            signal: token.controller.signal,
          });
          this.fresh(token, state);
          say(
            'ok',
            `API 规划完成：总时长 ${plan.totalSeconds} 秒，共 ${plan.segments.length} 段（${plan.segments
              .map((item) => item.seconds)
              .join(' / ')} 秒）${plan.requestedByUser ? '，采用了简介里写明的时长' : ''}${
              state.configuration.professionalLevel === 'precision'
                ? '；精准档位的分段由程序按容量固定，不按叙事节奏'
                : ''
            }`,
          );
          // the Core plans `targetDuration ?? 10`: the plan's total is the model's (or the user's own)
          state.context = {
            ...state.context,
            coreContext: { ...state.context.coreContext, targetDuration: plan.totalSeconds },
          };
          segmentation = {
            plan,
            basis: explicit !== undefined ? 'user_target' : 'model',
            maxSegmentSeconds,
            skill: state.configuration.professionalLevel,
          };
        }
        step = '生成提示词方案与方案校验';
        if (state.context.coreContext.targetDuration !== undefined)
          say('info', `导演目标总时长：${state.context.coreContext.targetDuration} 秒`);
        say('info', '开始导演规划：导演引擎会依次调用规划模型，每一步见下方');
        state.director = await generateWorkspaceDirector(state.context, adapter, {
          signal: token.controller.signal,
          skipCharacterSheetImages: state.input.kind === 'SCRIPT',
          ...(segmentation ? { segmentation } : {}),
          onIgnoredKnowledgeSelections: (count) =>
            say(
              'info',
              `模型在方案里选择了 ${count} 个导演引擎没有提供的知识选项（多为资料库条目编号），已忽略，不影响方案校验`,
            ),
        });
        state.director.resultId = randomUUID();
      }
      step = '核对来源与发布规划';
      this.fresh(token, state);
      if (!state.director) return this.missing();
      const planned = state.director.planning.directorIR.legacy.segments;
      const seconds = Math.round(planned.reduce((sum, item) => sum + item.durationSeconds, 0));
      say('ok', `导演规划完成：共 ${planned.length} 个片段，计划总时长 ${seconds} 秒`);
      const view = this.publish(token, state, finalRevision);
      this.calls.finish(id, 'done');
      return portfolioStreamed ? { ...view, portfolioStreamed: true } : view;
    } catch (error) {
      const cancelled = token.controller.signal.aborted;
      const reason =
        error instanceof HairuiboError
          ? error.code === PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED
            ? error.message
            : error.code
          : '步骤执行失败';
      say(
        cancelled ? 'info' : 'error',
        cancelled ? '生成已取消或被新的操作取代' : `导演规划没有完成：${step}；${reason}`,
      );
      this.calls.finish(id, cancelled ? 'cancelled' : 'failed');
      throw error;
    } finally {
      releaseWakeLock?.();
      adapter?.dispose?.();
    }
  }
  /** The call log of one generation, for the result page's progress box. */
  callLog(request: PromptCallLogRequest): PromptCallLogView {
    this.deps.guard.begin(request, false);
    return this.calls.read(request.logRequestId);
  }
  async planCoverage(
    request: PromptPlanCoverageRequest,
    planning = this.deps.planning,
  ): Promise<PromptPlanCoverageResponse> {
    if (request.draft.configuration.creativeProfile === 'SHORT_DRAMA') {
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
        '仅电影台作品支持多机位拆表规划（Coverage），短剧台固定为线性分段。',
      );
    }
    const token = this.deps.guard.begin(request, true);
    let adapter: Awaited<ReturnType<PromptWorkspaceDependencies['planning']>> | undefined;
    try {
      await this.ensure(token, false);
      const state = await this.build(token, request.draft);
      if (!state.context) return this.missing();
      const dpRow = state.selection.sceneId
        ? (this.deps.readers.sceneDpLock?.(state.selection.sceneId, state.projectId) ?? null)
        : null;
      const dpLock = dpRow?.enabled
        ? {
            enabled: dpRow.enabled,
            keyLightDirection: dpRow.keyLightDirection,
            contrastRatio: dpRow.contrastRatio,
            colorTempKelvin: dpRow.colorTempKelvin,
            lutPresetId: dpRow.lutPresetId,
            colorPaletteNotes: dpRow.colorPaletteNotes,
            defaultFocalMm: dpRow.defaultFocalMm,
            dofStyle: dpRow.dofStyle,
            aspectRatio: dpRow.aspectRatio,
            axisRuleNote: dpRow.axisRuleNote,
          }
        : undefined;
      const blockingCameraSetups =
        dpRow?.blockingPresetId && this.deps.blockingCameraHints
          ? this.deps.blockingCameraHints(state.projectId, dpRow.blockingPresetId)
          : undefined;
      const entityCatalog = this.loadSegmentationEntityCatalog(state);
      const sceneTarget = this.resolveSceneTargetDuration(state);
      const explicitSeconds =
        sceneTarget ??
        (typeof state.controls.targetDuration === 'number' &&
        Number.isFinite(state.controls.targetDuration) &&
        state.controls.targetDuration >= 5
          ? Math.round(state.controls.targetDuration * 10) / 10
          : undefined);
      adapter = await planning(
        request.planningModelProfileId,
        token.controller.signal,
        undefined,
        request.antigravityModelId,
      );
      this.fresh(token, state);
      const plan = await planCoverageSheet(adapter, {
        creationText: state.context.coreContext.creationText,
        targetModel: state.configuration.targetModel,
        generationMode: state.configuration.generationMode,
        creativeProfile: 'MOVIE',
        ...(request.maxSegmentSeconds !== undefined
          ? { maxSegmentSeconds: request.maxSegmentSeconds }
          : state.controls.maxSegmentSeconds !== undefined
            ? { maxSegmentSeconds: state.controls.maxSegmentSeconds }
            : {}),
        ...(explicitSeconds !== undefined ? { explicitSeconds } : {}),
        ...(dpLock ? { dpLock } : {}),
        ...(blockingCameraSetups?.length ? { blockingCameraSetups } : {}),
        ...(entityCatalog ? { entityCatalog } : {}),
        signal: token.controller.signal,
      });
      this.fresh(token, state);
      const actOrEpisodeId =
        state.input.kind === 'SCRIPT'
          ? (state.input.portfolioUnit?.id ?? state.selection.sceneId)
          : undefined;
      const appliedPortfolio =
        request.applyToPortfolio &&
        this.deps.applyCoverageSheet &&
        state.selection.storyId &&
        actOrEpisodeId
          ? await this.deps.applyCoverageSheet({
              projectId: state.projectId,
              workId: state.selection.storyId,
              actOrEpisodeId,
              maxSegmentSeconds: plan.maxSetupSeconds,
              beats: plan.beats,
            })
          : undefined;
      return {
        totalSeconds: plan.totalSeconds,
        maxSetupSeconds: plan.maxSetupSeconds,
        beats: plan.beats.map((beat) => ({
          ...(beat.sourceBeatId ? { sourceBeatId: beat.sourceBeatId } : {}),
          durationSeconds: beat.durationSeconds,
          reason: beat.reason,
          ...(beat.characters ? { characters: [...beat.characters] } : {}),
          ...(beat.scenes ? { scenes: [...beat.scenes] } : {}),
          ...(beat.props ? { props: [...beat.props] } : {}),
          setups: beat.setups.map((setup) => ({
            label: setup.label,
            coverageRole: setup.coverageRole,
            ...(setup.cameraSlot ? { cameraSlot: setup.cameraSlot } : {}),
            ...(setup.blockingCameraSetupId
              ? { blockingCameraSetupId: setup.blockingCameraSetupId }
              : {}),
            ...(setup.lensMm !== undefined ? { lensMm: setup.lensMm } : {}),
            ...(setup.axisSide ? { axisSide: setup.axisSide } : {}),
            ...(setup.targetCharacterNames
              ? { targetCharacterNames: [...setup.targetCharacterNames] }
              : {}),
            coverageStartOffsetSec: setup.coverageStartOffsetSec,
            coverageDurationSec: setup.coverageDurationSec,
            ...(setup.notes ? { notes: setup.notes } : {}),
          })),
        })),
        ...(appliedPortfolio ? { appliedPortfolio } : {}),
      };
    } finally {
      adapter?.dispose?.();
    }
  }
  async compile(request: PromptCompileRequest): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, true);
    await this.ensure(token);
    const state = this.snapshot().state;
    this.fresh(token, state);
    if (!state.director) return this.missing();
    const planned = state.director.context.configuration;
    if (
      JSON.stringify(resolvePromptOutputLanguages(planned.outputLanguages)) !==
      JSON.stringify(resolvePromptOutputLanguages(request.configuration.outputLanguages))
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
        '输出语言设置仅对下一次生成生效，请重新生成导演规划；已有版本保持原文。',
      );
    if (
      ['creativeProfile', 'professionalLevel', 'tokenMode'].some(
        (field) =>
          planned[field as keyof typeof planned] !==
          request.configuration[field as keyof typeof planned],
      )
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Changed creative controls require fresh director planning.',
      );
    const target = request.targetModelProfileId
      ? await this.deps.execution(
          request.targetModelProfileId,
          request.configuration.targetModel,
          request.configuration.modelVersion,
        )
      : null;
    this.fresh(token, state);
    const result = await compileWorkspaceModel({
      director: state.director,
      selection: request.configuration,
      history: state.history,
      createdAt: new Date().toISOString(),
      ...(request.shotId !== undefined ? { shotId: request.shotId } : {}),
      ...(target
        ? {
            adapterOptions: {
              targetCapabilityOverride: {
                profile: target.profile,
                source: target.source === 'bundled_default' ? 'host_override' : target.source,
              },
            },
          }
        : {}),
    });
    const compiledOrigin = result.history.origins[result.version.id];
    if (compiledOrigin) {
      result.history.origins[result.version.id] = {
        ...compiledOrigin,
        ...(state.director.plannedSegments
          ? { plannedSegments: structuredClone(state.director.plannedSegments) }
          : {}),
        ...(state.director.portfolioFill
          ? { portfolioFill: structuredClone(state.director.portfolioFill) }
          : {}),
      };
    }
    state.configuration = structuredClone(request.configuration);
    if (state.context) state.context.configuration = structuredClone(request.configuration);
    state.history = result.history;
    this.fresh(token, state);
    return this.publish(token, state);
  }
  async save(request: PromptRequestScope): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, true);
    await this.ensure(token);
    const state = this.snapshot().state;
    this.fresh(token, state);
    const saved = await this.deps.repository.save(request.projectId, state, request.revision, () =>
      this.fresh(token, state),
    );
    this.deps.guard.check(token);
    this.view = { revision: saved.revision, state: saved.state };
    return this.snapshot();
  }
  async active(request: PromptVersionRequest): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, true);
    await this.ensure(token);
    const state = this.snapshot().state;
    this.fresh(token, state);
    state.history = await activateWorkspacePromptVersion(state.history, request.versionId);
    this.fresh(token, state);
    return this.publish(token, state);
  }
  async edit(request: PromptEditRequest): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, true);
    await this.ensure(token);
    const state = this.snapshot().state;
    this.fresh(token, state);
    state.history = await editWorkspacePromptVersion(
      state.history,
      request.versionId,
      request.text,
      new Date().toISOString(),
    );
    this.fresh(token, state);
    return this.publish(token, state);
  }
  /** 清除: keep only the given versions (of their platform); the rest are deleted and the kept ones renumbered from 1. */
  async clearVersions(request: PromptClearVersionsRequest): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, true);
    await this.ensure(token);
    const state = this.snapshot().state;
    this.fresh(token, state);
    // versions something refers to stay: a Portfolio prompt binding, an execution package of this workspace
    const referenced = new Set<string>([
      ...(this.deps.referencedVersionIds?.(request.projectId) ?? []),
      ...state.executionPackages.map((item) => item.promptVersion.id),
    ]);
    const cleared = await keepOnlyWorkspacePromptVersions(
      state.history,
      request.keepVersionIds,
      referenced,
    );
    state.history = cleared.history;
    this.fresh(token, state);
    // the persisted history is immutable, so the Main process itself writes the compaction (a normal save refuses it)
    const saved = await this.deps.repository.save(
      request.projectId,
      state,
      request.revision,
      () => this.fresh(token, state),
      { compactHistory: true },
    );
    this.deps.guard.check(token);
    this.view = { revision: saved.revision, state: saved.state };
    return this.snapshot();
  }
  async stale(request: PromptRequestScope): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, true);
    await this.ensure(token);
    const state = this.snapshot().state;
    if (!state.context) return this.publish(token, state);
    const draft = this.draft(state);
    const current = await this.build(token, draft);
    return this.publish(token, current);
  }
  async execution(request: PromptExecutionRequest): Promise<PromptWorkspaceView> {
    const token = this.deps.guard.begin(request, true);
    await this.ensure(token);
    const state = this.snapshot().state;
    this.fresh(token, state);
    const version = state.history.core.versions.find((item) => item.id === request.versionId);
    if (!version) return this.missing();
    const modelVersion = version.legacyVersion.target.targetModelVersion;
    if (!modelVersion) return this.missing();
    const target = await this.deps.execution(request.modelProfileId, version.modelId, modelVersion);
    this.fresh(token, state);
    const limit = target.profile.maxSingleClipDurationSeconds;
    if (limit === null)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
        'Target duration capability is unknown.',
      );
    const generationMode = version.legacyVersion.target.generationMode;
    const effectiveLimit =
      version.modelId === 'veo_3_1'
        ? Math.min(limit, 8)
        : version.modelId === 'google_omni_flash_1_2' && generationMode === 'fl2v'
          ? Math.min(limit, 10)
          : limit;
    const handoff = await createWorkspaceExecutionHandoff(
      version,
      effectiveLimit,
      state.history.origins[version.id]?.generationPlanning,
    );
    const segmentId = request.segmentId ?? handoff.plan.segments[0]?.id;
    if (!segmentId) return this.missing();
    const pkg = await buildWorkspaceExecutionPackage({
      history: state.history,
      projectId: request.projectId,
      versionId: version.id,
      handoff,
      segmentId,
      profile: target.profile,
      definition: target.definition,
      capabilitySource: target.source,
      generatedAt: new Date().toISOString(),
      ...(state.context?.assetContext ? { assetContext: state.context.assetContext } : {}),
    });
    const resolved = target.resolver.resolveForProvider(pkg, target.providerId);
    if (resolved.status !== 'compatible')
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
        'Provider capability is not compatible with execution.',
      );
    state.executionPackages.push(pkg);
    this.fresh(token, state);
    return this.publish(token, state);
  }
  async provider(
    request: PromptProviderRequest,
  ): Promise<ReturnType<WorkspaceProviderResolver['resolveForProvider']>> {
    const token = this.deps.guard.begin(request, false);
    await this.ensure(token);
    const pkg = this.snapshot().state.executionPackages.find(
      (item) => item.id === request.packageId,
    );
    if (!pkg) return this.missing();
    const target = await this.deps.execution(
      request.modelProfileId,
      pkg.targetModel,
      pkg.modelVersion,
    );
    this.deps.guard.check(token);
    return target.resolver.resolveForProvider(pkg, target.providerId);
  }
  cancel(request: PromptRequestScope & { cancelledRequestId: string }): { cancelled: boolean } {
    this.deps.guard.begin(request, false);
    return { cancelled: this.deps.guard.cancel(request.cancelledRequestId) };
  }
  dispose(): void {
    this.calls.clear();
    this.deps.guard.dispose();
    this.view = null;
  }
  private async ensure(token: PromptOperationToken, requireRevision = true): Promise<void> {
    const latest = (): PromptWorkspaceView | null => this.view;
    if (!latest() || !requireRevision) {
      const saved = await this.deps.repository.load(token.scope.projectId);
      this.deps.guard.check(token);
      if (saved && saved.revision > (latest()?.revision ?? -1)) {
        this.rebaseLegacyFingerprint(saved.state);
        this.view = { revision: saved.revision, state: saved.state };
      }
      if (!latest()) {
        const state = await initialPromptWorkspace(token.scope.projectId);
        this.deps.guard.check(token);
        this.view ??= { revision: 0, state };
      }
    }
    const view = latest() ?? this.missing();
    if (requireRevision && token.scope.revision !== view.revision)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
        'Workspace revision changed.',
      );
  }
  private async build(
    token: PromptOperationToken,
    draft: PromptWorkspaceDraft,
  ): Promise<PromptWorkspaceState> {
    this.deps.guard.check(token);
    return buildWorkspaceDraft(this.snapshot().state, draft, this.deps, (state) =>
      this.fresh(token, state),
    );
  }
  /**
   * A workspace saved by a build that counted the project's `lastOpenedAt` in the source fingerprint (it changed on
   * every app open, so after a restart the saved plan was "out of date" and its shots could not be compiled). If the
   * saved fingerprint is exactly that old fingerprint of the facts as they were when it was saved (the project then had
   * the open time its saved provenance remembers), nothing authored changed: it is re-stated in the current form.
   * Anything else keeps its saved fingerprint and is judged as before.
   */
  private rebaseLegacyFingerprint(state: PromptWorkspaceState): void {
    if (!state.sourceFactsFingerprint) return;
    try {
      const portfolioShotId = state.input.kind === 'SCRIPT' ? state.input.portfolioShotId : undefined;
      const facts = portfolioShotId
        ? readPromptFactsSync(state.projectId, state.selection, this.deps.readers, { portfolioShotId })
        : readPromptFactsSync(state.projectId, state.selection, this.deps.readers);
      const current = createPromptSourceFingerprint(facts, state.input, state.controls);
      if (current === state.sourceFactsFingerprint) return;
      const opened = state.context?.sourceProvenance.find(
        (item) => item.owner === 'Project',
      )?.revision;
      if (typeof opened !== 'string') return;
      const then = structuredClone(facts);
      (then.project.value as { lastOpenedAt?: string | null }).lastOpenedAt = opened;
      if (
        createLegacyPromptSourceFingerprint(then, state.input, state.controls) ===
        state.sourceFactsFingerprint
      )
        state.sourceFactsFingerprint = current;
    } catch {
      /* unreadable facts: the saved fingerprint stays and is judged as before */
    }
  }
  private fresh(token: PromptOperationToken, state: PromptWorkspaceState): void {
    this.deps.guard.check(token);
    if (!state.sourceFactsFingerprint) return;
    const portfolioShotId = state.input.kind === 'SCRIPT' ? state.input.portfolioShotId : undefined;
    const facts = portfolioShotId
      ? readPromptFactsSync(state.projectId, state.selection, this.deps.readers, { portfolioShotId })
      : readPromptFactsSync(state.projectId, state.selection, this.deps.readers);
    if (
      createPromptSourceFingerprint(facts, state.input, state.controls) !==
      state.sourceFactsFingerprint
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
        'Prompt source facts changed during the request.',
      );
  }
  private publish(
    token: PromptOperationToken,
    state: PromptWorkspaceState,
    revision = token.scope.revision,
  ): PromptWorkspaceView {
    this.deps.guard.check(token);
    this.view = { revision, state };
    return this.snapshot();
  }
  private snapshot(): PromptWorkspaceView {
    if (!this.view) return this.missing();
    return structuredClone(this.view);
  }
  private draft(state: PromptWorkspaceState): PromptWorkspaceDraft {
    return {
      configuration: state.configuration,
      selection: state.selection,
      input: state.input,
      controls: state.controls,
      assetSelections: state.assetSelections ?? [],
      materialPlacements: state.materialPlacements ?? [],
    };
  }
  private resolveSceneTargetDuration(state: PromptWorkspaceState): number | undefined {
    const scriptHeadingBlockId =
      state.input.kind === 'SCRIPT' ? state.input.sceneHeadingBlockId : undefined;
    if (!scriptHeadingBlockId) return undefined;
    if (
      typeof state.controls.targetDuration === 'number' &&
      Number.isFinite(state.controls.targetDuration) &&
      state.controls.targetDuration >= 5
    ) {
      return Math.round(state.controls.targetDuration * 10) / 10;
    }
    if (
      typeof state.context?.coreContext.targetDuration === 'number' &&
      Number.isFinite(state.context.coreContext.targetDuration) &&
      state.context.coreContext.targetDuration >= 5
    ) {
      return Math.round(state.context.coreContext.targetDuration * 10) / 10;
    }
    if (state.selection.scriptId) {
      try {
        const doc = this.deps.readers.script(state.selection.scriptId, state.projectId);
        const parsedDur = promptScriptScenes(doc.blocks).find(
          (item) => item.headingBlockId === scriptHeadingBlockId,
        )?.estimatedDurationSeconds;
        if (typeof parsedDur === 'number' && Number.isFinite(parsedDur) && parsedDur >= 5) {
          return Math.round(parsedDur * 10) / 10;
        }
      } catch {
        /* Optional script duration lookup. */
      }
    }
    return undefined;
  }
  private plansMatch(
    existing: readonly { durationSeconds: number }[],
    incoming: readonly { seconds: number }[],
  ): boolean {
    return (
      existing.length === incoming.length &&
      existing.every((seg, idx) => Math.abs(seg.durationSeconds - incoming[idx]!.seconds) <= 0.15)
    );
  }
  private loadSegmentationEntityCatalog(
    state: PromptWorkspaceState,
  ): SegmentationEntityCatalog | undefined {
    if (!state.selection.storyId || !this.deps.sceneMaterialCatalog) return undefined;
    const actOrEpisodeId =
      state.input.kind === 'SCRIPT'
        ? (state.input.portfolioUnit?.id ?? state.selection.sceneId)
        : undefined;
    try {
      return this.deps.sceneMaterialCatalog({
        projectId: state.projectId,
        workId: state.selection.storyId,
        ...(actOrEpisodeId ? { actOrEpisodeId } : {}),
      });
    } catch {
      return undefined;
    }
  }
  private resolveExistingPortfolioSegments(state: PromptWorkspaceState): {
    workId: string;
    actOrEpisodeId: string;
    totalDurationSeconds: number;
    segments: {
      segmentId: string;
      sourceRevision: number;
      startSeconds: number;
      durationSeconds: number;
      occupied: boolean;
      hasPrompt: boolean;
      endLabel?: string;
      adoptedPromptText?: string;
      plannedCharacters?: string[];
      plannedScenes?: string[];
      plannedProps?: string[];
    }[];
    hasOccupied: boolean;
  } | null {
    if (state.input.kind !== 'SCRIPT' || !state.selection.storyId) return null;
    const actOrEpisodeId = state.input.portfolioUnit?.id ?? state.selection.sceneId;
    if (!actOrEpisodeId) return null;
    const prod = this.deps.production?.();
    if (!prod) return null;
    const division = prod.divisions.find(
      (item) =>
        item.id === actOrEpisodeId &&
        item.workId === state.selection.storyId &&
        !item.detachedAt &&
        (item.kind === 'SCENE' || item.kind === 'EPISODE'),
    );
    if (!division) return null;
    const active = prod.segments
      .filter(
        (seg) =>
          seg.workId === state.selection.storyId &&
          seg.actOrEpisodeId === actOrEpisodeId &&
          seg.state === 'ACTIVE',
      )
      .sort((a, b) => a.order - b.order);
    if (active.length === 0) return null;
    const nodeById = new Map(prod.nodes.map((node) => [node.id, node]));
    const bindingById = new Map(prod.promptBindings.map((item) => [item.id, item]));
    const versionById = new Map(state.history.core.versions.map((item) => [item.id, item]));
    let fallbackCursor = 0;
    const segments = active.map((seg) => {
      const durationSeconds = Math.round(seg.durationSeconds * 10) / 10;
      const startSeconds = nodeById.get(seg.startNodeId)?.timeSeconds ?? fallbackCursor;
      fallbackCursor = Math.round((startSeconds + durationSeconds) * 10) / 10;
      const endLabel = nodeById.get(seg.endNodeId)?.label;
      const adoptedVersionId = seg.adoptedPromptBindingId
        ? bindingById.get(seg.adoptedPromptBindingId)?.promptVersionId
        : undefined;
      const adoptedPromptText = adoptedVersionId
        ? versionById.get(adoptedVersionId)?.prompt?.trim()
        : undefined;
      return {
        segmentId: seg.id,
        sourceRevision: seg.sourceRevision,
        startSeconds,
        durationSeconds,
        occupied: !portfolioSegmentIsEmpty(prod, seg.id),
        hasPrompt: Boolean(seg.adoptedPromptBindingId),
        ...(endLabel ? { endLabel } : {}),
        ...(adoptedPromptText ? { adoptedPromptText } : {}),
        ...(seg.plannedCharacters !== undefined ? { plannedCharacters: seg.plannedCharacters } : {}),
        ...(seg.plannedScenes !== undefined ? { plannedScenes: seg.plannedScenes } : {}),
        ...(seg.plannedProps !== undefined ? { plannedProps: seg.plannedProps } : {}),
      };
    });
    const totalDurationSeconds =
      Math.round(segments.reduce((sum, seg) => sum + seg.durationSeconds, 0) * 10) / 10;
    return {
      workId: state.selection.storyId,
      actOrEpisodeId,
      totalDurationSeconds,
      segments,
      hasOccupied: segments.some((seg) => seg.occupied),
    };
  }
  private async syncPortfolioSegments(
    state: PromptWorkspaceState,
    planItems: readonly {
      seconds: number;
      characters?: readonly string[];
      scenes?: readonly string[];
      props?: readonly string[];
    }[],
    maxSegmentSeconds: number,
    options: { overwriteExisting?: boolean; snapshotReason?: string } = {},
  ): Promise<
    | {
        changed: boolean;
        count: number;
        totalSeconds: number;
        segmentIds?: string[];
        skippedReason?: string;
      }
    | undefined
  > {
    if (
      !this.deps.syncSceneSegments ||
      state.input.kind !== 'SCRIPT' ||
      !state.selection.storyId ||
      planItems.length === 0
    ) {
      return undefined;
    }
    const targetUnitId = state.input.portfolioUnit?.id ?? state.selection.sceneId;
    if (!targetUnitId) return undefined;
    const hasEntities = planItems.some(
      (item) =>
        item.characters !== undefined || item.scenes !== undefined || item.props !== undefined,
    );
    return await this.deps.syncSceneSegments({
      projectId: state.projectId,
      workId: state.selection.storyId,
      actOrEpisodeId: targetUnitId,
      segmentDurations: planItems.map((item) => item.seconds),
      maxSegmentSeconds,
      ...(options.overwriteExisting === true ? { overwriteExisting: true } : {}),
      ...(options.snapshotReason ? { snapshotReason: options.snapshotReason } : {}),
      ...(hasEntities
        ? {
            segmentEntities: planItems.map((item) => ({
              ...(item.characters !== undefined ? { characters: [...item.characters] } : {}),
              ...(item.scenes !== undefined ? { scenes: [...item.scenes] } : {}),
              ...(item.props !== undefined ? { props: [...item.props] } : {}),
            })),
          }
        : {}),
    });
  }
  private missing(): never {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
      'Required workspace source or result is unavailable.',
    );
  }
}
