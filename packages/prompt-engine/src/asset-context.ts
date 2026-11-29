import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  AssetContext,
  ModelMediaInput,
  PromptMaterialAsset,
  PromptMaterialContext,
} from '@prompt-skills/h3-prompt-director';
import type { WorkspacePromptContext } from './context-adapter';
import type { PromptAssetBridge } from './asset-bridge';
import { loadDirectorCore } from './core-loader';

import type { PromptMaterialPlacement } from '@hairuibo/prompt-domain';
export type { PromptMaterialPlacement } from '@hairuibo/prompt-domain';

export async function attachPromptAssets(
  context: WorkspacePromptContext,
  bridge: PromptAssetBridge,
  placements: PromptMaterialPlacement[],
  readMedia: (id: string) => Promise<ModelMediaInput>,
): Promise<WorkspacePromptContext & { assetContext: AssetContext }> {
  const core = await loadDirectorCore();
  const invalid: () => never = () => {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_INVALID_SELECTION,
      'Every selected medium needs one explicit valid material placement.',
    );
  };
  if (
    !Array.isArray(placements) ||
    placements.length > 100 ||
    placements.length !== bridge.materials.length ||
    new Set(placements.map((item) => item.materialId)).size !== placements.length
  )
    invalid();
  if (!core.validateAssetContext(bridge.assetContext).valid) invalid();
  if (
    bridge.sourceProvenance.some(
      (source) => source.projectId !== null && source.projectId !== context.coreContext.project?.id,
    )
  )
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
      'Asset bridge belongs to another Project.',
    );
  const materials: PromptMaterialContext = {};
  const materialFingerprints: string[] = [];
  for (const placement of placements) {
    const source = bridge.materials.find((item) => item.materialId === placement.materialId);
    if (!source) invalid();
    const imageSlot = ['inputImage', 'firstFrame', 'lastFrame', 'referenceImages'].includes(
      placement.slot,
    );
    const videoSlot = ['sourceVideo', 'referenceVideos'].includes(placement.slot);
    const audioSlot = placement.slot === 'referenceAudios';
    if (
      !(imageSlot || videoSlot || audioSlot) ||
      (imageSlot && source.kind !== 'image') ||
      (videoSlot && source.kind !== 'video') ||
      (audioSlot && source.kind !== 'audio')
    )
      invalid();
    const modelInput = await readMedia(source.materialId);
    if (modelInput.kind !== source.kind)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_INVALID_MEDIA,
        'Transport media kind differs from the sourced medium.',
      );
    const material: PromptMaterialAsset = {
      ...source,
      modelInput,
      ...(placement.referencePurpose !== undefined
        ? { referencePurpose: placement.referencePurpose }
        : {}),
      ...(placement.sourceVideoUsage !== undefined
        ? { sourceVideoUsage: placement.sourceVideoUsage }
        : {}),
    };
    materialFingerprints.push(core.createMaterialSourceFingerprint(material));
    if (placement.slot === 'referenceImages') (materials.referenceImages ??= []).push(material);
    else if (placement.slot === 'referenceVideos')
      (materials.referenceVideos ??= []).push(material);
    else if (placement.slot === 'referenceAudios')
      (materials.referenceAudios ??= []).push(material);
    else {
      if (materials[placement.slot] !== undefined) invalid();
      materials[placement.slot] = material;
    }
  }
  const creationText =
    context.coreContext.creationText +
    '\n\nSourced Director Asset References:\n' +
    JSON.stringify(bridge.assetContext);
  const coreContext = { ...context.coreContext, creationText, materials };
  core.createDirectorIntegrationInput(coreContext);
  const references = bridge.assetContext.assets.map((item) => ({
    id: item.id,
    type: item.type,
    role: item.role,
    source: item.source,
  }));
  return globalThis.structuredClone({
    ...context,
    coreContext,
    assetContext: bridge.assetContext,
    sourceFingerprint: core.directorIRHash({
      source: context.sourceFingerprint,
      references,
      placements,
      materialFingerprints,
    }),
    sourceIds: [
      ...new Set([...context.sourceIds, ...bridge.assetContext.assets.map((item) => item.id)]),
    ],
    sourceProvenance: [...context.sourceProvenance, ...bridge.sourceProvenance],
  });
}
