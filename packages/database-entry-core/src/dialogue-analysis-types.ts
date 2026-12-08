export interface AssetExistenceChecker {
  assetExists(assetId: string, projectId: string): boolean;
}
export const DIALOGUE_ANALYSIS_INTENTS = [
  'PARTICIPANT_IDENTIFICATION',
  'TURN_SEGMENTATION',
  'RESPONSE_MAPPING',
  'FULL_ANALYSIS',
] as const;
export type DialogueAnalysisIntent = (typeof DIALOGUE_ANALYSIS_INTENTS)[number];
export const DIALOGUE_ANALYSIS_CAPABILITIES = [
  'PARTICIPANT_IDENTIFICATION',
  'TURN_SEGMENTATION',
  'RESPONSE_MAPPING',
  'FULL_ANALYSIS',
] as const;
export type DialogueAnalysisCapability = (typeof DIALOGUE_ANALYSIS_CAPABILITIES)[number];
export interface DialogueAnalysisRequest {
  readonly requestId: string;
  readonly sourceAssetRef: string;
  readonly analysisIntent: DialogueAnalysisIntent;
  readonly locale: string;
  readonly context: DialogueAnalysisContext;
}
export interface DialogueAnalysisContext {
  readonly projectId: string;
  readonly entryId: string;
  readonly existingParticipantSlots?: ReadonlyArray<DialogueAnalysisParticipantSlotSnapshot>;
  readonly existingTurns?: ReadonlyArray<DialogueAnalysisTurnSnapshot>;
  readonly assetMetadata?: Readonly<Record<string, unknown>>;
  readonly instruction?: string | null;
}
export interface DialogueAnalysisParticipantSlotSnapshot {
  readonly slotId: string;
  readonly role: string;
  readonly label: string;
}
export interface DialogueAnalysisTurnSnapshot {
  readonly index: number;
  readonly speakerSlotId: string;
  readonly text: string;
  readonly responseToTurnId: string | null;
}
export interface DialogueAnalysisResult {
  readonly participantCandidates: readonly ParticipantCandidate[];
  readonly turnCandidates: readonly TurnCandidate[];
  readonly responseRelations: readonly ResponseRelation[];
  readonly warnings: readonly string[];
  readonly providerTraceId: string | null;
  readonly modelProfileId: string | null;
  readonly providerMetadata: string | null;
}
export interface ParticipantCandidate {
  readonly candidateId: string;
  readonly slotId: string;
  readonly role: string;
  readonly label: string;
  readonly confidence: number;
}
export interface TurnCandidate {
  readonly candidateId: string;
  readonly index: number;
  readonly speakerSlotId: string;
  readonly text: string;
  readonly responseToCandidateId: string | null;
  readonly speechSpeed: number | null;
  readonly pause: number | null;
  readonly actionRef: string | null;
  readonly expressionRef: string | null;
  readonly confidence: number;
}
export interface ResponseRelation {
  readonly fromCandidateId: string;
  readonly toCandidateId: string;
  readonly relationType: string;
}
export const DIALOGUE_ANALYSIS_PROPOSAL_STATUSES = ['PENDING', 'APPLIED', 'REJECTED'] as const;
export type DialogueAnalysisProposalStatus = (typeof DIALOGUE_ANALYSIS_PROPOSAL_STATUSES)[number];
export interface DialogueAnalysisProposal {
  readonly id: string;
  readonly requestId: string;
  readonly projectId: string;
  readonly entryId: string;
  readonly dialogueCaseId: string;
  readonly analysisIntent: DialogueAnalysisIntent;
  readonly result: DialogueAnalysisResult;
  readonly baselineChecksum: string;
  readonly createdAt: string;
}
export interface DialogueAnalysisApplyResult {
  readonly proposal: DialogueAnalysisProposal;
  readonly createdSlotIds: readonly string[];
  readonly createdTurnIds: readonly string[];
  readonly appliedAt: string;
}
export interface DialogueAnalysisValidateResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}
