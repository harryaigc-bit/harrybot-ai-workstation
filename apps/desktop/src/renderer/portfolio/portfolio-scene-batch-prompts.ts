import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import {
  emitPortfolioPromptImported,
  PROMPT_WORKSPACE_EXTERNAL_EVENT,
} from '../prompt-workspace/prompt-handoff';
import { regeneratePortfolioSegmentInPlace } from './portfolio-segment-regenerate';
import type { PortfolioStore } from './portfolio-store';

export interface SceneBatchPromptProgress {
  readonly completed: number;
  readonly total: number;
  readonly detailText?: string;
}

export interface GenerateScenePromptsInBatchesOptions {
  readonly projectId: string;
  readonly sessionId: string;
  readonly store: PortfolioStore;
  readonly workId: string;
  readonly divisionId: string;
  readonly divisionKind: 'SCENE' | 'EPISODE';
  readonly divisionTitle: string;
  readonly workKind: 'MOVIE' | 'SHORT_DRAMA';
  readonly onRequestStarted?: (requestId: string) => void;
  readonly onProgress?: (progress: SceneBatchPromptProgress) => void;
  readonly isCancelled?: () => boolean;
}

export interface GenerateScenePromptsInBatchesResult {
  readonly completed: number;
  readonly total: number;
  readonly cancelled: boolean;
  readonly alreadyComplete?: boolean;
}

function activeDivisionSegments(store: PortfolioStore, divisionId: string): PortfolioSegment[] {
  return (store.getState().production?.state.segments ?? [])
    .filter((s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
}

function countPrompted(segments: readonly PortfolioSegment[]): number {
  return segments.filter((s) => Boolean(s.adoptedPromptBindingId)).length;
}

function isCancellationError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('cancel') ||
    msg.includes('aborted') ||
    msg.includes('取消') ||
    msg.includes('prompt_stale_session')
  );
}

