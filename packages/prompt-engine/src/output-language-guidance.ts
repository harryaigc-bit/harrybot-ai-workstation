import {
  recommendedFinalOutputLanguageForModel,
  resolvePromptOutputLanguages,
  type PromptOutputLanguages,
} from '@hairuibo/prompt-domain';

export interface OutputLanguageGuidanceOptions {
  readonly targetModel?: string;
  readonly creativeProfile?: 'MOVIE' | 'SHORT_DRAMA';
}

/** The existing generation returns the selected language directly. No translation or second version. */
export function withOutputLanguageGuidance<
  T extends {
    purpose: string;
    prompt: string;
    systemPrompt?: string;
    metadata?: Readonly<Record<string, unknown>>;
  },
>(request: T, selected?: PromptOutputLanguages, options?: OutputLanguageGuidanceOptions): T {
  if (
    request.metadata?.['stage'] === 'semantic_envelope' ||
    request.metadata?.['stage'] === 'segmentation'
  )
    return request;
  const all = ['quick_generate', 'director_plan', 'precision_plan', 'repair'].includes(
    request.purpose,
  );
  if (!all && !['story_analyze', 'emotion_direct', 'storyboard_plan'].includes(request.purpose))
    return request;
  const languages = selected
    ? resolvePromptOutputLanguages(selected)
    : resolvePromptOutputLanguages({
        final: recommendedFinalOutputLanguageForModel(options?.targetModel ?? ''),
        dimensions: 'zh',
        emotion: 'zh',
      });
  const shortDramaCompact = options?.creativeProfile === 'SHORT_DRAMA';
  const label = (value: 'zh' | 'en'): string => (value === 'zh' ? 'Simplified Chinese' : 'English');
  const rules = [
    'HOST OUTPUT LANGUAGES — Generate directly in the selected language for each owned field. Do not return bilingual versions. Do not draft in another language for later translation.',
    ...(shortDramaCompact
      ? [
          'SHORT_DRAMA COMPACT MODE (shortDramaCompact=true): Keep beats crisp, omit redundant analytical padding, and foreground decisive visual action, dialogue, and emotional turns.',
        ]
      : []),
    ...(all || request.purpose === 'story_analyze'
      ? [
          `eightDimensions / directorAnalysis: ${label(languages.dimensions)}. All descriptive scalar values and array entries in every eightDimensions object must use this language.`,
        ]
      : []),
    ...(all || request.purpose === 'emotion_direct'
      ? [
          `emotionArcs: ${label(languages.emotion)}. Use it for emotion, trigger, externalExpression and internalState.`,
        ]
      : []),
    ...(all || request.purpose === 'storyboard_plan'
      ? [
          `segments / shots: ${label(languages.final)}. Use it for narrativePurpose, summary, observable actions, environment, performance, camera descriptions, lighting, soundscape, music and start/end-state descriptions. These feed the final prompt.`,
          'ACTOR ATTRIBUTION: Keep the existing string-array schema. Prefix each subjectActions, expressions, gaze and breathing entry belonging to a known subject with its exact stable source ID, in the form sourceId: performance. Copy the COMPLETE source ID exactly; never shorten a UUID to its first eight characters, including in repairs. Use a separate entry per actor; never assign another actor or an animal action to that source ID. An explicitly described unbound actor must use a bracketed role prefix [name]: performance, with the name in the selected final language (for Chinese, [狗]: 动作 or [小女孩]: 动作); do not invent a source ID or an alias such as dog-scene-01. Generic prose prefixes such as 动作: are not actor identities. endState.characters entries must describe only the corresponding subject, not the last action or expression of any other actor. Keep these identities consistent in every stage and repair.',
          ...(languages.final === languages.emotion
            ? [
                'EMOTION EXECUTION CONTRACT: For each shot subject, select its emotion stage at the shot global midpoint (preceding segment durations plus the local shot midpoint). Translate the stage emotion across onset -> peak -> release into escalating concrete physical actions inside shot.expressions, gaze, and body tension rather than repeating verbatim labels across adjacent shots. Keep the performance consistent with the shot actions, time, and user constraints. An emotion label or semanticInput alone does not execute the stage; directorAnalysis, summary, and storyBeats are not shot performance. During repair, fix the shot execution fields, not only the analysis. Do not invent dialogue or actions to satisfy a label.',
              ]
            : []),
          ...(languages.final === 'zh'
            ? [
                'CONTINUITY EXECUTION CONTRACT: The program may split shots into physical segments. At every shot after the first, carry forward the previous end state before changing it. Keep lighting/environment descriptions identical when the actual conditions do not change; do not vary synonyms or add a new light setup per shot. For lighting specifically, copy the entire previous shot lighting array byte-for-byte if the physical light does not change. Reframing, focus changes, a different actor entering frame, or a more emotional beat do not by themselves change that light. For an actual new light condition, describe its observable transition inside shot.lighting, for example “光线逐渐从[原受光]变为[新受光]”; merely naming a warmer color, a backlight, or a silhouette is insufficient. endState must preserve the resulting complete lighting condition. Character endState.pose describes the final posture, not the history of earlier actions. For an actual expression change, describe the visible transition in shot.expressions, e.g. “表情逐渐从[前一表情]变为[当前表情]”; for a gaze change write the visible action in shot.gaze, e.g. “将目光从[原目标]移开，看向[新目标]”. Describe a framing or camera change in cameraMovement with the actual camera operation, e.g. “镜头切至[新景别]” or “镜头从[起点]推进至[终点]”, rather than only naming the new static state. For an actual lighting change, explain how the 灯光 changes in shot.lighting. Pose/object changes must likewise have actual actions in subjectActions. Keep startState consistent with the previous endState. A transition explanation in analysis, summary or semanticInput is insufficient. These are performance instructions, not permission to change the story, insert new events, or remove its emotions.',
              ]
            : []),
        ]
      : []),
    ...(all || request.purpose === 'story_analyze'
      ? [`storyBeats descriptions and purposes: ${label(languages.final)}.`]
      : []),
    'These explicit output-language choices override generic Chinese-only or request-language defaults for the fields above. Keep JSON keys, protocol enums, source IDs, subject identities, supplied dialogue/visible-text literals, references and all numeric times unchanged. Do not introduce fields outside this stage contract.',
  ].join('\n');
  return {
    ...request,
    systemPrompt:
      `${request.systemPrompt ?? ''}\n\nGenerate directly in the field languages specified by HOST OUTPUT LANGUAGES in the user message. Those explicit language and execution contracts override generic defaults; preserve stage ownership and source facts.`.trim(),
    prompt: `${rules}\n\n${request.prompt}`,
  };
}
