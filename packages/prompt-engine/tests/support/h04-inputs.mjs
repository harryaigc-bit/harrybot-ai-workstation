// Deterministic public transport inputs; no Core implementation import.
export function context(mode = 't2v', intent = 'editing') {
  const asset = (id, kind, extra = {}) => ({
    materialId: id,
    kind,
    description: id,
    subjectBindings: ['character-1'],
    ...extra,
  });
  const byMode = {
    t2v: {},
    i2v: { inputImage: asset('input', 'image') },
    fl2v: { firstFrame: asset('first', 'image'), lastFrame: asset('last', 'image') },
    r2v: { referenceImages: [asset('picture', 'image')] },
    v2v: { sourceVideo: asset('source', 'video', { sourceVideoUsage: intent }) },
    rv2v: {
      sourceVideo: asset('source', 'video', { sourceVideoUsage: intent }),
      referenceImages: [asset('picture', 'image')],
      referenceAudios: [asset('audio', 'audio')],
    },
  };
  return {
    platformId: 'minimax-h3',
    generationMode: mode,
    taskIntent: intent,
    skillId: 'director',
    creationText: '虚构人物在雨棚下阅读消息后，将手机收入口袋，等待再决定。',
    targetDuration: 61,
    project: { id: 'project-1', name: 'Project' },
    chapter: { id: 'scene-1', name: 'Scene', index: 1 },
    characters: [
      {
        characterId: 'character-1',
        displayName: '林岚',
        clothing: '外套',
        currentState: '阅读消息',
      },
    ],
    materials: byMode[mode],
    databaseContext: { idioms: [], actions: [], expressions: [], dialogueCases: [] },
    userConstraints: { required: ['将手机收入口袋'], forbidden: ['哭泣'] },
  };
}
export function neutralFixturePlan() {
  return {
    directorAnalysis: '通过观察动作呈现人物等待。',
    storyBeats: [
      {
        id: 'beat-1',
        order: 1,
        description: '阅读消息后将手机收入口袋',
        purpose: '保留人物选择',
        involvedSubjects: ['<Subject 1>'],
        estimatedDuration: 61,
      },
    ],
    segments: [
      {
        segmentIndex: 1,
        duration: 61,
        taskRelationships: ['reference_generation'],
        taskType: 'reference_generation',
        narrativePurpose: '保留选择',
        summary: '阅读消息后将手机收入口袋',
        storyBeatIds: ['beat-1'],
        boundaryReason: '完整等待动作',
        materialIds: [],
        retentionAnalysis: [],
        shots: [
          {
            id: 'shot-1',
            startTime: 0,
            endTime: 61,
            shotSize: '中景',
            cameraMovement: '固定',
            composition: '保留人物和手机可见',
            subjects: ['<Subject 1>'],
            subjectActions: ['阅读消息后将手机收入口袋，安静等待'],
            expressions: ['克制'],
            gaze: ['看向手机'],
            breathing: ['自然呼吸'],
            environment: '雨夜站台',
            lighting: ['站台灯'],
            audio: { ambience: ['雨声'] },
            endState: '安静等待',
          },
        ],
        endState: {
          characters: [
            {
              subjectId: '<Subject 1>',
              pose: '安静等待',
              clothingState: '外套',
              emotionalState: '克制',
            },
          ],
        },
        overallSoundscape: '雨声',
        nonNarrativeMusic: '无',
      },
    ],
  };
}

export class DeterministicPlanningModel {
  requests = [];
  async parsePlanningRequest(c) {
    return {
      schemaVersion: 'hairuibo-int01-planning-request-envelope/1',
      requestId: 'H04-EXTERNAL',
      source: { kind: 'primary_planning_parser' },
      parserConfidence: 1,
      userText: c.creationText,
      rawTextFingerprint: 'sha256:' + '0'.repeat(64),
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
          characterId: 'character-1',
          subjectType: 'fictional_character',
          physicalConstraints: [],
          vocalConstraints: [],
          consentConstraints: [],
        },
      ],
      userPremises: [],
      observableEvidence: [
        {
          evidenceId: 'EV1',
          characterId: 'character-1',
          dimension: 'dialogue',
          label: 'response_delay',
        },
      ],
      sceneContext: {
        sceneTags: [
          'shot_size_function',
          'information_priority',
          'dialogue',
          'reaction_coverage',
          'tempo_rhythm',
          'd6',
        ],
        relationshipTags: [],
        emotionTags: [],
        beats: [{ beatId: 'B1', order: 1 }],
      },
      requestedOutputs: ['directing_strategy', 'alternatives', 'observable_performance'],
      planningDepth: 'normal',
      planningLevel: 'SHOT',
      directingIntent: { cameraIntent: true },
      domainActivationHints: {},
      ambiguity: { level: 'none', fields: [] },
      requiresClarification: false,
    };
  }
  async generate(request) {
    this.requests.push(structuredClone(request));
    if (['h3_render', 'repair'].includes(request.purpose)) return { data: {} };
    if (request.purpose === 'emotion_direct') return { data: { emotionArcs: [] } };
    const plan = neutralFixturePlan();
    // knowledge selections are taken only from qualified Core planning request data.
    const marker = 'Qualified model-neutral Director Planning input (not final prompt text):\n';
    const at = request.prompt.lastIndexOf(marker);
    if (at >= 0) {
      const knowledge = JSON.parse(
        request.prompt
          .slice(at + marker.length)
          .split('\n\nCreative Strategy Sidecar (planning only):\n')[0],
      );
      plan.knowledgeDecisionIds = knowledge.directingOptions
        .filter((d) => d.strategy.framing?.length)
        .map((d) => d.decisionId);
    }
    return {
      data:
        request.purpose === 'quick_generate'
          ? { plan, knowledgeDecisionIds: plan.knowledgeDecisionIds }
          : plan,
    };
  }
}
