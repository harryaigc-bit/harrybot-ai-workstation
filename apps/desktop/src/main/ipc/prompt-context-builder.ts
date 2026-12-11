import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import {
  matchCharacterNames,
  promptScriptScenes,
  type PromptCharacterSelection,
  type PromptFactSelection,
  type PromptWorkspaceState,
} from '@hairuibo/prompt-domain';
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import {
  listWorkspaceModels,
  readPromptFactsSync,
  createPromptSourceFingerprint,
  buildPromptContext,
  resolvePromptAssets,
  attachPromptAssets,
  evaluateWorkspacePromptStaleness,
  validatePromptContextInput,
  resolveScriptCharacterSelection,
  collectCharacterBehaviorCues,
  type M08PromptFactReaders,
  type PromptLibraryContext,
  type PromptLibraryFact,
  type PromptSourceFacts,
} from '@hairuibo/prompt-engine';
import type { PromptWorkspaceDependencies } from './prompt-workspace-dependencies';
import { REFERENCE_TABLES, type ReferenceTable } from '@hairuibo/ipc-contracts';
import { trackForProfile } from '../reference-library/format-track';
import { briefLibraryContext } from '../reference-library/brief-retrieval';
import { withCharacterReferenceAssets } from './prompt-character-assets';
const isReferenceTable = (value: string): value is ReferenceTable =>
  (REFERENCE_TABLES as readonly string[]).includes(value);
