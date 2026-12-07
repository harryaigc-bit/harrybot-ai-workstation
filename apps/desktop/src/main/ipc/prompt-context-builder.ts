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
  type PromptSourceFacts,
} from '@hairuibo/prompt-engine';
import type { PromptWorkspaceDependencies } from './prompt-workspace-dependencies';
import { REFERENCE_TABLES, type ReferenceTable } from '@hairuibo/ipc-contracts';
import { trackForProfile } from '../reference-library/format-track';
import { briefLibraryContext } from '../reference-library/brief-retrieval';
import { withCharacterReferenceAssets } from './prompt-character-assets';

const isReferenceTable = (value: string): value is ReferenceTable =>
  (REFERENCE_TABLES as readonly string[]).includes(value);

/** Scopes scene-wide resolved characters down to the union of characters belonging to one or more Portfolio segments. */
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

/** Scopes scene-wide resolved characters down to the characters belonging to one Portfolio segment. */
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
    'readers' | 'media' | 'referenceLibrary' | 'referenceTrack' | 'customLibrary' | 'production'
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
  if (state.input.kind === 'SCRIPT') {
    const targetSegIds = state.input.portfolioSegmentIds?.length
      ? state.input.portfolioSegmentIds
      : state.input.portfolioSegmentId
        ? [state.input.portfolioSegmentId]
        : [];
    if (targetSegIds.length > 0) {
      state.selection = scopeSelectionToPortfolioSegments(
        state.projectId,
        targetSegIds,
        state.selection,
        deps.production?.(),
        deps.readers,
      );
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
  const sourced = withCharacterReferenceAssets(
    state.projectId,
    { ...draft, selection: state.selection },
    deps.readers,
    searchText,
    sceneContext,
  );
  state.selection = sourced.selection;
  state.assetSelections = sourced.assetSelections;
  state.materialPlacements = sourced.materialPlacements;
  const portfolioShotId = state.input.kind === 'SCRIPT' ? state.input.portfolioShotId : undefined;
  const facts = portfolioShotId
    ? readPromptFactsSync(state.projectId, state.selection, deps.readers, { portfolioShotId })
    : readPromptFactsSync(state.projectId, state.selection, deps.readers);
  state.sourceFactsFingerprint = createPromptSourceFingerprint(facts, state.input, state.controls);
  validatePromptContextInput(state.input, state.configuration, state.controls, {
    allowEmptyNaturalLanguage: true,
  });
  // Clearing a Script source must persist even when its optional direction was empty.
  // An empty draft can be saved, but has no generation/compilation context.
  if (state.input.kind === 'NATURAL_LANGUAGE' && !state.input.text.trim()) {
    state.context = null;
    state.director = null;
    state.history = { ...state.history, needsRegeneration: state.history.core.versions.length > 0 };
    check(state);
    return state;
  }
  // the reference library entries + work entries + global custom entries matching the brief/script become sourced facts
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
  const mergedLibrary: PromptLibraryContext | undefined =
    customFacts.length > 0 || library
      ? {
          ...(library ?? { packageVersion: null }),
          entries: [...customFacts, ...(library?.entries ?? [])],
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
  const bridge = await resolvePromptAssets(facts, sourced.assetSelections);
  context = await attachPromptAssets(context, bridge, sourced.materialPlacements, async (id) => {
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
