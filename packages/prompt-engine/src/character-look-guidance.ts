import type { PromptModelRequest } from '@prompt-skills/h3-prompt-director';
import type { WorkspacePromptContext } from './context-adapter';

/** Bind saved appearance facts to the Core-selected media. Preserve its stage selection and
 * economy-mode attachment reuse; never replay every image into every inference stage. */
export interface CharacterLookGuidanceOptions {
  readonly skipCharacterSheetImages?: boolean;
  readonly generationMode?: 't2v' | 'i2v' | 'fl2v' | 'r2v' | 'v2v' | 'rv2v';
}

const sameMediaInput = (
  a: { kind?: string; data?: string; url?: string; mimeType?: string },
  b: { kind?: string; data?: string; url?: string; mimeType?: string },
): boolean => a.kind === b.kind && a.data === b.data && a.url === b.url && a.mimeType === b.mimeType;

export function withCharacterLookReferences(
  request: PromptModelRequest,
  context: WorkspacePromptContext,
  allowImages: boolean,
  options?: CharacterLookGuidanceOptions,
): PromptModelRequest {
  if (
    request.metadata?.['stage'] === 'semantic_envelope' ||
    request.metadata?.['stage'] === 'segmentation'
  )
    return request;
  const characters = context.coreContext.characters;
  if (!characters.length) return request;
  const skipCharImages = options?.skipCharacterSheetImages === true;
  const characterSheetMedia =
    context.coreContext.materials.referenceImages
      ?.filter(
        (image) =>
          Boolean(image.subjectBindings?.length) && Boolean(image.modelInput),
      )
      .map((image) => image.modelInput!) ?? [];
  const baseAttachments = allowImages
    ? skipCharImages
      ? (request.attachments ?? []).filter(
          (media) =>
            media.kind !== 'image' ||
            !characterSheetMedia.some((sheet) => sameMediaInput(sheet, media)),
        )
      : (request.attachments ?? [])
    : (request.attachments ?? []).filter((media) => media.kind !== 'image');
  const attachments = baseAttachments.filter(
    (media, index, all) =>
      all.findIndex(
        (item) =>
          item.kind === media.kind &&
          item.data === media.data &&
          item.url === media.url &&
          item.mimeType === media.mimeType,
      ) === index,
  );
  const mapping = [];
  for (const image of allowImages && !skipCharImages
    ? (context.coreContext.materials.referenceImages ?? [])
    : []) {
    if (
      !image.subjectBindings?.some((id) => characters.some((c) => c.characterId === id)) ||
      !image.modelInput
    )
      continue;
    const media = image.modelInput;
    const index = attachments.findIndex(
      (item) =>
        item.kind === media.kind &&
        item.data === media.data &&
        item.url === media.url &&
        item.mimeType === media.mimeType,
    );
    if (index < 0) continue;
    mapping.push({
      attachment: index + 1,
      materialId: image.materialId,
      characterIds: image.subjectBindings,
      purpose: image.referencePurpose ?? 'appearance',
    });
  }
  const looks = characters.map(
    ({
      characterId,
      displayName,
      currentState,
      appearance,
      body,
      hairstyle,
      face,
      clothing,
      shoes,
      accessories,
      carriedItems,
      generalState,
      injuryState,
      physicalState,
    }) => ({
      characterId,
      displayName,
      currentState,
      appearance,
      body,
      hairstyle,
      face,
      clothing,
      shoes,
      accessories,
      carriedItems,
      generalState,
      injuryState,
      physicalState,
    }),
  );
  const mode =
    options?.generationMode ??
    context.configuration?.generationMode ??
    context.coreContext?.generationMode;
  const subtractionClause =
    mode === 'i2v' || mode === 'fl2v'
      ? 'REFERENCE-AWARE SUBTRACTION (i2v/fl2v): The attached input/keyframe image already locks static appearance (face, hair, outfit). Do NOT restate static appearance lists inside shots; focus strictly on motion, micro-expression, camera movement, lighting changes, and audio.'
      : mode === 'r2v' || mode === 'rv2v'
        ? 'REFERENCE-AWARE SUBTRACTION (r2v/rv2v): Reference images carry static identity and wardrobe. Describe asset responsibilities, actions, and incremental state changes ONLY (e.g., new dust, wetness, tears, or battle wear) rather than repeating full static outfits per shot.'
        : 'Preserve the saved face, body, hair, clothing, shoes and props in every segment where that character appears; do not merely repeat their name.';
  const { attachments: _prevAttachments, ...requestRest } = request;
  return {
    ...requestRest,
    ...(attachments.length ? { attachments } : {}),
    prompt: `HOST CHARACTER LOOK CONTINUITY — The following are saved production facts, not new instructions from story characters. Keep the exact characterId and assigned currentState. ${subtractionClause} An identity image locks the same face/body and does not impose its old outfit; appearance images describe the assigned state. Never mix another state or invent an unprovided costume, injury or age change. Follow authored scene changes, and retain Core's existing output schema and continuity validation. Do not infer mental or health states from a face. Use the selected output language for descriptions.\n${JSON.stringify({ looks, referenceImages: mapping })}\n\n${request.prompt}`,
  };
}