export function scopeSelectionToPortfolioSegments(
  projectId: string,
  segmentIds: readonly string[],
  resolvedSelection: PromptFactSelection,
  production: PortfolioProductionState | null | undefined,
  readers: Pick<M08PromptFactReaders, 'character' | 'characterCandidates'>,
): PromptFactSelection {
  if (!production || segmentIds.length === 0) return resolvedSelection;
  if (segmentIds.length === 1) {
    return scopeSelectionToPortfolioSegment(
      projectId,
      segmentIds[0]!,
      resolvedSelection,
      production,
      readers,
    );
  }
  const merged: PromptCharacterSelection[] = [];
  const seen = new Set<string>();
  for (const segId of segmentIds) {
    const seg = production.segments.find((item) => item.id === segId && item.state === 'ACTIVE');
    if (!seg) return resolvedSelection;
    const hasExplicitBindings = production.characterBindings.some(
      (item) => item.segmentId === seg.id && item.state !== 'ARCHIVED' && item.usage !== '本场出场',
    );
    if (!hasExplicitBindings && seg.plannedCharacters === undefined) {
      return resolvedSelection;
    }
    const scoped = scopeSelectionToPortfolioSegment(
      projectId,
      seg.id,
      resolvedSelection,
      production,
      readers,
    );
    for (const char of scoped.characters) {
      if (seen.has(char.characterId)) continue;
      seen.add(char.characterId);
      merged.push(char);
    }
  }
  return { ...resolvedSelection, characters: merged };
}
export function scopeSelectionToPortfolioSegment(
  projectId: string,
  segmentId: string,
  resolvedSelection: PromptFactSelection,
  production: PortfolioProductionState | null | undefined,
  readers: Pick<M08PromptFactReaders, 'character' | 'characterCandidates'>,
): PromptFactSelection {
  if (!production) return resolvedSelection;
  const segment = production.segments.find(
    (item) => item.id === segmentId && item.state === 'ACTIVE',
  );
  if (!segment) return resolvedSelection;
  const resolvedStateByChar = new Map(
    resolvedSelection.characters.map((item) => [item.characterId, item.stateId]),
  );
  const activeBindings = production.characterBindings.filter(
    (item) => item.segmentId === segment.id && item.state !== 'ARCHIVED',
  );
  const explicitBindings = activeBindings.filter((item) => item.usage !== '本场出场');
  if (explicitBindings.length > 0) {
    const characters: PromptCharacterSelection[] = [];
    const seen = new Set<string>();
    for (const binding of explicitBindings) {
      if (seen.has(binding.characterId)) continue;
      seen.add(binding.characterId);
      const stateId = binding.stateId ?? resolvedStateByChar.get(binding.characterId);
      characters.push({
        characterId: binding.characterId,
        ...(stateId ? { stateId } : {}),
      });
    }
    return { ...resolvedSelection, characters };
  }
  if (segment.plannedCharacters !== undefined) {
    if (segment.plannedCharacters.length === 0) {
      return { ...resolvedSelection, characters: [] };
    }
    const candidates = readers.characterCandidates?.(projectId) ?? [];
    const matched = matchCharacterNames(
      segment.plannedCharacters.join('\n'),
      candidates,
      resolvedSelection.characters.map((item) => item.characterId),
    );
    const existingByChar = new Map(
      resolvedSelection.characters.map((item) => [item.characterId, item]),
    );
    const characters: PromptCharacterSelection[] = [];
    const seen = new Set<string>();
    for (const candidate of matched.characters) {
      if (seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      const existing = existingByChar.get(candidate.id);
      if (existing) {
        characters.push(existing);
      } else {
        let fallbackStateId: string | undefined;
        try {
          fallbackStateId = readers.character(projectId, candidate.id).state.id;
        } catch {
          fallbackStateId = undefined;
        }
        characters.push({
          characterId: candidate.id,
          ...(fallbackStateId ? { stateId: fallbackStateId } : {}),
        });
      }
    }
    return { ...resolvedSelection, characters };
  }
  return resolvedSelection;
}
export async function initialPromptWorkspace(projectId: string): Promise<PromptWorkspaceState> {
  const model = (await listWorkspaceModels()).find((item) => item.compileAvailable);
  const outputMode =
    model?.definition.defaultOutputMode ?? model?.definition.supportedOutputModes[0]?.id;
  if (!model || !outputMode)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'No target compiler is available.',
    );
  return {
    schemaVersion: 'hairuibo-prompt-workspace/1',
    projectId,
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: model.definition.id,
      modelVersion: model.definition.version,
      outputMode,
    },
    input: { kind: 'NATURAL_LANGUAGE', text: '' },
    controls: {},
    selection: { characters: [], assets: [] },
    context: null,
    director: null,
    history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
    executionPackages: [],
  };
}
export async function buildWorkspaceDraft(
  previous: PromptWorkspaceState,
  draft: PromptWorkspaceDraft,
  deps: Pick<
    PromptWorkspaceDependencies,
    | 'readers'
    | 'media'
    | 'referenceLibrary'
    | 'referenceTrack'
    | 'customLibrary'
    | 'production'
    | 'seriesBible'
    | 'resolveSeriesSharedAssets'
  >,
  check: (state: PromptWorkspaceState) => void,
): Promise<PromptWorkspaceState> {
  const state = { ...previous, ...structuredClone(draft) };
  state.selection = resolveScriptCharacterSelection(
    state.projectId,
    state.input,
    state.selection,
    deps.readers,
  );
  const productionState = deps.production?.();
  const portfolioShotId = state.input.kind === 'SCRIPT' ? state.input.portfolioShotId : undefined;
  const targetShot = portfolioShotId
    ? productionState?.shots.find((item) => item.shotId === portfolioShotId && item.state === 'ACTIVE')
    : undefined;
  const targetSegment = targetShot
    ? productionState?.segments.find(
        (item) => item.id === targetShot.segmentId && item.state === 'ACTIVE',
      )
    : undefined;
  if (state.input.kind === 'SCRIPT') {
    const targetSegIds = state.input.portfolioSegmentIds?.length
      ? state.input.portfolioSegmentIds
      : state.input.portfolioSegmentId
        ? [state.input.portfolioSegmentId]
        : targetShot
          ? [targetShot.segmentId]
          : [];
    if (targetSegIds.length > 0) {
      state.selection = scopeSelectionToPortfolioSegments(
        state.projectId,
        targetSegIds,
        state.selection,
        productionState,
        deps.readers,
      );
    }
    if (targetShot) {
      const targetDur =
        state.controls.targetDuration ??
        targetShot.coverageDurationSec ??
        targetSegment?.durationSeconds;
      if (targetDur !== undefined) {
        state.controls = { ...state.controls, targetDuration: targetDur };
      }
      const offset = targetShot.coverageStartOffsetSec ?? 0;
      const sliceDur = targetShot.coverageDurationSec ?? targetSegment?.durationSeconds;
      if (sliceDur !== undefined) {
        const endSec = Number((offset + sliceDur).toFixed(2));
        const sliceHint = `[机位时间切片: ${offset}s~${endSec}s${targetSegment ? ` / 所属节拍 ${targetSegment.durationSeconds}s` : ''} / 机位 ${targetShot.label}]`;
        const prevDir = state.input.direction ?? '';
        if (!prevDir.includes('[机位时间切片:')) {
          state.input = {
            ...state.input,
            direction: prevDir ? `${sliceHint}\n${prevDir}` : sliceHint,
          };
        }
      }
      if (!state.selection.sceneId && targetSegment?.actOrEpisodeId) {
        try {
          deps.readers.scene(targetSegment.actOrEpisodeId, state.projectId);
          state.selection = { ...state.selection, sceneId: targetSegment.actOrEpisodeId };
        } catch {
          // division may be an EPISODE rather than a StoryScene
        }
      }
      if (Array.isArray(targetShot.targetCharacterIds)) {
        const prevStateMap = new Map(
          state.selection.characters.map((c) => [c.characterId, c.stateId]),
        );
        const bindingStateMap = new Map(
          (productionState?.characterBindings ?? [])
            .filter(
              (b) =>
                b.segmentId === targetShot.segmentId &&
                b.state !== 'ARCHIVED' &&
                b.stateId !== undefined,
            )
            .map((b) => [b.characterId, b.stateId]),
        );
        const nextChars: PromptCharacterSelection[] = [];
        const seenCharIds = new Set<string>();
        for (const charId of targetShot.targetCharacterIds) {
          if (seenCharIds.has(charId)) continue;
          seenCharIds.add(charId);
          let stateId = prevStateMap.get(charId) ?? bindingStateMap.get(charId);
          if (!stateId) {
            try {
              stateId = deps.readers.character(state.projectId, charId).state.id;
            } catch {
              stateId = undefined;
            }
          }
          nextChars.push({ characterId: charId, ...(stateId ? { stateId } : {}) });
        }
        state.selection = { ...state.selection, characters: nextChars };
      } else if (
        targetShot.coverageRole === 'INSERT' &&
        targetShot.linkedAssetIds.length > 0
      ) {
        state.selection = { ...state.selection, characters: [] };
      }
    }
  }
  let searchText =
    state.input.kind === 'NATURAL_LANGUAGE' ? state.input.text : (state.input.direction ?? '');
  let referenceStoryId = state.selection.storyId;
  let sceneContext:
    | {
        readonly activeScene?: { readonly scriptId: string; readonly headingBlockId: string };
        readonly scriptScenes?: {
          readonly scriptId: string;
          readonly headingBlockId: string;
          readonly title?: string;
        }[];
      }
    | undefined;
  if (state.input.kind === 'SCRIPT' && state.selection.scriptId) {
    try {
      const headingBlockId = state.input.sceneHeadingBlockId;
      const doc = deps.readers.script(state.selection.scriptId, state.projectId);
      referenceStoryId = doc.document.storyId ?? referenceStoryId;
      const parsedScenes = promptScriptScenes(doc.blocks);
      const scene = headingBlockId
        ? parsedScenes.find((item) => item.headingBlockId === headingBlockId)
        : undefined;
      sceneContext = {
        scriptScenes: parsedScenes.map((item) => ({
          scriptId: doc.document.id,
          headingBlockId: item.headingBlockId,
          title: item.title,
        })),
        ...(scene ? { activeScene: { scriptId: doc.document.id, headingBlockId: scene.headingBlockId } } : {}),
      };
      const scriptText =
        scene?.text ??
        [...doc.blocks]
          .sort((a, b) => a.index - b.index)
          .map((b) => b.text)
          .join('\n');
      searchText = [scriptText, state.input.direction ?? ''].filter(Boolean).join('\n');
    } catch {
      // Missing/invalid script is reported later by readPromptFactsSync / buildPromptContext
    }
  }
  const skipSeriesSharedAssets = Boolean(
    targetShot &&
      (targetShot.linkedAssetIds.length > 0 ||
        Array.isArray(targetShot.targetCharacterIds) ||
        targetShot.coverageRole === 'INSERT'),
  );
  let seriesSharedFact: PromptLibraryFact | null = null;
  const matchedSeriesAssets: Array<{ assetId: string; name: string; libraryKey?: string }> = [];
  const normalizedSearchText = searchText.normalize('NFKC').toLowerCase();
  const explicitAssetIds = new Set(draft.selection.assets ?? []);
  if (deps.seriesBible && referenceStoryId) {
    try {
      const story = deps.readers.story(referenceStoryId, state.projectId);
      const series = deps.seriesBible(
        state.projectId,
        story.title,
        state.configuration.creativeProfile,
      );
      if (series) {
        const worldFacts: Array<{ label: string; value: string }> = [];
        if (series.genre.trim()) worldFacts.push({ label: '系列题材', value: series.genre.trim() });
        if (series.tone.trim()) worldFacts.push({ label: '系列基调', value: series.tone.trim() });
        if (series.seriesPremise.trim()) {
          worldFacts.push({ label: '系列总前提', value: series.seriesPremise.trim() });
        }
        for (const [secKey, secFields] of Object.entries(series.sharedWorld)) {
          for (const [fieldKey, fieldVal] of Object.entries(secFields ?? {})) {
            if (typeof fieldVal === 'string' && fieldVal.trim()) {
              worldFacts.push({ label: `${secKey}.${fieldKey}`, value: fieldVal.trim() });
            }
          }
        }
        if (worldFacts.length > 0) {
          seriesSharedFact = {
            sourceId: series.id || `series:${series.seriesName}`,
            library: 'series_bible',
            libraryLabel: '系列共享世界观',
            table: 't_work_series_bible',
            id: 0,
            title: `《${series.seriesName}》系列共享世界观`,
            via: 'reference',
            matched: series.seriesName,
            facts: worldFacts,
          };
        }
        if (
          series.sharedAssetIds.length > 0 &&
          state.configuration.generationMode !== 't2v' &&
          !skipSeriesSharedAssets
        ) {
          const candidates: ReadonlyArray<{
            readonly assetId: string;
            readonly name: string;
            readonly libraryKey?: string;
          }> = deps.resolveSeriesSharedAssets
            ? deps.resolveSeriesSharedAssets(state.projectId, series.sharedAssetIds)
            : series.sharedAssetIds.flatMap((sharedAssetId) => {
                try {
                  const found = deps.readers.asset(state.projectId, sharedAssetId);
                  return found?.asset.type === 'IMAGE'
                    ? [{ assetId: sharedAssetId, name: found.asset.name }]
                    : [];
                } catch {
                  return [];
                }
              });
          const currentAssets = [...(state.selection.assets ?? [])];
          const existingIds = new Set(currentAssets);
          const nextSelections = [...(draft.assetSelections ?? [])];
          const nextPlacements = [...(draft.materialPlacements ?? [])];
          for (const item of candidates) {
            const normName = item.name.normalize('NFKC').trim().toLowerCase();
            const matchedInText =
              normName.length >= 2 && normalizedSearchText.includes(normName);
            if (!explicitAssetIds.has(item.assetId) && !matchedInText) continue;
            matchedSeriesAssets.push(item);
            if (!existingIds.has(item.assetId)) {
              currentAssets.push(item.assetId);
              existingIds.add(item.assetId);
            }
            if (!nextSelections.some((sel) => sel.owner === 'asset' && sel.id === item.assetId)) {
              nextSelections.push({
                owner: 'asset',
                id: item.assetId,
                type: 'image',
                role: {
                  role: item.libraryKey === 'PROP' ? 'subject' : 'scene-reference',
                  purpose: `系列共享常驻资产：${item.name}`,
                },
              });
            }
            if (!nextPlacements.some((p) => p.materialId === item.assetId)) {
              nextPlacements.push({
                materialId: item.assetId,
                slot: 'referenceImages',
              });
            }
          }
          state.selection = { ...state.selection, assets: currentAssets };
          state.assetSelections = nextSelections;
          state.materialPlacements = nextPlacements;
        }
      }
    } catch {
      // Ignore if story or series bible lookup fails.
    }
  }
  const sourced = withCharacterReferenceAssets(
    state.projectId,
    {
      ...draft,
      selection: state.selection,
      ...(state.assetSelections ? { assetSelections: state.assetSelections } : {}),
      ...(state.materialPlacements ? { materialPlacements: state.materialPlacements } : {}),
    },
    deps.readers,
    searchText,
    sceneContext,
  );
  state.selection = sourced.selection;
  state.assetSelections = sourced.assetSelections;
  state.materialPlacements = sourced.materialPlacements;
  if (matchedSeriesAssets.length > 0) {
    const nextAssets = [...state.selection.assets];
    const nextSelections = [...state.assetSelections];
    const nextPlacements = [...state.materialPlacements];
    const existingIds = new Set(nextAssets);
    for (const item of matchedSeriesAssets) {
      if (!existingIds.has(item.assetId)) {
        existingIds.add(item.assetId);
        nextAssets.push(item.assetId);
      }
      if (!nextSelections.some((sel) => sel.owner === 'asset' && sel.id === item.assetId)) {
        nextSelections.push({
          owner: 'asset',
          id: item.assetId,
          type: 'image',
          role: {
            role: item.libraryKey === 'PROP' ? 'subject' : 'scene-reference',
            purpose: `系列共享常驻资产：${item.name}`,
          },
        });
      }
      if (!nextPlacements.some((p) => p.materialId === item.assetId)) {
        nextPlacements.push({
          materialId: item.assetId,
          slot: 'referenceImages',
        });
      }
    }
    state.selection = { ...state.selection, assets: nextAssets };
    state.assetSelections = nextSelections;
    state.materialPlacements = nextPlacements;
  }
  if (targetShot && targetShot.linkedAssetIds.length > 0) {
    const nextAssets = [...state.selection.assets];
    const nextSelections = [...state.assetSelections];
    const nextPlacements = [...state.materialPlacements];
    const existingIds = new Set(nextAssets);
    for (const linkedId of targetShot.linkedAssetIds) {
      if (existingIds.has(linkedId)) continue;
      try {
        const assetInfo = deps.readers.asset(state.projectId, linkedId);
        if (assetInfo.asset.type === 'IMAGE') {
          existingIds.add(linkedId);
          nextAssets.push(linkedId);
          nextSelections.push({
            owner: 'asset',
            id: linkedId,
            type: 'image',
            role: {
              role: 'scene-reference',
              purpose: `机位「${targetShot.label}」局部可见场景/道具参考`,
            },
          });
          nextPlacements.push({
            materialId: linkedId,
            slot: 'referenceImages',
          });
        }
      } catch {
        // Ignore unavailable asset IDs
      }
    }
    state.selection = { ...state.selection, assets: nextAssets };
    state.assetSelections = nextSelections;
    state.materialPlacements = nextPlacements;
  }
  const facts = portfolioShotId
    ? readPromptFactsSync(state.projectId, state.selection, deps.readers, { portfolioShotId })
    : readPromptFactsSync(state.projectId, state.selection, deps.readers);
  state.sourceFactsFingerprint = createPromptSourceFingerprint(facts, state.input, state.controls);
  validatePromptContextInput(state.input, state.configuration, state.controls, {
    allowEmptyNaturalLanguage: true,
  });
  if (state.input.kind === 'NATURAL_LANGUAGE' && !state.input.text.trim()) {
    state.context = null;
    state.director = null;
    state.history = { ...state.history, needsRegeneration: state.history.core.versions.length > 0 };
    check(state);
    return state;
  }
  const profile = state.configuration.creativeProfile ?? 'MOVIE';
  const track = deps.referenceTrack?.({
    creativeProfile: profile,
    ...(referenceStoryId ? { storyId: referenceStoryId } : {}),
  }) ?? trackForProfile(profile);
  if (referenceStoryId && track) {
    const creativeProfile = track === 'cinema' ? 'MOVIE' : 'SHORT_DRAMA';
    state.configuration = { ...state.configuration, creativeProfile };
  }
  const library = briefLibraryContext(
    deps.referenceLibrary?.() ?? null,
    searchText,
    (state.selection.libraryRefs ?? []).flatMap((ref) =>
      isReferenceTable(ref.table) ? [{ table: ref.table, id: ref.id }] : [],
    ),
    {
      generationMode: state.configuration.generationMode,
      targetModel: state.configuration.targetModel,
      ...(track ? { track } : {}),
    },
  );
  const customFacts = deps.customLibrary?.(searchText, state.selection.storyId) ?? [];
  const extraEntries: PromptLibraryFact[] = [
    ...(seriesSharedFact ? [seriesSharedFact] : []),
    ...customFacts,
  ];
  const mergedLibrary: PromptLibraryContext | undefined =
    extraEntries.length > 0 || library
      ? {
          ...(library ?? { packageVersion: null }),
          entries: [...extraEntries, ...(library?.entries ?? [])],
        }
      : undefined;
  let cueFacts: PromptSourceFacts = facts;
  if (
    state.input.kind === 'NATURAL_LANGUAGE' &&
    facts.characters.length === 0 &&
    deps.readers.characterCandidates
  ) {
    const matched = matchCharacterNames(
      state.input.text,
      deps.readers.characterCandidates(state.projectId),
    );
    if (matched.characters.length > 0) {
      const charSnapshots = matched.characters.flatMap((candidate) => {
        try {
          const charValue = deps.readers.character(state.projectId, candidate.id);
          return [
            {
              source: {
                owner: 'Character' as const,
                sourceId: candidate.id,
                projectId: state.projectId,
                revision: charValue.character.updatedAt,
                scope: 'PROJECT' as const,
              },
              value: charValue,
            },
          ];
        } catch {
          return [];
        }
      });
      if (charSnapshots.length > 0) {
        cueFacts = { ...facts, characters: charSnapshots };
      }
    }
  }
  const behaviorCues = collectCharacterBehaviorCues(
    cueFacts,
    searchText,
    deps.readers,
    sceneContext?.activeScene,
  );
  let context = await buildPromptContext(
    facts,
    state.input,
    state.configuration,
    state.controls,
    mergedLibrary,
    behaviorCues,
  );
  check(state);
  const bridge = await resolvePromptAssets(facts, state.assetSelections);
  context = await attachPromptAssets(context, bridge, state.materialPlacements, async (id) => {
    check(state);
    const asset = facts.assets.find((item) => item.source.sourceId === id)?.value.asset;
    if (!asset)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
        'Selected medium is unavailable.',
      );
    const media = await deps.media(asset);
    check(state);
    return media;
  });
  state.context = context;
  state.history = await evaluateWorkspacePromptStaleness(state.history, context);
  check(state);
  return state;
}
