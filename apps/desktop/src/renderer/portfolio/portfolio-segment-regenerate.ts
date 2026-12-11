import type { PortfolioLoadView, PromptWorkspaceView } from '@hairuibo/ipc-contracts';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import {
  matchCharacterNames,
  promptScriptScenes,
  type PromptCharacterSelection,
} from '@hairuibo/prompt-domain';
import {
  emitPortfolioPromptImported,
  PROMPT_WORKSPACE_EXTERNAL_EVENT,
} from '../prompt-workspace/prompt-handoff';
import { resolvePortfolioPlanningModelId } from '../prompt-workspace/scene-auto-segment';
import { matchScriptSceneToPortfolioUnit } from '../prompt-workspace/script-scene-match';
import type { ScriptTaskDraftInput } from '../prompt-workspace/script-task-queue';
import { readAntigravityPlanningModel } from '../settings/settings-preferences';
import { ANTIGRAVITY_PLANNING_MODEL_ID } from '../../shared/prompt-planning';
import type { PortfolioStore } from './portfolio-store';
export interface RegenerateSegmentResult {
  readonly kind: 'fill' | 'bind';
  readonly resultId?: string;
  readonly versionIds: readonly string[];
  readonly hadAdopted: boolean;
}
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
interface MatchedSegmentScriptContext {
  readonly scriptId: string;
  readonly scriptTitle: string;
  readonly sceneHeadingBlockId: string;
  readonly sceneTitle: string;
  readonly sceneId?: string | null;
}
async function findMatchedScriptForDivision(input: {
  projectId: string;
  workId: string;
  divisionId: string;
  store: PortfolioStore;
}): Promise<MatchedSegmentScriptContext | null> {
  if (typeof window === 'undefined' || typeof window.hairuiboAPI?.listScriptDocuments !== 'function') {
    return null;
  }
  try {
    const uiState = input.store.getState();
    const fakePortfolioView: PortfolioLoadView = {
      production: uiState.production,
      sources: uiState.sources ?? {
        works: [],
        divisions: [],
        characters: [],
        assets: [],
        promptHistory: null,
      },
    };
    const docsRes = await window.hairuiboAPI.listScriptDocuments({
      projectId: input.projectId,
      storyId: input.workId,
    });
    const docs = docsRes.records.filter(
      (doc) =>
        doc.projectId === input.projectId &&
        doc.storyId === input.workId &&
        doc.status === 'ACTIVE',
    );
    const doc = docs.find((item) => item.documentType === 'MAIN') ?? docs[0];
    if (!doc || typeof window.hairuiboAPI.getScriptDocument !== 'function') return null;
    const full = await window.hairuiboAPI.getScriptDocument({
      projectId: input.projectId,
      documentId: doc.id,
    });
    const scenes = promptScriptScenes(full.blocks);
    const hit = scenes.find(
      (scene) =>
        matchScriptSceneToPortfolioUnit(scene, input.workId, fakePortfolioView)?.id ===
        input.divisionId,
    );
    if (!hit) return null;
    return {
      scriptId: doc.id,
      scriptTitle: doc.title ?? '',
      sceneHeadingBlockId: hit.headingBlockId,
      sceneTitle: hit.title,
      ...(hit.sceneId !== undefined ? { sceneId: hit.sceneId } : {}),
    };
  } catch {
    return null;
  }
}
export async function resolvePortfolioSegmentScriptTask(input: {
  projectId: string;
  store: PortfolioStore;
  workId: string;
  divisionId: string;
  divisionKind: 'SCENE' | 'EPISODE';
  divisionTitle: string;
  segment: PortfolioSegment;
  direction?: string;
}): Promise<ScriptTaskDraftInput | null> {
  const matched = await findMatchedScriptForDivision({
    projectId: input.projectId,
    workId: input.workId,
    divisionId: input.divisionId,
    store: input.store,
  });
  if (!matched) return null;
  const uiState = input.store.getState();
  const prodDiv = uiState.production?.state.divisions.find((div) => div.id === input.divisionId);
  const actTitle = prodDiv?.parentActId
    ? uiState.sources?.divisions.find((div) => div.id === prodDiv.parentActId)?.title
    : undefined;
  const segSeconds = Math.min(30, Math.max(3, round1(input.segment.durationSeconds)));
  return {
    storyId: input.workId,
    scriptId: matched.scriptId,
    scriptTitle: matched.scriptTitle,
    sceneHeadingBlockId: matched.sceneHeadingBlockId,
    sceneTitle: matched.sceneTitle || input.divisionTitle || '当前场次',
    ...(actTitle ? { actTitle } : {}),
    ...(matched.sceneId
      ? { sceneId: matched.sceneId }
      : input.divisionKind === 'SCENE'
        ? { sceneId: input.divisionId }
        : {}),
    portfolioUnit: { id: input.divisionId, kind: input.divisionKind },
    portfolioSegmentId: input.segment.id,
    portfolioSegmentOrder: input.segment.order + 1,
    portfolioSegmentSeconds: segSeconds,
    estimatedSeconds: segSeconds,
    policy: 'reuse',
    direction: input.direction?.trim() ?? '',
  };
}
export async function regeneratePortfolioSegmentInPlace(input: {
  project: { readonly projectId: string; readonly sessionId: string };
  store: PortfolioStore;
  workId: string;
  divisionId: string;
  divisionKind: 'SCENE' | 'EPISODE';
  divisionTitle: string;
  segment: PortfolioSegment;
  portfolioShotId?: string;
  skipAutoAdopt?: boolean;
  direction?: string;
  onStatus?: (message: string) => void;
}): Promise<RegenerateSegmentResult> {
  const {
    project,
    store,
    workId,
    divisionId,
    divisionKind,
    divisionTitle,
    segment,
    portfolioShotId,
    skipAutoAdopt = false,
    direction = '',
    onStatus,
  } = input;
  const scope = (): {
    projectId: string;
    sessionId: string;
    requestId: string;
    revision: number;
  } => ({
    projectId: project.projectId,
    sessionId: project.sessionId,
    requestId: crypto.randomUUID(),
    revision: 0,
  });
  onStatus?.('正在读取提示词配置与规划模型…');
  const [workspaceView, modelOptions] = await Promise.all([
    window.hairuiboAPI.promptWorkspace.LOAD(scope()),
    window.hairuiboAPI.promptWorkspace.MODEL_OPTIONS(scope()),
  ]);
  const planningModelId = resolvePortfolioPlanningModelId(modelOptions);
  if (!planningModelId) {
    throw new Error('请先在「设置 → 能力渠道 → AI 助手 / 作品集」中配置并启用可用的规划渠道。');
  }
  const matchedScript = await findMatchedScriptForDivision({
    projectId: project.projectId,
    workId,
    divisionId,
    store,
  });
  const matchedScriptId = matchedScript?.scriptId;
  const matchedHeadingId = matchedScript?.sceneHeadingBlockId;
  const state = workspaceView.state;
  const uiSnapshot = store.getState();
  const targetShot = portfolioShotId
    ? uiSnapshot.production?.state.shots.find(
        (sh) => sh.shotId === portfolioShotId && sh.state === 'ACTIVE',
      )
    : undefined;
  const rawSegDuration = targetShot?.coverageDurationSec ?? segment.durationSeconds;
  const segSeconds = Math.min(30, Math.max(3, round1(rawSegDuration)));
  const currentPrompt = store.getState().segmentView?.prompt.bindings
    .find((item) => item.adopted)
    ?.version?.prompt?.trim();
  const baseControls = { ...state.controls };
  delete baseControls.segmentPlan;
  delete baseControls.smartSegmentation;
  delete baseControls.overwriteExistingSegments;
  baseControls.targetDuration = segSeconds;
  baseControls.maxSegmentSeconds = Math.min(30, Math.max(5, Math.ceil(segSeconds)));
  const explicitSegBindings = (uiSnapshot.production?.state.characterBindings ?? []).filter(
    (item) => item.segmentId === segment.id && item.state !== 'ARCHIVED' && item.usage !== '本场出场',
  );
  let scopedCharacters: PromptCharacterSelection[] = state.selection.characters;
  if (Array.isArray(targetShot?.targetCharacterIds)) {
    const existingByChar = new Map(
      state.selection.characters.map((item) => [item.characterId, item.stateId]),
    );
    const segByChar = new Map(
      explicitSegBindings.map((item) => [item.characterId, item.stateId]),
    );
    scopedCharacters = targetShot.targetCharacterIds.map((characterId) => {
      const stateId = segByChar.get(characterId) ?? existingByChar.get(characterId);
      return { characterId, ...(stateId ? { stateId } : {}) };
    });
  } else if (explicitSegBindings.length > 0) {
    const seen = new Set<string>();
    const existingByChar = new Map(
      state.selection.characters.map((item) => [item.characterId, item.stateId]),
    );
    scopedCharacters = [];
    for (const binding of explicitSegBindings) {
      if (seen.has(binding.characterId)) continue;
      seen.add(binding.characterId);
      const stateId = binding.stateId ?? existingByChar.get(binding.characterId);
      scopedCharacters.push({
        characterId: binding.characterId,
        ...(stateId ? { stateId } : {}),
      });
    }
  } else if (segment.plannedCharacters !== undefined) {
    if (segment.plannedCharacters.length === 0) {
      scopedCharacters = [];
    } else {
      const existingByChar = new Map(
        state.selection.characters.map((item) => [item.characterId, item]),
      );
      const sourceChars = (uiSnapshot.sources?.characters ?? []).map((item) => ({
        id: item.id,
        name: item.label,
      }));
      const matched = matchCharacterNames(
        segment.plannedCharacters.join('\n'),
        sourceChars,
        state.selection.characters.map((item) => item.characterId),
      );
      scopedCharacters = matched.characters.map(
        (candidate) => existingByChar.get(candidate.id) ?? { characterId: candidate.id },
      );
    }
  }
  const baseSelection = { ...state.selection, storyId: workId, characters: scopedCharacters };
  if (matchedScriptId) baseSelection.scriptId = matchedScriptId;
  else delete baseSelection.scriptId;
  if (divisionKind === 'SCENE') baseSelection.sceneId = divisionId;
  else delete baseSelection.sceneId;
  const draft = matchedHeadingId
    ? {
        configuration: state.configuration,
        selection: baseSelection,
        controls: baseControls,
        assetSelections: state.assetSelections ?? [],
        materialPlacements: state.materialPlacements ?? [],
        input: {
          kind: 'SCRIPT' as const,
          sceneHeadingBlockId: matchedHeadingId,
          portfolioUnit: { id: divisionId, kind: divisionKind },
          portfolioSegmentId: segment.id,
          ...(portfolioShotId ? { portfolioShotId } : {}),
          direction: direction.trim(),
        },
      }
    : {
        configuration: state.configuration,
        selection: baseSelection,
        controls: baseControls,
        assetSelections: state.assetSelections ?? [],
        materialPlacements: state.materialPlacements ?? [],
        input: {
          kind: 'NATURAL_LANGUAGE' as const,
          text: [
            divisionTitle || '当前场次',
            `第 ${segment.order + 1} 段（目标时长 ${segSeconds} 秒）`,
            targetShot ? `机位：${targetShot.label}（${targetShot.coverageRole ?? 'SETUP'}）` : '',
            currentPrompt ? `参考现有提示词重新优化：\n${currentPrompt.slice(0, 600)}` : '',
            direction.trim() ? `本次调整要求：${direction.trim()}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      };
  onStatus?.(
    targetShot
      ? `正在生成节拍 ${segment.order + 1} · ${targetShot.label}（${segSeconds} 秒）提示词…`
      : `正在重新生成第 ${segment.order + 1} 段（${segSeconds} 秒）提示词…`,
  );
  let latestView: PromptWorkspaceView = await window.hairuiboAPI.promptWorkspace.GENERATE({
    projectId: project.projectId,
    sessionId: project.sessionId,
    requestId: crypto.randomUUID(),
    revision: workspaceView.revision,
    draft,
    planningModelProfileId: planningModelId,
    ...(planningModelId === ANTIGRAVITY_PLANNING_MODEL_ID
      ? { antigravityModelId: readAntigravityPlanningModel() }
      : {}),
  });
  const resultId = latestView.state.director?.resultId;
  const alreadyStreamed =
    (latestView as { portfolioStreamed?: boolean }).portfolioStreamed === true;
  const hadAdopted = Boolean(segment.adoptedPromptBindingId);
  if (alreadyStreamed) {
    const streamedVersionIds = resultId
      ? latestView.state.history.core.versions
          .filter((ver) => latestView.state.history.origins[ver.id]?.resultId === resultId)
          .map((ver) => ver.id)
      : latestView.state.history.core.versions.slice(-1).map((ver) => ver.id);
    if (!skipAutoAdopt && typeof store.refreshStructure === 'function') {
      await store.refreshStructure();
    }
    if (!skipAutoAdopt) {
      try {
        window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
        emitPortfolioPromptImported({
          projectId: project.projectId,
          workId,
          divisionId,
          ...(divisionTitle ? { divisionTitle } : {}),
          segmentId: segment.id,
          segmentCount: 1,
        });
      } catch {
        // ignore in restricted environments
      }
    }
    return {
      kind: 'fill',
      ...(resultId ? { resultId } : {}),
      versionIds: streamedVersionIds,
      hadAdopted,
    };
  }
  onStatus?.('正在编译新版本提示词…');
  latestView = await window.hairuiboAPI.promptWorkspace.COMPILE({
    projectId: project.projectId,
    sessionId: project.sessionId,
    requestId: crypto.randomUUID(),
    revision: latestView.revision,
    configuration: latestView.state.configuration,
  });
  const allShotIds =
    latestView.state.director?.planning.directorIR.legacy.segments.flatMap((seg) =>
      seg.shots.map((shot) => shot.id),
    ) ?? [];
  const compiledShotIds = new Set(
    latestView.state.history.core.versions
      .filter(
        (ver) =>
          resultId === undefined || latestView.state.history.origins[ver.id]?.resultId === resultId,
      )
      .map((ver) => ver.shotId),
  );
  for (const shotId of allShotIds) {
    if (compiledShotIds.has(shotId)) continue;
    latestView = await window.hairuiboAPI.promptWorkspace.COMPILE({
      projectId: project.projectId,
      sessionId: project.sessionId,
      requestId: crypto.randomUUID(),
      revision: latestView.revision,
      configuration: latestView.state.configuration,
      shotId,
    });
  }
  const versionIds = resultId
    ? latestView.state.history.core.versions
        .filter((ver) => latestView.state.history.origins[ver.id]?.resultId === resultId)
        .map((ver) => ver.id)
    : latestView.state.history.core.versions.slice(-1).map((ver) => ver.id);
  if (versionIds.length === 0) {
    throw new Error('未能编译出可用的新提示词版本，请重试。');
  }
  if (skipAutoAdopt) {
    return {
      kind: 'bind',
      ...(resultId ? { resultId } : {}),
      versionIds,
      hadAdopted,
    };
  }
  const canFill = Boolean(
    matchedHeadingId &&
      resultId &&
      latestView.state.director?.portfolioFill?.targets.some((t) => t.segmentId === segment.id),
  );
  onStatus?.('正在写入作品集当前段并保留历史版本…');
  if (canFill && resultId) {
    const ok = await store.mutate({
      action: 'fill-prompts',
      workId,
      actOrEpisodeId: divisionId,
      resultId,
      versionIds: [...versionIds],
      mode: 'update-existing',
    });
    if (!ok) {
      throw new Error(store.getState().error ?? '应用新提示词到当前段失败。');
    }
  } else {
    const ok = await store.mutate({
      action: 'bind-prompt',
      workId,
      actOrEpisodeId: divisionId,
      segmentId: segment.id,
      versionId: versionIds[0]!,
      adopt: true,
      confirmReplace: hadAdopted,
    });
    if (!ok) {
      throw new Error(store.getState().error ?? '绑定新提示词到当前段失败。');
    }
  }
  try {
    window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
    emitPortfolioPromptImported({
      projectId: project.projectId,
      workId,
      divisionId,
      ...(divisionTitle ? { divisionTitle } : {}),
      segmentId: segment.id,
      segmentCount: 1,
    });
  } catch {
    // ignore in restricted environments
  }
  return {
    kind: canFill ? 'fill' : 'bind',
    ...(resultId ? { resultId } : {}),
    versionIds,
    hadAdopted,
  };
}
