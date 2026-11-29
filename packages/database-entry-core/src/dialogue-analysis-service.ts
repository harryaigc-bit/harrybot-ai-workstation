/**
 * Dialogue Analysis Service (M08-A17)
 *
 * The sole entry point for AI dialogue analysis business operations.
 * Provider-neutral — no AI provider SDK dependencies.
 *
 * Architecture (P0 Fix):
 * - DialogueAnalysisService depends on AICapabilityGateway (from @hairuibo/shared-types)
 * - NOT on a separate DialogueAnalysisGateway
 * - AICapabilityGateway is the SINGLE production gateway abstraction
 * - MockAICapabilityGateway is test-only
 *
 * CRITICAL RULES (A17 Contract):
 * 1. AI OUTPUT ≠ DATABASE TRUTH — analyze() returns a Proposal, not DB records
 * 2. Only applyProposal() writes to DB, and only through DialogueCaseService
 * 3. applyProposal is transactional — all-or-nothing
 * 4. rejectProposal does NOT modify any DB data
 * 5. Proposals are SESSION-ONLY — in-memory, never persisted
 * 6. Provider metadata is sanitized on apply (no secrets leaked)
 * 7. No auto-apply — user must explicitly call applyProposal
 * 8. Stale proposal guard — baselineChecksum prevents overwriting user edits
 * 9. Cross-project guard — all proposal operations require projectId
 * 10. M04 Asset validation — sourceAssetRef must be a valid M04 asset identity
 *
 * Prohibited:
 * - Importing any specific AI SDK (OpenAI, Anthropic, Gemini, MiniMax, etc.)
 * - Direct AI API calls
 * - Storing API keys or credentials
 * - Auto-applying proposals
 * - Writing to DB outside of DialogueCaseService
 * - Accepting absolute paths, base64, or DB BLOBs as asset identity
 */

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

// ============================================================================
// Internal Types
// ============================================================================

/**
 * Proposal with status tracking.
 * Internal type used by DialogueAnalysisService.
 * baselineChecksum is inherited from DialogueAnalysisProposal (P4 stale guard).
 */
interface DialogueAnalysisProposalWithStatus extends DialogueAnalysisProposal {
  status: DialogueAnalysisProposalStatus;
}

// ============================================================================
// M04 Asset Reference Validation
// ============================================================================

/**
 * Validate that a sourceAssetRef is a proper M04 asset identity.
 *
 * Two-phase validation:
 * 1. Format check: reject absolute paths, base64, BLOB, empty strings
 * 2. Existence check: verify the asset actually exists in M04 Asset Engine
 *    (via AssetExistenceChecker, injected from IPC/asset-core layer)
 *
 * M04 Asset truth reused: YES
 * Second Asset lookup system: NO
 */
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

  // Reject absolute paths
  if (/^[A-Za-z]:[\\/]/.test(sourceAssetRef) || sourceAssetRef.startsWith('/')) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      'sourceAssetRef must be an M04 asset identity, not an absolute path',
      { sourceAssetRef },
    );
  }

  // Reject base64 data URIs
  if (sourceAssetRef.startsWith('data:') || /^[A-Za-z0-9+/=]{100,}$/.test(sourceAssetRef)) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      'sourceAssetRef must be an M04 asset identity, not base64 data',
      { sourceAssetRef: sourceAssetRef.substring(0, 20) + '...' },
    );
  }

  // Reject DB BLOB references
  if (sourceAssetRef.startsWith('blob:') || sourceAssetRef.startsWith('db:')) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      'sourceAssetRef must be an M04 asset identity, not a DB BLOB reference',
      { sourceAssetRef },
    );
  }

  // Phase 2: Verify asset existence in M04 Asset Engine
  if (assetChecker && !assetChecker.assetExists(sourceAssetRef, projectId)) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_FAILED,
      `sourceAssetRef does not refer to an existing M04 asset: ${sourceAssetRef}`,
      { sourceAssetRef, projectId },
    );
  }
}

