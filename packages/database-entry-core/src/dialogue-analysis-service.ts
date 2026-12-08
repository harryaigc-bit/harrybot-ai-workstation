import * as crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import type { AICapabilityGateway, AIModelCapability } from '@hairuibo/shared-types';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { DialogueCaseService } from './dialogue-case-service';
import type { DatabaseEntryRepository } from './database-entry-repository';
import {
  DIALOGUE_ANALYSIS_TASK_TYPE,
  parseDialogueAnalysisResult,
} from './dialogue-analysis-gateway';
import type {
  DialogueAnalysisRequest,
  DialogueAnalysisResult,
  DialogueAnalysisProposal,
  DialogueAnalysisProposalStatus,
  DialogueAnalysisApplyResult,
  DialogueAnalysisValidateResult,
  AssetExistenceChecker,
} from './dialogue-analysis-types';
import { MockAICapabilityGateway } from './dialogue-analysis-gateway';
import type { DomainPayloadContributorRegistry } from './domain-payload-contributor-registry';
interface DialogueAnalysisProposalWithStatus extends DialogueAnalysisProposal {
  status: DialogueAnalysisProposalStatus;
}
function validateSourceAssetRef(
  sourceAssetRef: string,
  projectId: string,
  assetChecker?: AssetExistenceChecker,
): void {
  if (!sourceAssetRef || sourceAssetRef.trim().length === 0) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      'sourceAssetRef must not be empty',
      { sourceAssetRef },
    );
  }
  if (/^[A-Za-z]:[\\/]/.test(sourceAssetRef) || sourceAssetRef.startsWith('/')) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      'sourceAssetRef must be an M04 asset identity, not an absolute path',
      { sourceAssetRef },
    );
  }
  if (sourceAssetRef.startsWith('data:') || /^[A-Za-z0-9+/=]{100,}$/.test(sourceAssetRef)) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      'sourceAssetRef must be an M04 asset identity, not base64 data',
      { sourceAssetRef: sourceAssetRef.substring(0, 20) + '...' },
    );
  }
  if (sourceAssetRef.startsWith('blob:') || sourceAssetRef.startsWith('db:')) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      'sourceAssetRef must be an M04 asset identity, not a DB BLOB reference',
      { sourceAssetRef },
    );
  }
  if (assetChecker && !assetChecker.assetExists(sourceAssetRef, projectId)) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      `sourceAssetRef does not refer to an existing M04 asset: ${sourceAssetRef}`,
      { sourceAssetRef, projectId },
    );
  }
}
export class DialogueAnalysisService {
  private readonly dialogueCaseService: DialogueCaseService;
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly db: Database.Database;
  private readonly gateway: AICapabilityGateway;
  private readonly assetChecker: AssetExistenceChecker | undefined;
  private readonly contributorRegistry: DomainPayloadContributorRegistry | undefined;
  private readonly logger: ILogger | undefined;
  private readonly proposals: Map<string, DialogueAnalysisProposalWithStatus>;
  constructor(
    db: Database.Database,
    dialogueCaseService: DialogueCaseService,
    entryRepo: DatabaseEntryRepository,
    gateway?: AICapabilityGateway,
    logger?: ILogger,
    assetChecker?: AssetExistenceChecker,
    contributorRegistry?: DomainPayloadContributorRegistry,
  ) {
    this.db = db;
    this.dialogueCaseService = dialogueCaseService;
    this.entryRepo = entryRepo;
    this.gateway = gateway ?? new MockAICapabilityGateway();
    this.logger = logger;
    this.assetChecker = assetChecker;
    this.contributorRegistry = contributorRegistry;
    this.proposals = new Map();
  }
  async analyze(request: DialogueAnalysisRequest): Promise<DialogueAnalysisProposal> {
    validateSourceAssetRef(request.sourceAssetRef, request.context.projectId, this.assetChecker);
    this.validateEntry(request.context.entryId);
    const dialogueCase = this.dialogueCaseService.getDialogueCaseByEntryId(request.context.entryId);
    if (!dialogueCase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_CASE_REQUIRED,
        `DialogueCase not found for entry '${request.context.entryId}' — analysis requires an existing DialogueCase`,
        { entryId: request.context.entryId },
      );
    }
    this.validateGatewayCapabilities();
    const result = await this.callGateway(request, dialogueCase.id);
    const baselineChecksum = this.computeEntryChecksum(request.context.entryId);
    const proposal: DialogueAnalysisProposal = {
      id: generateUuid(),
      requestId: request.requestId,
      projectId: request.context.projectId,
      entryId: request.context.entryId,
      dialogueCaseId: dialogueCase.id,
      analysisIntent: request.analysisIntent,
      result,
      baselineChecksum,
      createdAt: nowIso(),
    };
    const entry: DialogueAnalysisProposalWithStatus = {
      ...proposal,
      status: 'PENDING',
    };
    this.proposals.set(proposal.id, entry);
    this.logger?.info('DialogueAnalysisService: analysis complete, proposal registered', {
      proposalId: proposal.id,
      requestId: request.requestId,
      analysisIntent: request.analysisIntent,
      participantCandidateCount: result.participantCandidates.length,
      turnCandidateCount: result.turnCandidates.length,
      baselineChecksum,
    });
    return proposal;
  }
  applyProposal(proposalId: string, projectId: string): DialogueAnalysisApplyResult {
    const entry = this.findProposalWithProjectGuard(proposalId, projectId);
    if (entry.status !== 'PENDING') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_ALREADY_RESOLVED,
        `Proposal already ${entry.status}: ${proposalId}`,
        { proposalId, status: entry.status },
      );
    }
    const currentChecksum = this.computeEntryChecksum(entry.entryId);
    if (currentChecksum !== entry.baselineChecksum) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_STALE,
        `Proposal is stale — entry has been modified since proposal creation. ` +
          `baseline: ${entry.baselineChecksum}, current: ${currentChecksum}`,
        { proposalId, baselineChecksum: entry.baselineChecksum, currentChecksum },
      );
    }
    const dialogueCase = this.dialogueCaseService.getDialogueCase(entry.dialogueCaseId);
    if (!dialogueCase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${entry.dialogueCaseId} — cannot apply proposal`,
        { proposalId, dialogueCaseId: entry.dialogueCaseId },
      );
    }
    const createdSlotIds: string[] = [];
    const createdTurnIds: string[] = [];
    const transaction = this.db.transaction(() => {
      const candidateToSlotIdMap = new Map<string, string>();
      for (const candidate of entry.result.participantCandidates) {
        try {
          const slot = this.dialogueCaseService.addParticipantSlot({
            dialogueCaseId: entry.dialogueCaseId,
            slotId: candidate.slotId,
            label: candidate.label,
            role: candidate.role,
          });
          createdSlotIds.push(slot.id);
          candidateToSlotIdMap.set(candidate.candidateId, slot.slotId);
        } catch (error) {
          if (
            error instanceof HairuiboError &&
            error.code === DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_DUPLICATE_SLOT
          ) {
            candidateToSlotIdMap.set(candidate.candidateId, candidate.slotId);
            continue;
          }
          throw error;
        }
      }
      const candidateToTurnIdMap = new Map<string, string>();
      for (const turnCandidate of entry.result.turnCandidates) {
        const speakerSlotId =
          candidateToSlotIdMap.get(turnCandidate.speakerSlotId) ?? turnCandidate.speakerSlotId;
        let responseToTurnId: string | undefined;
        if (turnCandidate.responseToCandidateId) {
          responseToTurnId = candidateToTurnIdMap.get(turnCandidate.responseToCandidateId);
        }
        if (turnCandidate.actionRef) {
          this.validateActionRef(turnCandidate.actionRef);
        }
        if (turnCandidate.expressionRef) {
          this.validateExpressionRef(turnCandidate.expressionRef);
        }
        try {
          const turn = this.dialogueCaseService.addTurn({
            dialogueCaseId: entry.dialogueCaseId,
            index: turnCandidate.index,
            speakerSlotId,
            text: turnCandidate.text,
            speechSpeed: turnCandidate.speechSpeed ?? undefined,
            pause: turnCandidate.pause ?? undefined,
            actionRef: turnCandidate.actionRef ?? undefined,
            expressionRef: turnCandidate.expressionRef ?? undefined,
            responseToTurnId,
          });
          createdTurnIds.push(turn.id);
          candidateToTurnIdMap.set(turnCandidate.candidateId, turn.id);
        } catch (error) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_APPLY_FAILED,
            `Failed to create turn from candidate '${turnCandidate.candidateId}': ${error instanceof Error ? error.message : String(error)}`,
            { proposalId, candidateId: turnCandidate.candidateId },
          );
        }
      }
    });
    try {
      transaction();
    } catch (error) {
      this.logger?.error(
        'DialogueAnalysisService: proposal apply failed (transaction rolled back)',
        {
          proposalId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_APPLY_FAILED,
        'Proposal apply failed — transaction rolled back',
        { proposalId },
      );
    }
    const applied: DialogueAnalysisProposalWithStatus = {
      ...entry,
      status: 'APPLIED',
    };
    this.proposals.set(proposalId, applied);
    const appliedAt = nowIso();
    this.logger?.info('DialogueAnalysisService: proposal applied', {
      proposalId,
      dialogueCaseId: entry.dialogueCaseId,
      createdSlotCount: createdSlotIds.length,
      createdTurnCount: createdTurnIds.length,
    });
    return {
      proposal: applied,
      createdSlotIds,
      createdTurnIds,
      appliedAt,
    };
  }
  rejectProposal(proposalId: string, projectId: string): void {
    const entry = this.findProposalWithProjectGuard(proposalId, projectId);
    if (entry.status !== 'PENDING') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_ALREADY_RESOLVED,
        `Proposal already ${entry.status}: ${proposalId}`,
        { proposalId, status: entry.status },
      );
    }
    const rejected: DialogueAnalysisProposalWithStatus = {
      ...entry,
      status: 'REJECTED',
    };
    this.proposals.set(proposalId, rejected);
    this.logger?.info('DialogueAnalysisService: proposal rejected', {
      proposalId,
      analysisIntent: entry.analysisIntent,
    });
  }
  getProposal(
    proposalId: string,
    projectId: string,
  ): DialogueAnalysisProposalWithStatus | undefined {
    const entry = this.proposals.get(proposalId);
    if (!entry) {
      return undefined;
    }
    if (entry.projectId !== projectId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_CROSS_PROJECT,
        'Cross-project proposal access denied',
        { proposalId, requestingProjectId: projectId, proposalProjectId: entry.projectId },
      );
    }
    return entry;
  }
  validateProposal(proposalId: string, projectId: string): DialogueAnalysisValidateResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const entry = this.proposals.get(proposalId);
    if (!entry) {
      return {
        valid: false,
        errors: [`Proposal not found: ${proposalId}`],
        warnings: [],
      };
    }
    if (entry.projectId !== projectId) {
      errors.push('Cross-project proposal access denied');
      return { valid: false, errors, warnings };
    }
    if (entry.status !== 'PENDING') {
      errors.push(`Proposal already ${entry.status}`);
    }
    const currentChecksum = this.computeEntryChecksum(entry.entryId);
    if (currentChecksum !== entry.baselineChecksum) {
      errors.push('Proposal is stale — entry has been modified since proposal creation');
    }
    const dialogueCase = this.dialogueCaseService.getDialogueCase(entry.dialogueCaseId);
    if (!dialogueCase) {
      errors.push(`DialogueCase not found: ${entry.dialogueCaseId}`);
    }
    if (entry.result.warnings.length > 0) {
      warnings.push(...entry.result.warnings);
    }
    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }
  private validateEntry(entryId: string): void {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `DatabaseEntry not found: ${entryId}`,
        { entryId },
      );
    }
    if (entry.category !== 'DIALOGUE') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_ENTRY_CATEGORY_INVALID,
        `Entry '${entryId}' is not DIALOGUE category — got: ${entry.category}`,
        { entryId, category: entry.category },
      );
    }
  }
  private validateGatewayCapabilities(): void {
    const required: AIModelCapability[] = [
      'SPEECH_RECOGNITION',
      'TEXT_GENERATION',
      'STRUCTURED_OUTPUT',
    ];
    const missing = required.filter((cap) => !this.gateway.capabilities.includes(cap));
    if (missing.length > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_CAPABILITY_UNSUPPORTED,
        `Gateway '${this.gateway.name}' missing required capabilities: ${missing.join(', ')}`,
        { gateway: this.gateway.name, missingCapabilities: missing },
      );
    }
  }
  private async callGateway(
    request: DialogueAnalysisRequest,
    dialogueCaseId: string,
  ): Promise<DialogueAnalysisResult> {
    try {
      const aiRequest = {
        requestId: request.requestId,
        sourceAssetRef: request.sourceAssetRef,
        locale: request.locale,
        projectId: request.context.projectId,
        entryId: request.context.entryId,
        data: {
          analysisIntent: request.analysisIntent,
          dialogueCaseId,
          existingParticipantSlots: request.context.existingParticipantSlots,
          existingTurns: request.context.existingTurns,
          assetMetadata: request.context.assetMetadata,
          instruction: request.context.instruction,
        } as Readonly<Record<string, unknown>>,
      };
      const aiResult = await this.gateway.executeTask(DIALOGUE_ANALYSIS_TASK_TYPE, aiRequest);
      return parseDialogueAnalysisResult(aiResult);
    } catch (error) {
      this.logger?.error('DialogueAnalysisService: gateway call failed', {
        requestId: request.requestId,
        analysisIntent: request.analysisIntent,
        projectId: request.context.projectId,
        entryId: request.context.entryId,
        error: error instanceof Error ? error.message : String(error),
      });
      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
        'AI dialogue analysis failed',
        { requestId: request.requestId, analysisIntent: request.analysisIntent },
      );
    }
  }
  private computeEntryChecksum(entryId: string): string {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      return '';
    }
    const content = entry.contentJson ?? '';
    const hash = crypto.createHash('sha256').update(content);
    if (this.contributorRegistry) {
      const contributor = this.contributorRegistry.resolve(entry);
      if (contributor) {
        const domainPayload = contributor.getCanonicalPayload(entry);
        if (domainPayload) {
          hash.update(`|${domainPayload.key}:`);
          hash.update(JSON.stringify(domainPayload.payload));
        }
      }
    } else {
      const dialogueCase = this.dialogueCaseService.getDialogueCaseByEntryId(entryId);
      if (dialogueCase) {
        const timeline = this.dialogueCaseService.getTimeline(dialogueCase.id);
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (timeline) {
          hash.update('|dialoguePayload:');
          hash.update(
            JSON.stringify({
              dialogueCase: timeline.dialogueCase,
              participantSlots: timeline.participantSlots,
              turns: timeline.turns,
            }),
          );
        }
      }
    }
    return hash.digest('hex');
  }
  private findProposalWithProjectGuard(
    proposalId: string,
    projectId: string,
  ): DialogueAnalysisProposalWithStatus {
    const entry = this.proposals.get(proposalId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_NOT_FOUND,
        `Proposal not found: ${proposalId}`,
        { proposalId },
      );
    }
    if (entry.projectId !== projectId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_CROSS_PROJECT,
        'Cross-project proposal access denied',
        { proposalId, requestingProjectId: projectId, proposalProjectId: entry.projectId },
      );
    }
    return entry;
  }
  private validateActionRef(actionRef: string): void {
    const entry = this.entryRepo.findById(actionRef);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ACTION_REF_INVALID,
        `ActionRef points to non-existent entry: ${actionRef}`,
        { actionRef },
      );
    }
    if (entry.category !== 'ACTION') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ACTION_REF_INVALID,
        `ActionRef entry '${actionRef}' is not ACTION category — got: ${entry.category}`,
        { actionRef, category: entry.category },
      );
    }
  }
  private validateExpressionRef(expressionRef: string): void {
    const entry = this.entryRepo.findById(expressionRef);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_EXPRESSION_REF_INVALID,
        `ExpressionRef points to non-existent entry: ${expressionRef}`,
        { expressionRef },
      );
    }
    if (entry.category !== 'EXPRESSION') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_EXPRESSION_REF_INVALID,
        `ExpressionRef entry '${expressionRef}' is not EXPRESSION category — got: ${entry.category}`,
        { expressionRef, category: entry.category },
      );
    }
  }
}
