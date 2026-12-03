import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  assertPromptConfiguration,
  assertPromptSourceId,
  validatePromptFactSelection,
} from '@hairuibo/prompt-domain';
import { loadDirectorCore, validateWorkspaceGenerationPlanning } from '@hairuibo/prompt-engine';
import type { PromptWorkspaceState } from './workspace-state';
import { assertWorkspaceCredentialBoundary } from './credential-boundary';

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function invalid(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_PERSISTENCE_INVALID,
    'Invalid persisted Prompt Workspace contract.',
  );
}

function immutableVersion(value: object): Record<string, unknown> {
  const snapshot: Record<string, unknown> = { ...value };
  delete snapshot['status'];
  delete snapshot['stale'];
  return snapshot;
}

/**
 * What 清除 may change about a version it keeps: its number and its lineage (the deleted parents are gone). The
 * content — prompt, fingerprints, Director IR, context, provenance — must still be the same.
 */
function compactableVersion(value: object): Record<string, unknown> {
  const snapshot = globalThis.structuredClone(immutableVersion(value));
  delete snapshot['version'];
  const legacy = snapshot['legacyVersion'];
  if (record(legacy)) {
    delete legacy['versionNumber'];
    const creation = legacy['creation'];
    if (record(creation))
      for (const key of [
        'versionSource',
        'editSource',
        'parentVersionId',
        'repairSourceVersionId',
        'repairAttempts',
        'repairScope',
      ])
        delete creation[key];
  }
  return snapshot;
}

export interface WorkspaceValidationOptions {
  /**
   * 清除 (the Main process's own compaction of the version history): versions may be deleted and the kept ones
   * renumbered, but never edited. A normal save never has this.
   */
  compactHistory?: boolean;
}

export function assertWorkspaceStateShape(
  value: unknown,
  projectId: string,
): asserts value is PromptWorkspaceState {
  if (!record(value) || value['schemaVersion'] !== 'hairuibo-prompt-workspace/1') invalid();
  if (value['projectId'] !== projectId)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
      'Workspace state belongs to another Project.',
    );
  if (
    !record(value['configuration']) ||
    !record(value['selection']) ||
    !record(value['input']) ||
    !record(value['controls']) ||
    !record(value['history']) ||
    !Array.isArray(value['executionPackages'])
  )
    invalid();
  assertPromptConfiguration(value['configuration']);
  const input = value['input'];
  if (
    (input['kind'] !== 'NATURAL_LANGUAGE' && input['kind'] !== 'SCRIPT') ||
    (input['kind'] === 'NATURAL_LANGUAGE' && typeof input['text'] !== 'string')
  )
    invalid();
  if (value['context'] !== null && !record(value['context'])) invalid();
  if (value['director'] !== null && !record(value['director'])) invalid();
  const history = value['history'];
  if (
    !record(history['core']) ||
    !record(history['origins']) ||
    typeof history['needsRegeneration'] !== 'boolean'
  )
    invalid();
}

export async function validateWorkspaceState(
  state: PromptWorkspaceState,
  previous?: PromptWorkspaceState,
  options: WorkspaceValidationOptions = {},
): Promise<void> {
  validatePromptFactSelection(state.projectId, state.selection);
  if (state.originProjectId !== undefined)
    assertPromptSourceId(state.originProjectId, 'originProjectId');
  if (state.previousProjectIds !== undefined && !Array.isArray(state.previousProjectIds)) invalid();
  for (const id of state.previousProjectIds ?? []) assertPromptSourceId(id, 'previousProjectIds');
  const owners = new Set([state.projectId, state.originProjectId, ...(state.previousProjectIds ?? [])]);
  const core = await loadDirectorCore();
  assertWorkspaceCredentialBoundary(state, core);
  if (!core.validatePromptVersionHistory(state.history.core).valid) invalid();
  if (
    state.history.hiddenVersionIds !== undefined &&
    (!Array.isArray(state.history.hiddenVersionIds) ||
      state.history.hiddenVersionIds.some(
        (id) =>
          typeof id !== 'string' ||
          !state.history.core.versions.some((version) => version.id === id),
      ))
  )
    invalid();
  for (const version of state.history.core.versions) {
    const origin = state.history.origins[version.id];
    if (!origin || origin.projectId !== state.projectId)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Prompt Version origin belongs to another Project.',
      );
    if (origin.generationPlanning)
      await validateWorkspaceGenerationPlanning(origin.generationPlanning);
  }
  if (state.director && !core.validateDirectorIRV2(state.director.planning.directorIR).valid)
    invalid();
  for (const planning of state.director?.generationPlanning ?? [])
    await validateWorkspaceGenerationPlanning(planning, state.director?.context);
  for (const context of [state.context, state.director?.context]) {
    if (!context) continue;
    const owner = context.coreContext.project?.id;
    if (!owner || !owners.has(owner))
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Context belongs to another Project.',
      );
    core.createDirectorIntegrationInput(context.coreContext);
  }
  const packageIds = new Set<string>();
  for (const pkg of state.executionPackages) {
    if (
      !core.validateGenerationExecutionPackage(pkg).valid ||
      !owners.has(pkg.projectId) ||
      packageIds.has(pkg.id) ||
      !state.history.core.versions.some((version) => version.id === pkg.promptVersion.id)
    )
      invalid();
    packageIds.add(pkg.id);
  }
  if (previous) {
    for (const old of previous.history.core.versions) {
      const current = state.history.core.versions.find((item) => item.id === old.id);
      // 清除 may delete a version (an execution package that refers to one is still checked below)
      if (!current && options.compactHistory === true) continue;
      const same = options.compactHistory === true ? compactableVersion : immutableVersion;
      if (
        !current ||
        core.directorIRHash(same(current)) !== core.directorIRHash(same(old)) ||
        core.directorIRHash(state.history.origins[old.id]) !==
          core.directorIRHash(previous.history.origins[old.id])
      )
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_PERSISTENCE_INVALID,
          'Immutable Version history cannot be deleted or overwritten.',
        );
    }
    for (const old of previous.executionPackages) {
      const current = state.executionPackages.find((item) => item.id === old.id);
      if (!current || core.directorIRHash(current) !== core.directorIRHash(old)) invalid();
    }
  }
}