// ============================================================================
// Dialogue Analysis Service
// ============================================================================

/**
 * DialogueAnalysisService — manages the lifecycle of AI dialogue analysis.
 *
 * Methods:
 * - analyze: Call AI gateway, return PENDING proposal (no DB write)
 * - applyProposal: Transactional apply through DialogueCaseService
 * - rejectProposal: Mark REJECTED (no DB modification)
 * - getProposal: Get proposal by ID (project-scoped)
 * - validateProposal: Validate without applying
 *
 * All proposals are session-only (in-memory). They must be explicitly
 * applied or rejected within the current session.
 *
 * Process restart clears pending proposals: YES (by design, not a bug)
 */
export class DialogueAnalysisService {
  private readonly dialogueCaseService: DialogueCaseService;
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly db: Database.Database;
  private readonly gateway: AICapabilityGateway;
  private readonly assetChecker: AssetExistenceChecker | undefined;
  private readonly contributorRegistry: DomainPayloadContributorRegistry | undefined;
  private readonly logger: ILogger | undefined;
  /** In-memory proposal store — SESSION ONLY, never persisted to DB or filesystem */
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

  // ========================================================================
  // Analyze — AI Gateway Call (NO DB WRITE)
  // ========================================================================

  /**
   * Analyze dialogue from an asset.
   *
   * This method:
   * 1. Validates the request (entry exists, is DIALOGUE category, has DialogueCase)
   * 2. Validates M04 asset reference (sourceAssetRef)
   * 3. Validates gateway capabilities (via AICapabilityGateway)
   * 4. Calls the AI gateway (via AICapabilityGateway.executeTask)
   * 5. Records baseline checksum for stale guard
   * 6. Returns a PENDING proposal (NO database modification)
   *
   * CRITICAL: This method does NOT write to the database.
   * AI OUTPUT ≠ DATABASE TRUTH.
   */
  async analyze(request: DialogueAnalysisRequest): Promise<DialogueAnalysisProposal> {
    // Step 1: Validate M04 asset reference (format + existence)
    validateSourceAssetRef(request.sourceAssetRef, request.context.projectId, this.assetChecker);

    // Step 2: Validate entry exists and is DIALOGUE category
    this.validateEntry(request.context.entryId);

    // Step 3: Validate DialogueCase exists for this entry
    const dialogueCase = this.dialogueCaseService.getDialogueCaseByEntryId(request.context.entryId);
    if (!dialogueCase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_CASE_REQUIRED,
        `DialogueCase not found for entry '${request.context.entryId}' — analysis requires an existing DialogueCase`,
        { entryId: request.context.entryId },
      );
    }

    // Step 4: Validate gateway capabilities (via AICapabilityGateway)
    this.validateGatewayCapabilities();

    // Step 5: Call gateway via AICapabilityGateway.executeTask
    const result = await this.callGateway(request, dialogueCase.id);

    // Step 6: Compute baseline checksum for stale guard (A07)
    const baselineChecksum = this.computeEntryChecksum(request.context.entryId);

    // Step 7: Build proposal (with baselineChecksum for stale guard)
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

    // Step 8: Register as PENDING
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

  // ========================================================================
  // Apply Proposal — Transactional DB Write
  // ========================================================================