export async function generateScenePromptsInBatches(
  options: GenerateScenePromptsInBatchesOptions,
): Promise<GenerateScenePromptsInBatchesResult> {
  const {
    projectId,
    sessionId,
    store,
    workId,
    divisionId,
    divisionKind,
    divisionTitle,
    workKind,
    onProgress,
    isCancelled,
  } = options;
  const segments = activeDivisionSegments(store, divisionId);
  const allActiveShots = (store.getState().production?.state.shots ?? []).filter(
    (sh) => sh.state === 'ACTIVE',
  );
  const coverageSetups = segments.flatMap((seg) =>
    allActiveShots
      .filter((sh) => sh.segmentId === seg.id)
      .sort((a, b) => a.order - b.order)
      .map((shot) => ({ segment: seg, shot })),
  );
  const isCoverageMode =
    workKind === 'MOVIE' &&
    (segments.some((s) => s.productionMode === 'COVERAGE') || coverageSetups.length > 0);
  if (isCoverageMode && coverageSetups.length > 0) {
    const totalSetups = coverageSetups.length;
    const initialSetupCompleted = coverageSetups.filter(({ shot }) =>
      Boolean(shot.adoptedShotPromptBindingId),
    ).length;
    const unfilledSetups = coverageSetups.filter(
      ({ shot }) => !shot.adoptedShotPromptBindingId,
    );
    if (unfilledSetups.length === 0) {
      return {
        completed: initialSetupCompleted,
        total: totalSetups,
        cancelled: false,
        alreadyComplete: true,
      };
    }
    let completed = initialSetupCompleted;
    onProgress?.({ completed, total: totalSetups });
    const setupsByBeat = new Map<string, typeof unfilledSetups>();
    for (const setup of unfilledSetups) {
      const beat = setupsByBeat.get(setup.segment.id) ?? [];
      beat.push(setup);
      setupsByBeat.set(setup.segment.id, beat);
    }
    for (const setups of setupsByBeat.values()) {
      const pendingBindings: { segmentId: string; shotId: string; promptVersionId: string }[] = [];
      try {
        for (const { segment, shot } of setups) {
          if (isCancelled?.()) break;
          onProgress?.({
            completed,
            total: totalSetups,
            detailText: '节拍' + String(segment.order + 1).padStart(2, '0') + ' · ' + shot.label,
          });
          const regenRes = await regeneratePortfolioSegmentInPlace({
            project: { projectId, sessionId },
            store,
            workId,
            divisionId,
            divisionKind,
            divisionTitle,
            segment,
            portfolioShotId: shot.shotId,
            skipAutoAdopt: true,
          });
          const promptVersionId = regenRes.versionIds.at(-1);
          if (!promptVersionId) throw new Error('未能为机位「' + shot.label + '」编译出可用提示词版本。');
          pendingBindings.push({ segmentId: segment.id, shotId: shot.shotId, promptVersionId });
        }
      } catch (error) {
        if (!isCancellationError(error)) throw error;
      } finally {
        if (pendingBindings.length) {
          const ok = await store.mutate({
            action: 'adopt-shot-prompts-batch',
            workId,
            actOrEpisodeId: divisionId,
            bindings: pendingBindings,
            confirmReplace: true,
          });
          if (!ok) throw new Error(store.getState().error ?? '采纳当前节拍提示词失败。');
          completed += pendingBindings.length;
          onProgress?.({ completed, total: totalSetups });
        }
      }
      if (pendingBindings.length < setups.length || isCancelled?.()) {
        return { completed, total: totalSetups, cancelled: true };
      }
    }
    await store.refreshStructure();
    try {
      window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
      emitPortfolioPromptImported({
        projectId,
        workId,
        divisionId,
        ...(divisionTitle ? { divisionTitle } : {}),
        segmentCount: unfilledSetups.length,
      });
    } catch {
      /* ignore event errors in tests */
    }
    return {
      completed,
      total: totalSetups,
      cancelled: Boolean(isCancelled?.()),
    };
  }

  const total = segments.length;
  if (total === 0) {
    return { completed: 0, total: 0, cancelled: false, alreadyComplete: true };
  }
  const initialCompleted = countPrompted(segments);
  const unfilled = segments.filter((s) => !s.adoptedPromptBindingId);
  if (unfilled.length === 0) {
    return { completed: initialCompleted, total, cancelled: false, alreadyComplete: true };
  }
  onProgress?.({ completed: initialCompleted, total });

  // Lock existing timeline slots 1:1 (never trigger unconstrained whole-scene re-segmentation when segments exist).
  let completed = initialCompleted;
  for (const seg of unfilled) {
    if (isCancelled?.()) {
      return { completed, total, cancelled: true };
    }
    onProgress?.({
      completed,
      total,
      detailText: `正在生成第 ${seg.order + 1}/${total} 镜画面提示词…`,
    });
    try {
      await regeneratePortfolioSegmentInPlace({
        project: { projectId, sessionId },
        store,
        workId,
        divisionId,
        divisionKind,
        divisionTitle,
        segment: seg,
      });
    } catch (err) {
      if (isCancelled?.() || isCancellationError(err)) {
        await store.refreshStructure();
        const latest = activeDivisionSegments(store, divisionId);
        return {
          completed: countPrompted(latest),
          total: latest.length || total,
          cancelled: true,
        };
      }
      throw err;
    }
    completed += 1;
    onProgress?.({ completed, total });
  }

  await store.refreshStructure();
  const finalSegs = activeDivisionSegments(store, divisionId);
  const finalCompleted = countPrompted(finalSegs);
  onProgress?.({ completed: finalCompleted, total: finalSegs.length || total });
  try {
    window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
    emitPortfolioPromptImported({
      projectId,
      workId,
      divisionId,
      ...(divisionTitle ? { divisionTitle } : {}),
      segmentCount: unfilled.length,
    });
  } catch {
    /* ignore event errors in tests */
  }
  return {
    completed: finalCompleted,
    total: finalSegs.length || total,
    cancelled: Boolean(isCancelled?.()),
  };
}
