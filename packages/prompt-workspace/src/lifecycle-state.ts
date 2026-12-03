import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ProjectLifecycleRemap } from '@hairuibo/project-core';
import type { PromptFactSelection } from '@hairuibo/prompt-domain';
import { assertWorkspaceStateShape } from './state-validation';
import type { PromptWorkspaceState } from './workspace-state';

function mapped(remap: ProjectLifecycleRemap, table: string, value: string): string {
  const id = remap.id(table, value);
  if (typeof id !== 'string')
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_PERSISTENCE_INVALID,
      'Invalid prompt source remap.',
    );
  return id;
}

function selectionForCopy(
  source: PromptFactSelection,
  remap: ProjectLifecycleRemap,
): PromptFactSelection {
  const result = globalThis.structuredClone(source);
  for (const [field, table] of [
    ['storyId', 't_story'],
    ['sceneId', 't_story_scene'],
    ['scriptId', 't_script_document'],
    ['locationId', 't_location'],
  ] as const) {
    const id = result[field];
    if (id !== undefined) result[field] = mapped(remap, table, id);
  }
  result.characters = result.characters.map((item) => ({
    characterId: mapped(remap, 't_character', item.characterId),
    ...(item.stateId !== undefined
      ? { stateId: mapped(remap, 't_character_state', item.stateId) }
      : {}),
  }));
  result.assets = result.assets.map((id) => mapped(remap, 't_asset', id));
  for (const [field, table] of [
    ['anchorIds', 't_spatial_anchor'],
    ['blockingPresetIds', 't_blocking_preset'],
    ['placeIds', 't_place'],
    ['routeIds', 't_route'],
  ] as const) {
    const ids = result[field];
    if (ids !== undefined) result[field] = ids.map((id) => mapped(remap, table, id));
  }
  // Global reusable library IDs and authored text remain original source provenance.
  return result;
}

export function rebindCopiedWorkspace(
  value: unknown,
  remap: ProjectLifecycleRemap,
): PromptWorkspaceState {
  assertWorkspaceStateShape(value, remap.sourceProjectId);
  const state = globalThis.structuredClone(value);
  state.originProjectId ??= remap.sourceProjectId;
  if (remap.sourceProjectId !== state.originProjectId) {
    state.previousProjectIds = [...new Set([...(state.previousProjectIds ?? []), remap.sourceProjectId])];
  }
  state.projectId = remap.targetProjectId;
  if (state.director) delete state.director.portfolioFill;
  state.selection = selectionForCopy(state.selection, remap);
  if (state.input.kind === 'SCRIPT' && state.input.sceneHeadingBlockId !== undefined)
    state.input = {
      ...state.input,
      sceneHeadingBlockId: mapped(remap, 't_script_block', state.input.sceneHeadingBlockId),
    };
  if (state.input.kind === 'SCRIPT' && state.input.portfolioUnit)
    state.input = {
      ...state.input,
      portfolioUnit: {
        ...state.input.portfolioUnit,
        id: mapped(
          remap,
          state.input.portfolioUnit.kind === 'SCENE' ? 't_story_scene' : 't_story_act',
          state.input.portfolioUnit.id,
        ),
      },
    };
  state.assetSelections = state.assetSelections?.map((reference) => {
    const table = {
      asset: 't_asset',
      character: 't_character',
      scene: 't_story_scene',
      location: 't_location',
      action: null,
      expression: null,
    }[reference.owner];
    return {
      ...reference,
      id: table ? mapped(remap, table, reference.id) : reference.id,
      ...(reference.subjectBindings
        ? {
            subjectBindings: reference.subjectBindings.map((id) =>
              mapped(remap, 't_character', id),
            ),
          }
        : {}),
    };
  });
  state.materialPlacements = state.materialPlacements?.map((placement) => ({
    ...placement,
    materialId: mapped(remap, 't_asset', placement.materialId),
  }));
  state.history.core.versions = state.history.core.versions.map((version) => ({
    ...version,
    stale: true,
    status: 'stale',
  }));
  for (const origin of Object.values(state.history.origins))
    origin.projectId = remap.targetProjectId;
  state.history.needsRegeneration = state.history.core.versions.length > 0;
  return state;
}
