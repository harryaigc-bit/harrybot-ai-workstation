/**
 * Dialogue Analysis Types (M08-A17)
 *
 * Provider-neutral types for AI dialogue analysis.
 *
 * CRITICAL RULES (A17 Contract):
 * 1. AI OUTPUT ≠ DATABASE TRUTH — AI results are proposals, never direct DB writes
 * 2. Provider-neutral — no OpenAI/Anthropic/MiniMax/etc. references
 * 3. No provider SDK imports, no API keys, no credentials
 * 4. analyze() returns a Proposal (PENDING) — must be explicitly applied
 * 5. applyProposal() writes through DialogueCaseService (transactional, all-or-nothing)
 * 6. rejectProposal() marks REJECTED — no DB modification
 * 7. Reuse AICapabilityGateway architectural pattern (gateway interface, not implementation)
 *
 * Flow:
 *   analyze(request) → DialogueAnalysisProposal (PENDING)
 *   applyProposal(id) → writes to DB via DialogueCaseService (transaction)
 *   rejectProposal(id) → marks REJECTED (no DB change)
 */

// ============================================================================
// Asset Existence Checker (M04 Integration)
// ============================================================================

/**
 * Interface for verifying that a sourceAssetRef refers to a real M04 Asset.
 *
 * A17 must NOT implement its own asset lookup — it reuses the existing
 * M04 Asset truth (AssetRepository, AssetService, or IPC-layer abstraction).
 *
 * This interface is injected into DialogueAnalysisService to decouple
 * database-entry-core from @hairuibo/asset-core (different DB context).
 *
 * M04 Asset truth reused: YES
 * Second Asset lookup system: NO
 */
export interface AssetExistenceChecker {
  /**
   * Verify that an asset exists and is accessible.
   * Returns true if the asset exists, false otherwise.
   *
   * @param assetId - The M04 Asset ID (sourceAssetRef)
   * @param projectId - The project scope for the asset lookup
   */
  assetExists(assetId: string, projectId: string): boolean;
}

// ============================================================================
// Analysis Intent & Capability
// ============================================================================

/**
 * Dialogue analysis intent types.
 * Each intent maps to a specific analysis task the AI can perform.
 */
export const DIALOGUE_ANALYSIS_INTENTS = [
  'PARTICIPANT_IDENTIFICATION',
  'TURN_SEGMENTATION',
  'RESPONSE_MAPPING',
  'FULL_ANALYSIS',
] as const;

/** Dialogue analysis intent */
export type DialogueAnalysisIntent = (typeof DIALOGUE_ANALYSIS_INTENTS)[number];

/**
 * Dialogue analysis capability types.
 * Mirrors the intent types — a gateway declares which intents it supports.
 */
export const DIALOGUE_ANALYSIS_CAPABILITIES = [
  'PARTICIPANT_IDENTIFICATION',
  'TURN_SEGMENTATION',
  'RESPONSE_MAPPING',
  'FULL_ANALYSIS',
] as const;

/** Dialogue analysis capability */
export type DialogueAnalysisCapability = (typeof DIALOGUE_ANALYSIS_CAPABILITIES)[number];

// ============================================================================
// Analysis Request
// ============================================================================

/**
 * Request for dialogue analysis.
 *
 * sourceAssetRef: M04 Asset identity — the audio/video asset to analyze.
 * analysisIntent: What kind of analysis to perform.
 * locale: BCP 47 locale tag for localized output.
 * context: Project and entry context for the analysis.
 */
export interface DialogueAnalysisRequest {
  /** Request ID (UUID) */
  readonly requestId: string;
  /** M04 Asset reference — the asset to analyze */
  readonly sourceAssetRef: string;
  /** Analysis intent */
  readonly analysisIntent: DialogueAnalysisIntent;
  /** BCP 47 locale tag */
  readonly locale: string;
  /** Project and entry context */
  readonly context: DialogueAnalysisContext;
}

/**
 * Context for dialogue analysis.
 * Provides the AI with existing domain data to inform analysis.
 */
export interface DialogueAnalysisContext {
  /** Project ID */
  readonly projectId: string;
  /** DatabaseEntry ID (DIALOGUE category) */
  readonly entryId: string;
  /** Existing participant slots (for incremental analysis) */
  readonly existingParticipantSlots?: ReadonlyArray<DialogueAnalysisParticipantSlotSnapshot>;
  /** Existing turns (for incremental analysis) */
  readonly existingTurns?: ReadonlyArray<DialogueAnalysisTurnSnapshot>;
  /** Asset metadata (duration, format, etc.) */
  readonly assetMetadata?: Readonly<Record<string, unknown>>;
  /** User instruction (nullable) */
  readonly instruction?: string | null;
}

/**
 * Snapshot of existing participant slot for context.
 * Lightweight — only the fields AI needs to know about.
 */
export interface DialogueAnalysisParticipantSlotSnapshot {
  readonly slotId: string;
  readonly role: string;
  readonly label: string;
}

/**
 * Snapshot of existing turn for context.
 * Lightweight — only the fields AI needs to know about.
 */
export interface DialogueAnalysisTurnSnapshot {
  readonly index: number;
  readonly speakerSlotId: string;
  readonly text: string;
  readonly responseToTurnId: string | null;
}

// ============================================================================
// Analysis Result (Provider-Neutral)
// ============================================================================

