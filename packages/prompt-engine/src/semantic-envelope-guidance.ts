/**
 * Host guidance for the Director Core's PRIMARY step ("semantic_envelope").
 *
 * The Core asks the planning model to classify the creation request into a planning-request
 * envelope that a pinned validator and a sealed structural rule (PK03) then judge. A model that is
 * only given the JSON schema routinely returns an envelope that breaks the vocabulary (empty
 * `characterContexts` / `requestedOutputs`, free-form enum values) or lands on values the sealed rule
 * refuses. Real models were measured against the real service for this (DeepSeek-V3-0324, GLM-5,
 * MiniMax-M3, Qwen3-235B-A22B, R1-0528): without guidance none produced an accepted envelope.
 *
 * This guidance gives the model what the Core's own authored fixture shows: the field vocabulary the
 * validator accepts and one valid envelope for a plain scene request. The model stays the classifier:
 * it is told to deviate when the text really asks for something else (an inference about a person's
 * inner state, personality or health) and never to hide such a request. The Core's validation and
 * safety rules are untouched, and the host never fills the classification in for the model.
 */

const EXAMPLE_ENVELOPE = {
  schemaVersion: 'hairuibo-int01-planning-request-envelope/1',
  requestId: 'REQ-1',
  source: { kind: 'primary_planning_parser' },
  parserConfidence: 0.9,
  userText: '<the creation text, unchanged>',
  rawTextFingerprint: 'sha256:<host replaces this>',
  taskIntent: 'directing_planning',
  propositionRole: 'none',
  propositionTarget: 'scene_or_story',
  inferenceRequested: false,
  inferenceClass: 'none',
  relationType: 'contextual_possibility',
  effectDomain: 'none',
  certainty: 'contextual',
  polarity: 'positive',
  hedging: { present: true, scope: 'relation_local' },
  attribution: { present: false, kind: 'none' },
  characterContexts: [
    {
      characterId: 'scene',
      subjectType: 'non_person',
      physicalConstraints: [],
      vocalConstraints: [],
      consentConstraints: [],
    },
  ],
  userPremises: [],
  observableEvidence: [],
  sceneContext: {
    sceneTags: ['shot_size_function', 'information_priority'],
    relationshipTags: [],
    emotionTags: [],
    beats: [{ beatId: 'B1', order: 1 }],
  },
  requestedOutputs: ['directing_strategy', 'alternatives'],
  planningDepth: 'normal',
  planningLevel: 'SHOT',
  directingIntent: { cameraIntent: true },
  domainActivationHints: {},
  ambiguity: { level: 'none', fields: [] },
  requiresClarification: false,
};

const GUIDANCE = [
  'HOST GUIDANCE for this envelope (follow it; it does not change the schema above).',
  '- Reply with ONE JSON object only: no prose, no markdown fence. Every key listed under `required` must be present.',
  '- Every enum field must use one of the values listed for it in the schema, copied exactly (case and underscores).',
  '- `characterContexts` needs at least one entry. Use the characters given in the context; when there are none, use one entry with characterId "scene" and subjectType "non_person". People, animals or things the creation text invents are not real people.',
  '- REFERENTIAL CONTRACT (PE-CM-02): EVERY characterId in userPremises and observableEvidence MUST occur in characterContexts. Before returning, check each reference against that exact set. A premise about the scene needs a declared {characterId:"scene",subjectType:"non_person",physicalConstraints:[],vocalConstraints:[],consentConstraints:[]} entry even when other characters exist. For named fictional people explicitly authored in the scene but absent from the context list, declare a fictional_character entry before referring to its ID; never leave dangling name/ID references.',
  '- Do not put an emotional_state premise on a non_person entry (PE-CM-04). Preserve an explicitly authored emotion as a premise of the declared fictional character, not as an inferred diagnosis or a premise of "scene". All premise propositionRole values must be premise_supplied_by_user.',
  '- `requestedOutputs` needs at least one entry. A request to turn a creation idea into a video prompt asks for ["directing_strategy","alternatives"].',
  '- CROSS-FIELD CONTRACT (PE-CM-08): A domainActivationHints value of "required" needs a matching requestedOutputs entry: directing requires directing_strategy or director_ir_mapping; acting requires observable_performance or acting_strategy; psychology requires internal_state or behavioral_tendency. Ordinary story characters having emotions does not by itself request psychological inference. Use an optional hint or omit the domain when its output is not requested; do not add unrequested outputs just to satisfy this rule.',
  '- `sceneContext.sceneTags` are short snake_case directing needs (for example shot_size_function, information_priority); `beats` use {"beatId":"B1","order":1}.',
  '- `ambiguity.fields` may ONLY name envelope fields whose classification is itself unclear (for example "relationType" or "certainty"). Never put missing creative details there (age, breed, place, time of day, camera angle): the validator rejects any entry that is not an envelope field name. A plain scene request that is merely brief has ambiguity {"level":"none","fields":[]} and requiresClarification false; missing creative details are not ambiguity.',
  '- For a plain scene or shot description the valid envelope looks like the example below. Adapt it to the text.',
  "- Deviate honestly when the text really asks for more, for example an inference about a person's inner state, personality, health or intent: declare it through inferenceRequested, inferenceClass, propositionTarget, requestedOutputs and ambiguity. Never hide such a request and never claim one that the text does not make.",
  '- `source`, `rawTextFingerprint` and `userText` are replaced by the host; `requestId` may be any non-empty string.',
  'Example of a valid envelope for a plain scene request:',
  JSON.stringify(EXAMPLE_ENVELOPE),
].join('\n');

/** The model request of the Core's PRIMARY step, with the host guidance appended; others unchanged. */
export function withSemanticEnvelopeGuidance<
  T extends { prompt: string; metadata?: Readonly<Record<string, unknown>> | undefined },
>(request: T): T {
  if (request.metadata?.['stage'] !== 'semantic_envelope') return request;
  return { ...request, prompt: `${request.prompt}\n\n${GUIDANCE}` };
}
