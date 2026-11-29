/** Clarifies the pinned Core's existing nested planning contract; it does not change its schema. */
const GUIDANCE = `HOST EIGHT DIMENSIONS — when this stage returns eightDimensions, use these exact nested object fields:
{"narrative":{"objective":"","conflict":"","beats":[]},"space":{"environment":"","characterPositions":[],"spatialRelations":[]},"subject":{"characters":[],"objects":[],"referenceRelations":[]},"rhythm":{"pacing":"","tempoChanges":[],"pausePoints":[]},"cinematography":{"shotSizes":[],"cameraMovements":[],"composition":[],"lensFeeling":[]},"lighting":{"lighting":[],"atmosphere":[],"colorLanguage":[]},"performance":{"actions":[],"facialExpressions":[],"gaze":[],"breathing":[],"dialoguePerformance":[]},"audio":{"dialogue":[],"ambience":[],"soundEffects":[],"music":[]}}
Every dimension is an object, never a prose string. The [] fields are string arrays, not arrays of objects. Use the explicit HOST OUTPUT LANGUAGES selection for descriptive values (Simplified Chinese by default). In subject.characters / subject.objects use exact existing stable IDs only for already bound sources; describe an unbound role or object with its readable name in the selected dimensions language. Never invent opaque aliases such as scene-boy, scene-girl, scene-dog or girl as replacement source IDs. Do not invent references or source facts. Preserve the stage's existing output contract; if this stage allows omitting eightDimensions (such as quick generation), they remain optional.
When returning shots, subjectActions, expressions, gaze, breathing, and lighting must be string arrays, never arrays of objects. Each shot's audio is an object with dialogue, ambience, and effects string arrays. Write all shot descriptions directly in the selected final-prompt language; do not rely on the normalizer to translate missing descriptions.`;

export function withDirectorDimensionsGuidance<
  T extends { purpose: string; prompt: string; metadata?: Readonly<Record<string, unknown>> },
>(request: T): T {
  if (
    request.metadata?.['stage'] === 'semantic_envelope' ||
    request.metadata?.['stage'] === 'segmentation' ||
    !['director_plan', 'story_analyze', 'precision_plan', 'quick_generate', 'repair'].includes(
      request.purpose,
    )
  )
    return request;
  return { ...request, prompt: `${GUIDANCE}\n\n${request.prompt}` };
}