/**
 * Provider-neutral result from dialogue analysis.
 *
 * This is the AI OUTPUT — it is NOT database truth.
 * It must go through the Proposal review pipeline before any DB writes.
 *
 * Normalized: regardless of which AI provider generated the output,
 * the result always has this structure.
 */
export interface DialogueAnalysisResult {
  /** Participant candidates identified by AI */
  readonly participantCandidates: readonly ParticipantCandidate[];
  /** Turn candidates identified by AI */
  readonly turnCandidates: readonly TurnCandidate[];
  /** Response relations between turns */
  readonly responseRelations: readonly ResponseRelation[];
  /** Warnings from the analysis process */
  readonly warnings: readonly string[];
  /** Provider trace ID for debugging (sanitized, no secrets) */
  readonly providerTraceId: string | null;
  /** Model profile ID used */
  readonly modelProfileId: string | null;
  /** Provider metadata (sanitized, no secrets) */
  readonly providerMetadata: string | null;
}

/**
 * A participant candidate identified by AI analysis.
 * NOT a database record — must be reviewed and applied.
 */
export interface ParticipantCandidate {
  /** Candidate ID (UUID, for cross-referencing within the result) */
  readonly candidateId: string;
  /** Proposed slotId for the participant */
  readonly slotId: string;
  /** Role of the participant (e.g., 'SPEAKER', 'LISTENER') */
  readonly role: string;
  /** Human-readable label */
  readonly label: string;
  /** AI confidence score (0-1) */
  readonly confidence: number;
}

/**
 * A turn candidate identified by AI analysis.
 * NOT a database record — must be reviewed and applied.
 */
export interface TurnCandidate {
  /** Candidate ID (UUID, for cross-referencing within the result) */
  readonly candidateId: string;
  /** Proposed turn index */
  readonly index: number;
  /** Speaker slot ID (references a ParticipantCandidate.slotId or existing slot) */
  readonly speakerSlotId: string;
  /** Turn text content */
  readonly text: string;
  /** Response target candidate ID (references another TurnCandidate.candidateId) */
  readonly responseToCandidateId: string | null;
  /** Speech speed (nullable) */
  readonly speechSpeed: number | null;
  /** Pause duration in seconds (nullable) */
  readonly pause: number | null;
  /** Action reference (DatabaseEntry ID, nullable) */
  readonly actionRef: string | null;
  /** Expression reference (DatabaseEntry ID, nullable) */
  readonly expressionRef: string | null;
  /** AI confidence score (0-1) */
  readonly confidence: number;
}

/**
 * A response relation between turn candidates.
 * Describes the conversational flow between turns.
 */
export interface ResponseRelation {
  /** Source turn candidate ID */
  readonly fromCandidateId: string;
  /** Target turn candidate ID */
  readonly toCandidateId: string;
  /** Relation type (e.g., 'ANSWER', 'FOLLOW_UP', 'INTERRUPTION') */
  readonly relationType: string;
}

// ============================================================================
// Analysis Proposal
// ============================================================================

/**
 * Status of a dialogue analysis proposal.
 * PENDING → APPLIED (via applyProposal) or REJECTED (via rejectProposal)
 */
export const DIALOGUE_ANALYSIS_PROPOSAL_STATUSES = ['PENDING', 'APPLIED', 'REJECTED'] as const;

/** Proposal status */
export type DialogueAnalysisProposalStatus = (typeof DIALOGUE_ANALYSIS_PROPOSAL_STATUSES)[number];

/**
 * Dialogue analysis proposal.
 *
 * Wraps an AI analysis result with lifecycle management.
 * Proposals are SESSION-ONLY (in-memory, never persisted to DB).
 *
 * Lifecycle:
 * 1. analyze() creates a PENDING proposal
 * 2. User reviews the proposal
 * 3. applyProposal() → APPLIED (writes to DB via DialogueCaseService)
 *    OR rejectProposal() → REJECTED (no DB change)
 */
export interface DialogueAnalysisProposal {
  /** Proposal ID (UUID) */
  readonly id: string;
  /** Request ID (links back to the analysis request) */
  readonly requestId: string;
  /** Project ID */
  readonly projectId: string;
  /** DatabaseEntry ID (DIALOGUE category) */
  readonly entryId: string;
  /** DialogueCase ID (the case this proposal targets) */
  readonly dialogueCaseId: string;
  /** Analysis intent */
  readonly analysisIntent: DialogueAnalysisIntent;
  /** The analysis result (AI OUTPUT — not DB truth) */
  readonly result: DialogueAnalysisResult;
  /** A07 checksum of the entry at proposal creation time — for stale guard (P4) */
  readonly baselineChecksum: string;
  /** Creation timestamp (ISO 8601) */
  readonly createdAt: string;
}

/**
 * Result of applying a dialogue analysis proposal.
 */
export interface DialogueAnalysisApplyResult {
  /** The applied proposal (with status updated to APPLIED) */
  readonly proposal: DialogueAnalysisProposal;
  /** IDs of participant slots created */
  readonly createdSlotIds: readonly string[];
  /** IDs of turns created */
  readonly createdTurnIds: readonly string[];
  /** Timestamp of application (ISO 8601) */
  readonly appliedAt: string;
}

/**
 * Validate result for a dialogue analysis proposal.
 * Allows checking proposal validity without applying.
 */
export interface DialogueAnalysisValidateResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}
