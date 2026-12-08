import { generateUuid } from '@hairuibo/database';
import type {
  AICapabilityGateway,
  AITaskType,
  AIAnalysisRequest,
  AIAnalysisResult,
  AIModelCapability,
} from '@hairuibo/shared-types';
import type {
  DialogueAnalysisResult,
  ParticipantCandidate,
  TurnCandidate,
  ResponseRelation,
} from './dialogue-analysis-types';
export const DIALOGUE_ANALYSIS_TASK_TYPE: AITaskType = 'DIALOGUE_ANALYSIS';
export function parseDialogueAnalysisResult(result: AIAnalysisResult): DialogueAnalysisResult {
  const data = result.data as Record<string, unknown>;
  return {
    participantCandidates: (data['participantCandidates'] ?? []) as ParticipantCandidate[],
    turnCandidates: (data['turnCandidates'] ?? []) as TurnCandidate[],
    responseRelations: (data['responseRelations'] ?? []) as ResponseRelation[],
    warnings: result.warnings,
    providerTraceId: result.providerTraceId,
    modelProfileId: result.modelProfileId,
    providerMetadata: result.providerMetadata,
  };
}
export class MockAICapabilityGateway implements AICapabilityGateway {
  readonly name = 'MockAICapabilityGateway';
  readonly capabilities: readonly AIModelCapability[] = [
    'SPEECH_RECOGNITION',
    'TEXT_GENERATION',
    'STRUCTURED_OUTPUT',
  ];
  async executeTask(taskType: AITaskType, request: AIAnalysisRequest): Promise<AIAnalysisResult> {
    if (taskType !== 'DIALOGUE_ANALYSIS') {
      throw new Error(`MockAICapabilityGateway: unsupported task type: ${taskType}`);
    }
    const participantCandidates = this.generateMockParticipants(request);
    const turnCandidates = this.generateMockTurns(request, participantCandidates);
    const responseRelations = this.generateMockRelations(turnCandidates);
    const dialogueResult: DialogueAnalysisResult = {
      participantCandidates,
      turnCandidates,
      responseRelations,
      warnings: ['Mock AI output — not real analysis'],
      providerTraceId: `mock-${generateUuid()}`,
      modelProfileId: 'mock-model-profile',
      providerMetadata: null,
    };
    return {
      warnings: dialogueResult.warnings,
      providerTraceId: dialogueResult.providerTraceId,
      modelProfileId: dialogueResult.modelProfileId,
      providerMetadata: dialogueResult.providerMetadata,
      data: {
        participantCandidates: dialogueResult.participantCandidates,
        turnCandidates: dialogueResult.turnCandidates,
        responseRelations: dialogueResult.responseRelations,
      },
    };
  }
  private generateMockParticipants(request: AIAnalysisRequest): ParticipantCandidate[] {
    const intent = (request.data['analysisIntent'] ?? 'FULL_ANALYSIS') as string;
    const count = intent === 'PARTICIPANT_IDENTIFICATION' ? 3 : 2;
    const participants: ParticipantCandidate[] = [];
    for (let i = 0; i < count; i++) {
      participants.push({
        candidateId: generateUuid(),
        slotId: `participant-${i + 1}`,
        role: i === 0 ? 'SPEAKER' : 'LISTENER',
        label: `Mock Participant ${i + 1}`,
        confidence: 0.85 - i * 0.1,
      });
    }
    return participants;
  }
  private generateMockTurns(
    request: AIAnalysisRequest,
    participants: ParticipantCandidate[],
  ): TurnCandidate[] {
    const intent = (request.data['analysisIntent'] ?? 'FULL_ANALYSIS') as string;
    const count = intent === 'TURN_SEGMENTATION' ? 5 : 3;
    const turns: TurnCandidate[] = [];
    for (let i = 0; i < count; i++) {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const speaker = participants[i % participants.length]!;
      turns.push({
        candidateId: generateUuid(),
        index: i,
        speakerSlotId: speaker.slotId,
        text: `[Mock Turn ${i + 1}] Dialogue text for analysis of asset ${request.sourceAssetRef ?? 'unknown'}`,
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        responseToCandidateId: i > 0 ? turns[i - 1]!.candidateId : null,
        speechSpeed: 1.0,
        pause: i > 0 ? 0.5 : null,
        actionRef: null,
        expressionRef: null,
        confidence: 0.8 - i * 0.05,
      });
    }
    return turns;
  }
  private generateMockRelations(turns: TurnCandidate[]): ResponseRelation[] {
    const relations: ResponseRelation[] = [];
    for (let i = 1; i < turns.length; i++) {
      relations.push({
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        fromCandidateId: turns[i]!.candidateId,
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        toCandidateId: turns[i - 1]!.candidateId,
        relationType: i % 2 === 0 ? 'ANSWER' : 'FOLLOW_UP',
      });
    }
    return relations;
  }
}
export type DialogueAnalysisGateway = AICapabilityGateway;
export const MockDialogueAnalysisGateway = MockAICapabilityGateway;