  /**
   * Apply a dialogue analysis proposal to the database.
   *
   * Transactional: all-or-nothing. If any step fails, the entire
   * operation is rolled back and no data is written.
   *
   * Flow:
   * 1. Find proposal (must be PENDING)
   * 2. Validate project match (cross-project guard)
   * 3. Stale guard: compare current checksum vs baselineChecksum
   * 4. Validate DialogueCase still exists
   * 5. Transaction:
   *    a. Create participant slots from candidates (deterministic mapping)
   *    b. Create turns from candidates (with responseToTurnId mapping)
   * 6. Mark proposal as APPLIED
   *
   * CRITICAL: Writes go through DialogueCaseService only.
   */
  applyProposal(proposalId: string, projectId: string): DialogueAnalysisApplyResult {
    // Step 1: Find proposal (with project scope guard)
    const entry = this.findProposalWithProjectGuard(proposalId, projectId);

    // Step 2: Check status — only PENDING can be applied
    if (entry.status !== 'PENDING') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_ALREADY_RESOLVED,
        `Proposal already ${entry.status}: ${proposalId}`,
        { proposalId, status: entry.status },
      );
    }

    // Step 3: Stale guard — compare current checksum vs baseline
    const currentChecksum = this.computeEntryChecksum(entry.entryId);
    if (currentChecksum !== entry.baselineChecksum) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_STALE,
        `Proposal is stale — entry has been modified since proposal creation. ` +
          `baseline: ${entry.baselineChecksum}, current: ${currentChecksum}`,
        { proposalId, baselineChecksum: entry.baselineChecksum, currentChecksum },
      );
    }

    // Step 4: Validate DialogueCase still exists
    const dialogueCase = this.dialogueCaseService.getDialogueCase(entry.dialogueCaseId);
    if (!dialogueCase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${entry.dialogueCaseId} — cannot apply proposal`,
        { proposalId, dialogueCaseId: entry.dialogueCaseId },
      );
    }

    // Step 5: Transactional apply
    const createdSlotIds: string[] = [];
    const createdTurnIds: string[] = [];

    const transaction = this.db.transaction(() => {
      // 5a: Create participant slots with deterministic mapping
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
          // Deterministic: map candidate → actual slot slotId
          candidateToSlotIdMap.set(candidate.candidateId, slot.slotId);
        } catch (error) {
          if (
            error instanceof HairuiboError &&
            error.code === DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_DUPLICATE_SLOT
          ) {
            // Slot already exists — RESOLVE to existing slot ID deterministically
            // The candidate.slotId matches the existing slot's slotId
            candidateToSlotIdMap.set(candidate.candidateId, candidate.slotId);
            continue;
          }
          throw error;
        }
      }

      // 5b: Create turns with responseToTurnId mapping
      const candidateToTurnIdMap = new Map<string, string>();

      for (const turnCandidate of entry.result.turnCandidates) {
        // Resolve speakerSlotId: must be in candidateToSlotIdMap (deterministic)
        const speakerSlotId =
          candidateToSlotIdMap.get(turnCandidate.speakerSlotId) ?? turnCandidate.speakerSlotId;

        // Resolve responseToTurnId: map from candidate ID to actual turn ID
        let responseToTurnId: string | undefined;
        if (turnCandidate.responseToCandidateId) {
          responseToTurnId = candidateToTurnIdMap.get(turnCandidate.responseToCandidateId);
        }

        // Validate ActionRef if present (must be ACTION category entry)
        if (turnCandidate.actionRef) {
          this.validateActionRef(turnCandidate.actionRef);
        }

        // Validate ExpressionRef if present (must be EXPRESSION category entry)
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
      // Transaction rolled back — no partial writes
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

    // Step 6: Update proposal status to APPLIED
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

  // ========================================================================
  // Reject Proposal — No DB Modification
  // ========================================================================

  /**
   * Reject a dialogue analysis proposal.
   * No data modification — just marks the proposal as REJECTED.
   *
   * P5: Requires projectId for cross-project guard.
   */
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

  // ========================================================================
  // Get Proposal — Project-Scoped
  // ========================================================================

  /**
   * Get a proposal by ID.
   * P5: Requires projectId for cross-project guard.
   */
  getProposal(
    proposalId: string,
    projectId: string,
  ): DialogueAnalysisProposalWithStatus | undefined {
    const entry = this.proposals.get(proposalId);
    if (!entry) {
      return undefined;
    }
    // Cross-project guard: reject access to other project's proposals
    if (entry.projectId !== projectId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ANALYSIS_PROPOSAL_CROSS_PROJECT,
        'Cross-project proposal access denied',
        { proposalId, requestingProjectId: projectId, proposalProjectId: entry.projectId },
      );
    }
    return entry;
  }

  // ========================================================================
  // Validate Proposal
  // ========================================================================

  /**
   * Validate a proposal without applying it.
   * Returns validation result with any errors or warnings.
   */
  validateProposal(proposalId: string, projectId: string): DialogueAnalysisValidateResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Find proposal with project guard
    const entry = this.proposals.get(proposalId);
    if (!entry) {
      return {
        valid: false,
        errors: [`Proposal not found: ${proposalId}`],
        warnings: [],
      };
    }

    // Cross-project check
    if (entry.projectId !== projectId) {
      errors.push('Cross-project proposal access denied');
      return { valid: false, errors, warnings };
    }

    // Status check
    if (entry.status !== 'PENDING') {
      errors.push(`Proposal already ${entry.status}`);
    }

    // Stale check
    const currentChecksum = this.computeEntryChecksum(entry.entryId);
    if (currentChecksum !== entry.baselineChecksum) {
      errors.push('Proposal is stale — entry has been modified since proposal creation');
    }

    // DialogueCase check
    const dialogueCase = this.dialogueCaseService.getDialogueCase(entry.dialogueCaseId);
    if (!dialogueCase) {
      errors.push(`DialogueCase not found: ${entry.dialogueCaseId}`);
    }

    // Warnings from result
    if (entry.result.warnings.length > 0) {
      warnings.push(...entry.result.warnings);
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  // ========================================================================
  // Internal — Validation Helpers
  // ========================================================================

  /**
   * Validate that the entry exists and is DIALOGUE category.
   */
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

  /**
   * Validate that the gateway supports the required capabilities.
   * Uses AICapabilityGateway.capabilities (AIModelCapability) for routing.
   * DIALOGUE_ANALYSIS requires: SPEECH_RECOGNITION, TEXT_GENERATION, STRUCTURED_OUTPUT
   */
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

  /**
   * Call the AI gateway via AICapabilityGateway.executeTask.
   * Converts provider-specific errors into HairuiboError.
   */
  private async callGateway(
    request: DialogueAnalysisRequest,
    dialogueCaseId: string,
  ): Promise<DialogueAnalysisResult> {
    try {
      // Build generic AIAnalysisRequest from domain-specific request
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

      // Parse generic result into domain-specific DialogueAnalysisResult
      return parseDialogueAnalysisResult(aiResult);
    } catch (error) {
      // Normalize provider errors — never leak provider-specific error details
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

  /**
   * Compute A07 checksum for the entry.
   *
   * M08-A17 FINAL SEAL: Must reuse A07 canonical checksum truth via
   * DomainPayloadContributorRegistry — NOT a second implementation.
   *
   * When contributorRegistry is available (production), uses the same
   * code path as DatabaseBindingService.computeChecksum() (A07).
   * When unavailable (test-only fallback), uses DialogueCaseService directly.
   */
  private computeEntryChecksum(entryId: string): string {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      return '';
    }
    const content = entry.contentJson ?? '';
    const hash = crypto.createHash('sha256').update(content);

    // A07 canonical path: use DomainPayloadContributorRegistry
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
      // Test-only fallback: direct DialogueCaseService call
      // WARNING: This may produce different checksums than A07 in edge cases.
      // Production must always inject contributorRegistry.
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

  /**
   * Find a proposal with cross-project guard.
   * Throws if proposal not found or belongs to a different project.
   */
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

  /**
   * Validate that an actionRef points to a valid ACTION category entry.
   * If the entry doesn't exist or isn't ACTION category, throw.
   */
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

  /**
   * Validate that an expressionRef points to a valid EXPRESSION category entry.
   * If the entry doesn't exist or isn't EXPRESSION category, throw.
   */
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
