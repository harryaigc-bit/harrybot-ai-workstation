import type { PortfolioLoadView, PromptWorkspaceDraft, PromptWorkspaceView } from '@hairuibo/ipc-contracts';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import { promptScriptScenes } from '@hairuibo/prompt-domain';
import { ANTIGRAVITY_PLANNING_MODEL_ID } from '../../shared/prompt-planning';
import {
  emitPortfolioPromptImported,
  PROMPT_WORKSPACE_EXTERNAL_EVENT,
} from '../prompt-workspace/prompt-handoff';
import { resolvePortfolioPlanningModelId } from '../prompt-workspace/scene-auto-segment';
import { matchScriptSceneToPortfolioUnit } from '../prompt-workspace/script-scene-match';
import { readAntigravityPlanningModel } from '../settings/settings-preferences';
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
    msg.includes('PROMPT_STALE_SESSION'.toLowerCase())
  );
}

async function resolveMatchedScriptScene(
  projectId: string,
  workId: string,
  divisionId: string,
  store: PortfolioStore,
): Promise<{ scriptId: string; headingBlockId: string } | null> {
  const api = window.hairuiboAPI;
  if (typeof api.listScriptDocuments !== 'function' || typeof api.getScriptDocument !== 'function') {
    return null;
  }
  const uiState = store.getState();
  const fakePortfolio: PortfolioLoadView = {
    production: uiState.production,
    sources: uiState.sources ?? {
      works: [],
      divisions: [],
      characters: [],
      assets: [],
      promptHistory: null,
    },
  };
  try {
    const docsRes = await api.listScriptDocuments({ projectId, storyId: workId });
    const docs = docsRes.records
      .filter((d) => d.projectId === projectId && d.storyId === workId && d.status === 'ACTIVE')
      .sort((a, b) => (a.documentType === b.documentType ? 0 : a.documentType === 'MAIN' ? -1 : 1));
    for (const doc of docs) {
      const full = await api.getScriptDocument({ projectId, documentId: doc.id });
      const matched = promptScriptScenes(full.blocks).find(
        (sc) =>
          sc.sceneId === divisionId ||
          matchScriptSceneToPortfolioUnit(sc, workId, fakePortfolio)?.id === divisionId,
      );
      if (matched) {
        return { scriptId: doc.id, headingBlockId: matched.headingBlockId };
      }
    }
  } catch {
    return null;
  }
  return null;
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
    onRequestStarted,
    onProgress,
    isCancelled,
  } = options;
  const segments = activeDivisionSegments(store, divisionId);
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

  const api = window.hairuiboAPI;
  const matchedScript = await resolveMatchedScriptScene(projectId, workId, divisionId, store);

  if (matchedScript && typeof api.promptWorkspace?.GENERATE === 'function') {
    const [workspaceView, modelOptions] = await Promise.all([
      api.promptWorkspace.LOAD({
        projectId,
        sessionId,
        revision: 0,
        requestId: crypto.randomUUID(),
      }),
      api.promptWorkspace.MODEL_OPTIONS({
        projectId,
        sessionId,
        revision: 0,
        requestId: crypto.randomUUID(),
      }),
    ]);
    const planningModelId = resolvePortfolioPlanningModelId(modelOptions);
    if (!planningModelId) {
      throw new Error('请先在「设置 → 能力渠道 → AI 助手 / 作品集」中配置并启用可用的规划渠道。');
    }

    const base = workspaceView.state;
    const selection = {
      ...base.selection,
      storyId: workId,
      scriptId: matchedScript.scriptId,
      ...(divisionKind === 'SCENE' ? { sceneId: divisionId } : {}),
    };
    delete selection.locationId;
    delete selection.anchorIds;
    delete selection.blockingPresetIds;

    const controls = {
      ...base.controls,
      autoImportPortfolio: true,
      resumeFromBreakpoint: true,
      maxSegmentSeconds: Math.min(30, Math.max(5, ...segments.map((s) => Math.ceil(s.durationSeconds)))),
    };
    delete controls.segmentPlan;
    delete controls.smartSegmentation;
    delete controls.overwriteExistingSegments;
    delete controls.targetDuration;

    const draft: PromptWorkspaceDraft = {
      configuration: {
        ...base.configuration,
        ...(base.configuration.creativeProfile ? {} : { creativeProfile: workKind }),
      },
      selection,
      controls,
      assetSelections: base.assetSelections ?? [],
      materialPlacements: base.materialPlacements ?? [],
      input: {
        kind: 'SCRIPT',
        sceneHeadingBlockId: matchedScript.headingBlockId,
        portfolioUnit: { id: divisionId, kind: divisionKind },
        direction: '',
      },
    };

    const requestId = crypto.randomUUID();
    onRequestStarted?.(requestId);

    let pollingBusy = false;
    const pollHandle = globalThis.setInterval(() => {
      if (pollingBusy) return;
      pollingBusy = true;
      void (async () => {
        try {
          if (typeof store.refreshStructure === 'function') {
            await store.refreshStructure();
          }
          const latestSegs = activeDivisionSegments(store, divisionId);
          const completed = countPrompted(latestSegs);
          let detailText: string | undefined;
          if (typeof api.promptWorkspace.CALL_LOG === 'function') {
            const logView = await api.promptWorkspace
              .CALL_LOG({
                projectId,
                sessionId,
                revision: 0,
                requestId: crypto.randomUUID(),
                logRequestId: requestId,
              })
              .catch(() => null);
            const lastEntry = logView?.entries.at(-1)?.text;
            if (lastEntry) detailText = lastEntry;
          }
          onProgress?.({
            completed,
            total: latestSegs.length || total,
            ...(detailText ? { detailText } : {}),
          });
        } finally {
          pollingBusy = false;
        }
      })();
    }, 1500);

    try {
      let resultView: PromptWorkspaceView & { portfolioStreamed?: boolean };
      try {
        resultView = await api.promptWorkspace.GENERATE({
          projectId,
          sessionId,
          requestId,
          revision: workspaceView.revision,
          draft,
          planningModelProfileId: planningModelId,
          ...(planningModelId === ANTIGRAVITY_PLANNING_MODEL_ID
            ? { antigravityModelId: readAntigravityPlanningModel() }
            : {}),
        });
      } catch (err) {
        if (isCancelled?.() || isCancellationError(err)) {
          await store.refreshStructure();
          const finalSegs = activeDivisionSegments(store, divisionId);
          return {
            completed: countPrompted(finalSegs),
            total: finalSegs.length || total,
            cancelled: true,
          };
        }
        throw err;
      } finally {
        globalThis.clearInterval(pollHandle);
      }

      if (resultView.portfolioStreamed !== true && resultView.state.director?.resultId) {
        let compiledView = resultView;
        const resultId = resultView.state.director.resultId;
        const allShotIds =
          compiledView.state.director?.planning.directorIR.legacy.segments.flatMap((seg) =>
            seg.shots.map((shot) => shot.id),
          ) ?? [];
        const compiledShotIds = new Set(
          compiledView.state.history.core.versions
            .filter((ver) => compiledView.state.history.origins[ver.id]?.resultId === resultId)
            .map((ver) => ver.shotId),
        );
        for (const shotId of allShotIds) {
          if (compiledShotIds.has(shotId)) continue;
          if (isCancelled?.()) break;
          compiledView = await api.promptWorkspace.COMPILE({
            projectId,
            sessionId,
            requestId: crypto.randomUUID(),
            revision: compiledView.revision,
            configuration: compiledView.state.configuration,
            shotId,
          });
        }
        const versionIds = compiledView.state.history.core.versions
          .filter((ver) => compiledView.state.history.origins[ver.id]?.resultId === resultId)
          .map((ver) => ver.id);
        if (versionIds.length > 0) {
          await store.mutate({
            action: 'fill-prompts',
            workId,
            actOrEpisodeId: divisionId,
            resultId,
            versionIds,
            mode: 'update-existing',
          });
        }
      }

      await store.refreshStructure();
      const finalSegs = activeDivisionSegments(store, divisionId);
      const completed = countPrompted(finalSegs);
      onProgress?.({ completed, total: finalSegs.length || total });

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
        completed,
        total: finalSegs.length || total,
        cancelled: Boolean(isCancelled?.()),
      };
    } finally {
      globalThis.clearInterval(pollHandle);
    }
  }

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
    await regeneratePortfolioSegmentInPlace({
      project: { projectId, sessionId },
      store,
      workId,
      divisionId,
      divisionKind,
      divisionTitle,
      segment: seg,
    });
    completed += 1;
    onProgress?.({ completed, total });
  }
  return { completed, total, cancelled: Boolean(isCancelled?.()) };
}
