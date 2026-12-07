import {
  validatePromptFactSelection,
  type PromptFactSelection,
  type PromptSourceSnapshot,
} from '@hairuibo/prompt-domain';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { M08PromptFactReaders, PromptSourceFacts } from './fact-contract';
import { assertPromptOwnership, missingPromptSource, promptSnapshot } from './fact-validation';
import { projectPromptFacts } from './fact-projection';

/** Synchronous M08 getters complete in one event-loop turn; no planning runs here. */
export async function readPromptFacts(
  projectId: string,
  input: PromptFactSelection,
  readers: M08PromptFactReaders,
  options?: { readonly portfolioShotId?: string },
): Promise<PromptSourceFacts> {
  return readPromptFactsSync(projectId, input, readers, options);
}

/** The same scoped read, also available inside a synchronous commit guard. */
export function readPromptFactsSync(
  projectId: string,
  input: PromptFactSelection,
  readers: M08PromptFactReaders,
  options?: { readonly portfolioShotId?: string },
): PromptSourceFacts {
  const selected = validatePromptFactSelection(projectId, input);
  const library = <T>(
    owner: string,
    id: string,
    revision: string | number | null,
    value: T,
    units?: Record<string, string | null>,
  ): PromptSourceSnapshot<T> => {
    const source = readers.librarySource?.(owner, id);
    if (
      source &&
      (source.sourceId !== id || (source.projectId !== null && source.projectId !== projectId))
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Portable library source belongs to another Project.',
      );
    const snapshot = promptSnapshot(
      owner,
      id,
      source?.projectId ?? null,
      source?.revision ?? revision,
      value,
      units,
    );
    if (source) snapshot.source = { ...source, ...(units ? { units } : {}) };
    return snapshot;
  };
  const project = readers.project(projectId);
  if (!project || project.deletedAt !== null) missingPromptSource('Project');
  assertPromptOwnership(project.id, project.id, projectId, projectId);
  const facts: PromptSourceFacts = {
    project: promptSnapshot('Project', project.id, projectId, project.updatedAt, project),
    characters: [],
    assets: [],
    expressions: [],
    actions: [],
    dialogues: [],
    idioms: [],
    anchors: [],
    blocking: [],
    places: [],
    routes: [],
    requiredFacts: selected.requiredFacts ?? [],
  };
  if (selected.storyId) {
    const story = readers.story(selected.storyId, projectId);
    assertPromptOwnership(story.id, story.projectId, selected.storyId, projectId);
    facts.story = promptSnapshot('Story', story.id, projectId, story.updatedAt, story);
  }
  if (selected.sceneId) {
    const scene = readers.scene(selected.sceneId, projectId);
    assertPromptOwnership(scene.id, scene.projectId, selected.sceneId, projectId);
    facts.scene = promptSnapshot('Scene', scene.id, projectId, scene.updatedAt, scene);
    const environment = readers.environment(scene.id, projectId);
    if (environment) {
      assertPromptOwnership(environment.sceneId, environment.projectId, scene.id, projectId);
      facts.environment = promptSnapshot(
        'SceneEnvironment',
        environment.id,
        projectId,
        environment.updatedAt,
        environment,
      );
    }
    const dpLock = readers.sceneDpLock?.(scene.id, projectId) ?? null;
    // [FIX-3a] Omit `dpLock` key entirely when absent or disabled so legacy project hashes never drift.
    if (dpLock && dpLock.enabled) {
      assertPromptOwnership(dpLock.sceneId, dpLock.projectId, scene.id, projectId);
      facts.dpLock = promptSnapshot('SceneDpLock', dpLock.id, projectId, dpLock.updatedAt, dpLock);
    }
  }
  if (selected.scriptId) {
    const script = readers.script(selected.scriptId, projectId);
    assertPromptOwnership(
      script.document.id,
      script.document.projectId,
      selected.scriptId,
      projectId,
    );
    if (facts.story && script.document.storyId !== facts.story.value.id) {
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Selected Script and Story do not match.',
      );
    }
    facts.script = promptSnapshot(
      'Screenplay',
      script.document.id,
      projectId,
      script.document.contentVersion,
      script,
    );
  }
  if (selected.locationId) {
    const location = readers.location(selected.locationId, projectId);
    assertPromptOwnership(location.id, location.projectId, selected.locationId, projectId);
    if (facts.scene?.value.locationId && facts.scene.value.locationId !== location.id) {
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Selected Scene and Location do not match.',
      );
    }
    facts.location = promptSnapshot(
      'Location',
      location.id,
      projectId,
      location.updatedAt,
      location,
      { coordinates: 'local_meters', orientation: 'degrees' },
    );
  }
  facts.characters = selected.characters.map(({ characterId, stateId }) => {
    const value = readers.character(projectId, characterId, stateId);
    assertPromptOwnership(value.character.id, value.character.projectId, characterId, projectId);
    assertPromptOwnership(value.state.characterId, value.state.projectId, characterId, projectId);
    if (
      (stateId && value.state.id !== stateId) ||
      value.effective.characterId !== characterId ||
      value.effective.stateId !== value.state.id
    ) {
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Selected Character state does not match.',
      );
    }
    const allStates = value.allStates ?? readers.characterStates?.(projectId, characterId);
    const timelineEvents =
      value.timelineEvents ?? readers.characterTimelineEvents?.(projectId, characterId);
    return promptSnapshot('Character', characterId, projectId, value.state.updatedAt, {
      ...value,
      ...(allStates ? { allStates } : {}),
      ...(timelineEvents ? { timelineEvents } : {}),
    });
  });
  facts.assets = selected.assets.map((id) => {
    const value = readers.asset(projectId, id);
    assertPromptOwnership(value.asset.assetId, value.asset.projectId, id, projectId);
    if (value.asset.currentVersionId && !value.version) missingPromptSource('AssetVersion');
    if (
      value.version &&
      (value.version.assetId !== id || value.version.id !== value.asset.currentVersionId)
    ) {
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Selected Asset version does not belong to the Asset.',
      );
    }
    return promptSnapshot('Asset', id, projectId, value.asset.hashSha256, value, {
      duration: 'milliseconds',
    });
  });
  for (const id of selected.anchorIds ?? []) {
    const value = readers.anchor(id, projectId);
    assertPromptOwnership(value.id, value.projectId, id, projectId);
    facts.anchors.push(
      promptSnapshot('SpatialAnchor', id, projectId, value.updatedAt, value, {
        coordinates: 'local_meters',
        orientation: 'degrees',
      }),
    );
  }
  for (const id of selected.blockingPresetIds ?? []) {
    const value = readers.blocking(id, projectId);
    assertPromptOwnership(value.id, value.projectId, id, projectId);
    facts.blocking.push(promptSnapshot('BlockingPreset', id, projectId, value.updatedAt, value));
  }
  for (const id of selected.placeIds ?? []) {
    const value = readers.place(id, projectId);
    assertPromptOwnership(value.id, value.projectId, id, projectId);
    facts.places.push(promptSnapshot('Place', id, projectId, value.updatedAt, value));
  }
  for (const id of selected.routeIds ?? []) {
    const value = readers.route(id, projectId);
    assertPromptOwnership(value.route.id, value.route.projectId, id, projectId);
    facts.routes.push(
      promptSnapshot('Route', id, projectId, value.route.updatedAt, value, { distance: 'meters' }),
    );
  }
  for (const id of selected.expressionIds ?? []) {
    const value = readers.expression(id);
    if (value.performance.expressionId !== id || (value.expression && value.expression.id !== id))
      missingPromptSource('Expression');
    if (
      value.expression &&
      value.entry &&
      (value.expression.entryId !== value.entry.id || value.entry.entryType !== 'EXPRESSION')
    ) {
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Selected Expression and its parent entry do not match.',
      );
    }
    facts.expressions.push(
      library('Expression', id, value.expression?.updatedAt ?? null, value, {
        auIntensity: 'normalized_0_1',
        phaseDuration: null,
      }),
    );
  }
  for (const id of selected.actionSequenceIds ?? []) {
    const value = readers.action(id);
    if (!value || value.sequence.id !== id) missingPromptSource('ActionSequence');
    facts.actions.push(
      library('ActionSequence', id, value.sequence.updatedAt, value, {
        timeline: 'milliseconds',
      }),
    );
  }
  for (const id of selected.dialogueCaseIds ?? []) {
    const value = readers.dialogue(id);
    if (value.dialogueCase.id !== id) missingPromptSource('DialogueCase');
    facts.dialogues.push(library('DialogueCase', id, value.dialogueCase.updatedAt, value));
  }
  for (const id of selected.idiomEntryIds ?? []) {
    const value = readers.idiom(id);
    if (value.id !== id) missingPromptSource('DatabaseEntry');
    facts.idioms.push(library('DatabaseEntry', id, value.updatedAt, value));
  }
  if (options?.portfolioShotId && readers.portfolioSetup) {
    const setup = readers.portfolioSetup(projectId, options.portfolioShotId);
    if (setup) {
      facts.setupSpec = promptSnapshot('PortfolioSetup', setup.shotId, projectId, null, setup);
    }
  }
  const requiredGaps = projectPromptFacts(facts).gaps.filter((gap) => gap.required);
  if (requiredGaps.length)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_REQUIRED_GAP,
      'Required source facts cannot be represented safely.',
      { fields: requiredGaps.map((gap) => gap.field) },
    );
  return facts;
}

export { projectPromptFacts } from './fact-projection';
