import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptSourceId, type PromptSourceProvenance } from '@hairuibo/prompt-domain';
import type { AssetContext, PromptMaterialAsset } from '@prompt-skills/h3-prompt-director';
import { loadDirectorCore, type DirectorCorePublicApi } from './core-loader';
import type { PromptSourceFacts } from './fact-contract';

import type { PromptAssetSelection } from '@hairuibo/prompt-domain';
export type { PromptAssetSelection } from '@hairuibo/prompt-domain';
export interface PromptAssetBridge {
  assetContext: AssetContext;
  sourceProvenance: PromptSourceProvenance[];
  materials: PromptMaterialAsset[];
}

function invalid(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_INVALID_SELECTION,
    'Invalid bounded neutral asset selection.',
  );
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateSelection(
  value: unknown,
  core: DirectorCorePublicApi,
): asserts value is PromptAssetSelection {
  if (
    !record(value) ||
    Object.keys(value).some(
      (key) => !['owner', 'id', 'type', 'role', 'subjectBindings'].includes(key),
    )
  )
    invalid();
  if (
    typeof value['owner'] !== 'string' ||
    !['asset', 'character', 'scene', 'location', 'action', 'expression'].includes(value['owner']) ||
    typeof value['id'] !== 'string'
  )
    invalid();
  assertPromptSourceId(value['id'], 'asset reference');
  const role = value['role'];
  if (
    !record(role) ||
    Object.keys(role).some((key) => !['role', 'purpose'].includes(key)) ||
    (typeof role['purpose'] === 'string' && role['purpose'].length > 4000)
  )
    invalid();
  if (
    !core.validateAssetContext({ assets: [{ id: value['id'], type: value['type'], role }] }).valid
  )
    invalid();
  const bindings = value['subjectBindings'];
  if (bindings !== undefined) {
    if (!Array.isArray(bindings) || bindings.length > 100) invalid();
    for (const id of bindings as unknown[]) {
      if (typeof id !== 'string') invalid();
      assertPromptSourceId(id, 'subject binding');
    }
  }
}

function extractAssetMetadataDescription(metadata: unknown): string | null {
  let obj: Record<string, unknown> | null = null;
  if (typeof metadata === 'string') {
    try {
      const parsed: unknown = JSON.parse(metadata);
      if (record(parsed)) obj = parsed;
    } catch {
      return null;
    }
  } else if (record(metadata)) {
    obj = metadata;
  }
  if (!obj) return null;
  for (const key of [
    'generationPrompt',
    'prompt',
    'visualDescription',
    'positivePrompt',
    'caption',
  ]) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

/** Resolves only observed existing owners; no file library, model labels or invented entities. */
export async function resolvePromptAssets(
  facts: PromptSourceFacts,
  selections: unknown,
): Promise<PromptAssetBridge> {
  const core = await loadDirectorCore();
  if (!Array.isArray(selections) || selections.length > 100) invalid();
  const entries: unknown[] = selections;
  const assetContext: AssetContext = { assets: [] };
  const sourceProvenance: PromptSourceProvenance[] = [];
  const materials: PromptMaterialAsset[] = [];
  for (const selection of entries) {
    validateSelection(selection, core);
    let source: PromptSourceProvenance | undefined;
    let label: string | undefined;
    const metadata: Record<string, unknown> = {
      owner: selection.owner,
      subjectBindings: selection.subjectBindings ?? [],
    };
    if (
      (selection.subjectBindings ?? []).some(
        (id) => !facts.characters.some((item) => item.value.character.id === id),
      )
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Reference subject is not a selected Character.',
      );
    if (selection.owner === 'asset') {
      const snapshot = facts.assets.find((item) => item.source.sourceId === selection.id);
      if (snapshot) {
        const value = snapshot.value;
        const asset = value.asset;
        if (
          asset.assetId !== selection.id ||
          asset.projectId !== facts.project.value.id ||
          (value.version &&
            (value.version.assetId !== asset.assetId ||
              value.version.id !== asset.currentVersionId))
        )
          throw new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
            'Reference asset/version belongs to another owner.',
          );
        if (asset.currentVersionId && !value.version)
          throw new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
            'Reference Asset version is missing.',
          );
        if (asset.lifecycleState !== 'ACTIVE' || asset.deletedAt !== null)
          throw new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
            'Reference asset is unavailable.',
          );
        source = snapshot.source;
        label = asset.name;
        Object.assign(metadata, {
          revision: source.revision,
          hashSha256: asset.hashSha256,
          currentVersionId: asset.currentVersionId,
        });
        const kind = asset.mimeType.startsWith('image/')
          ? 'image'
          : asset.mimeType.startsWith('video/')
            ? 'video'
            : asset.mimeType.startsWith('audio/')
              ? 'audio'
              : undefined;
        if (['image', 'video', 'audio'].includes(selection.type) && kind !== selection.type)
          invalid();
        const resolvedDescription =
          asset.description?.trim() || extractAssetMetadataDescription(asset.metadata);
        if (kind)
          materials.push({
            materialId: asset.assetId,
            kind,
            label,
            ...(resolvedDescription ? { description: resolvedDescription } : {}),
            subjectBindings: selection.subjectBindings ?? [],
          });
      }
    } else {
      const candidates =
        selection.owner === 'character'
          ? facts.characters
          : selection.owner === 'scene'
            ? facts.scene
              ? [facts.scene]
              : []
            : selection.owner === 'location'
              ? facts.location
                ? [facts.location]
                : []
              : selection.owner === 'action'
                ? facts.actions
                : facts.expressions;
      const snapshot = candidates.find((item) => item.source.sourceId === selection.id);
      const expected = selection.owner === 'location' ? 'scene' : selection.owner;
      if (selection.type !== expected) invalid();
      if (snapshot) {
        source = snapshot.source;
        if (source.projectId !== null && source.projectId !== facts.project.value.id)
          throw new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
            'Reference source belongs to another Project.',
          );
        Object.assign(metadata, { revision: source.revision, units: source.units });
      }
    }
    if (!source)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
        'Selected neutral reference source is missing.',
      );
    assetContext.assets.push({
      id: selection.id,
      type: selection.type,
      role: globalThis.structuredClone(selection.role),
      source: { sourceType: source.scope === 'GLOBAL' ? 'library' : 'project', id: selection.id },
      metadata: { ...metadata, ...(label !== undefined ? { label } : {}) },
    });
    sourceProvenance.push(globalThis.structuredClone(source));
  }
  if (!core.validateAssetContext(assetContext).valid) invalid();
  return globalThis.structuredClone({ assetContext, sourceProvenance, materials });
}
