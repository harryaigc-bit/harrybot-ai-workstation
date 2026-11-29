/**
 * AI Writing Service (M07-20)
 *
 * The sole entry point for screenplay AI business operations.
 * Provider-neutral — no AI provider SDK dependencies.
 *
 * Architecture:
 * - AIWritingService depends on AICapabilityGateway interface (not implementation)
 * - Also depends on ScriptService, ScriptBlockRepository, ScriptVersionService, Logger
 * - AI never directly writes DB — all output goes through AIEditProposal
 * - Before any AI operation, a BEFORE_AI_EDIT checkpoint is created
 *
 * Prohibited:
 * - Importing any specific AI SDK (OpenAI, Anthropic, Gemini, etc.)
 * - Direct AI API calls
 * - Storing API keys or credentials
 * - Provider-specific request objects
 * - Real local file paths
 * - Hardcoded provider modelId
 */

import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  AIWritingRequest,
  AIWritingResult,
  AIEditProposal,
  AIEditProposalOperation,
  ScriptBlock,
} from './types';
import type { ScriptService } from './script-service';
import type { ScriptBlockRepository } from './script-block-repository';
import type { ScriptVersionService } from './script-version-service';

// ============================================================================
// AICapabilityGateway Interface (M07-20)
// ============================================================================

/**
 * Provider-neutral interface for AI text generation.
 *
 * This is the abstraction layer between screenplay business logic
 * and any specific AI provider implementation.
 *
 * M07 provides MockScreenplayAIGateway for testing.
 * Real implementations will be provided by M08+.
 *
 * CRITICAL: This interface MUST NOT contain any provider-specific types.
 */
export interface AICapabilityGateway {
  /** Gateway name for logging/debugging */
  readonly name: string;
  /** Capabilities this gateway supports */
  readonly capabilities: readonly AIModelCapability[];
  /**
   * Generate text for a screenplay AI task.
   * Returns structured output that can be parsed into an AIEditProposal.
   */
  generateScreenplayText(
    taskType: string,
    context: ScreenplayAIGenerationContext,
  ): Promise<ScreenplayAIGenerationResult>;
}

/**
 * AI model capability type for screenplay operations.
 * Subset of the full AIModelCapability from shared-types.
 */
export type AIModelCapability = 'TEXT_GENERATION' | 'STRUCTURED_OUTPUT';

/**
 * Context for screenplay AI generation.
 * Contains all information the AI needs to generate content.
 */
export interface ScreenplayAIGenerationContext {
  /** Project ID */
  readonly projectId: string;
  /** Document ID */
  readonly documentId: string;
  /** Scene ID (nullable for document-wide operations) */
  readonly sceneId: string | null;
  /** AI task type */
  readonly taskType: string;
  /** Original text content */
  readonly originalText: string;
  /** Selected block IDs */
  readonly selectedBlockIds: readonly string[];
  /** Scene context summary */
  readonly sceneContext: string;
  /** Character references */
  readonly characterRefs: readonly string[];
  /** Location references */
  readonly locationRefs: readonly string[];
  /** Asset references */
  readonly assetRefs: readonly string[];
  /** User instruction (nullable) */
  readonly instruction: string | null;
  /** AI generation parameters */
  readonly parameters: Readonly<Record<string, unknown>>;
}

/**
 * Result from screenplay AI generation.
 */
export interface ScreenplayAIGenerationResult {
  /** Generated text content */
  readonly text: string;
  /** Proposed blocks for structured output (nullable for plain text) */
  readonly proposedBlocks: readonly ScriptBlock[] | null;
  /** Warnings from the generation process */
  readonly warnings: readonly string[];
  /** Provider trace ID for debugging */
  readonly providerTraceId: string | null;
  /** Model profile ID used */
  readonly modelProfileId: string | null;
  /** Provider metadata (sanitized, no secrets) */
  readonly providerMetadata: string | null;
}

// ============================================================================
// Mock Screenplay AI Gateway (for testing)
// ============================================================================

/**
 * Mock implementation for M07 testing.
 * Returns placeholder text — no real AI calls.
 */
export class MockScreenplayAIGateway implements AICapabilityGateway {
  readonly name = 'MockScreenplayAIGateway';
  readonly capabilities: readonly AIModelCapability[] = ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'];

  async generateScreenplayText(
    taskType: string,
    context: ScreenplayAIGenerationContext,
  ): Promise<ScreenplayAIGenerationResult> {
    const mockText = this.generateMockText(taskType, context);
    return {
      text: mockText,
      proposedBlocks: null,
      warnings: ['Mock AI output — not real content'],
      providerTraceId: `mock-${generateUuid()}`,
      modelProfileId: 'mock-model-profile',
      providerMetadata: null,
    };
  }

  private generateMockText(taskType: string, context: ScreenplayAIGenerationContext): string {
    switch (taskType) {
      case 'SCREENPLAY_CONTINUE':
        return `[Mock Continue] ${context.originalText}\n\nINT. OFFICE - DAY\n\nThe character takes a decisive action.`;
      case 'SCREENPLAY_REWRITE':
        return `[Mock Rewrite] Improved version of: ${context.originalText.slice(0, 50)}`;
      case 'SCREENPLAY_EXPAND':
        return `[Mock Expand] Expanded content based on: ${context.originalText.slice(0, 50)}`;
      case 'SCREENPLAY_SHORTEN':
        return `[Mock Shorten] Condensed: ${context.originalText.slice(0, 30)}`;
      case 'SCREENPLAY_DIALOGUE_POLISH':
        return `[Mock Polish] Polished dialogue: ${context.originalText.slice(0, 50)}`;
      case 'SCREENPLAY_CONFLICT_STRENGTHEN':
        return `[Mock Conflict] Strengthened conflict in: ${context.originalText.slice(0, 50)}`;
      case 'SCREENPLAY_ACTION_STRENGTHEN':
        return `[Mock Action] Enhanced action in: ${context.originalText.slice(0, 50)}`;
      case 'SCREENPLAY_MICRO_EXPRESSION':
        return `[Mock Expression] Added micro-expression to: ${context.originalText.slice(0, 50)}`;
      case 'SCREENPLAY_CUSTOM':
        return `[Mock Custom] ${context.instruction ?? 'Custom instruction'} applied to: ${context.originalText.slice(0, 50)}`;
      default:
        return `[Mock] ${taskType} for document ${context.documentId}`;
    }
  }
}

// ============================================================================
// AI Writing Service
// ============================================================================

/**
 * AIWritingService — the sole entry point for screenplay AI business operations.
 *
 * Methods:
 * - continueWriting: Continue writing from the current position
 * - rewriteSelection: Rewrite the selected text
 * - expandSelection: Expand the selected text with more detail
 * - shortenSelection: Shorten the selected text
 * - polishDialogue: Polish dialogue in the selection
 * - strengthenConflict: Strengthen conflict in the selection
 * - strengthenAction: Strengthen action descriptions
 * - addMicroExpression: Add micro-expressions to character descriptions
 * - customInstruction: Apply a custom user instruction
 *
 * All methods:
 * 1. Validate the request
 * 2. Create a BEFORE_AI_EDIT checkpoint
 * 3. Call AICapabilityGateway
 * 4. Return an AIWritingResult containing an AIEditProposal
 *
 * The AIEditProposal must then be applied or rejected via AIEditProposalService.
 */
export class AIWritingService {
  private readonly scriptService: ScriptService;
  private readonly blockRepo: ScriptBlockRepository;
  private readonly versionService: ScriptVersionService;
  private readonly gateway: AICapabilityGateway;
  private readonly logger: ILogger | undefined;

  constructor(
    scriptService: ScriptService,
    blockRepo: ScriptBlockRepository,
    versionService: ScriptVersionService,
    gateway?: AICapabilityGateway,
    logger?: ILogger,
  ) {
    this.scriptService = scriptService;
    this.blockRepo = blockRepo;
    this.versionService = versionService;
    this.gateway = gateway ?? new MockScreenplayAIGateway();
    this.logger = logger;
  }

  // ========================================================================
  // Public API — AI Writing Methods
  // ========================================================================

  /**
   * Continue writing from the current position.
   * Appends new content after the selected text.
   */
  async continueWriting(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_CONTINUE', 'REPLACE');
  }

  /**
   * Rewrite the selected text with improved content.
   */
  async rewriteSelection(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_REWRITE', 'REPLACE');
  }

  /**
   * Expand the selected text with more detail.
   */
  async expandSelection(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_EXPAND', 'REPLACE');
  }

  /**
   * Shorten the selected text while preserving meaning.
   */
  async shortenSelection(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_SHORTEN', 'REPLACE');
  }

  /**
   * Polish dialogue in the selection.
   */
  async polishDialogue(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_DIALOGUE_POLISH', 'REPLACE');
  }

  /**
   * Strengthen conflict in the selection.
   */
  async strengthenConflict(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_CONFLICT_STRENGTHEN', 'REPLACE');
  }

  /**
   * Strengthen action descriptions in the selection.
   */
  async strengthenAction(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_ACTION_STRENGTHEN', 'REPLACE');
  }

  /**
   * Add micro-expressions to character descriptions.
   */
  async addMicroExpression(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_MICRO_EXPRESSION', 'INSERT');
  }

  /**
   * Apply a custom user instruction to the selection.
   */
  async customInstruction(request: AIWritingRequest): Promise<AIWritingResult> {
    return this.executeWritingRequest(request, 'SCREENPLAY_CUSTOM', 'REPLACE');
  }

  // ========================================================================
  // Internal — Request Execution
  // ========================================================================

  /**
   * Execute an AI writing request with full safety checks.
   *
   * Flow:
   * 1. Validate gateway capabilities
   * 2. Validate request (document exists, blocks exist)
   * 3. Create BEFORE_AI_EDIT checkpoint
   * 4. Call gateway
   * 5. Build AIEditProposal
   * 6. Return AIWritingResult
   */
  private async executeWritingRequest(
    request: AIWritingRequest,
    taskType: string,
    operation: AIEditProposalOperation,
  ): Promise<AIWritingResult> {
    // Step 1: Validate gateway capabilities
    this.validateGatewayCapabilities(request.requiredCapabilities);

    // Step 2: Validate request
    this.validateRequest(request);

    // Step 3: Create BEFORE_AI_EDIT checkpoint
    try {
      this.versionService.createBeforeAiEditCheckpoint(request.documentId, request.projectId);
    } catch (error) {
      this.logger?.error('AIWritingService: checkpoint creation failed', {
        documentId: request.documentId,
        projectId: request.projectId,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_AI_CHECKPOINT_FAILED,
        'Failed to create BEFORE_AI_EDIT checkpoint',
        { documentId: request.documentId, projectId: request.projectId },
      );
    }

    // Step 4: Call gateway
    const context = this.buildGenerationContext(request, taskType);
    const result = await this.callGateway(taskType, context);

    // Step 5: Build AIEditProposal
    const proposal = this.buildProposal(request, taskType, operation, result);

    // Step 6: Return result
    return {
      proposal,
      warnings: result.warnings,
      requestId: request.requestId,
      providerTraceId: result.providerTraceId,
    };
  }

  // ========================================================================
  // Internal — Validation
  // ========================================================================

  /**
   * Validate that the gateway supports the required capabilities.
   */
  private validateGatewayCapabilities(requiredCapabilities: readonly string[]): void {
    for (const cap of requiredCapabilities) {
      if (!this.gateway.capabilities.includes(cap as AIModelCapability)) {
        throw new HairuiboError(
          SCRIPT_ERROR_CODES.SCRIPT_AI_CAPABILITY_UNAVAILABLE,
          `Gateway does not support required capability: ${cap}`,
          { gateway: this.gateway.name, missingCapability: cap },
        );
      }
    }
  }

  /**
   * Validate the writing request.
   * Checks that the document and selected blocks exist.
   */
  private validateRequest(request: AIWritingRequest): void {
    // Validate document exists
    const doc = this.scriptService.getDocument(request.documentId, request.projectId);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!doc) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_NOT_FOUND,
        `ScriptDocument not found: ${request.documentId}`,
        { documentId: request.documentId, projectId: request.projectId },
      );
    }

    // Validate selected blocks exist
    if (request.selectedBlockIds.length > 0) {
      const blocks = this.blockRepo.listByDocument(request.documentId);
      const blockIds = new Set(blocks.map((b) => b.id));
      for (const blockId of request.selectedBlockIds) {
        if (!blockIds.has(blockId)) {
          throw new HairuiboError(
            SCRIPT_ERROR_CODES.SCRIPT_BLOCK_NOT_FOUND,
            `ScriptBlock not found: ${blockId}`,
            { blockId, documentId: request.documentId },
          );
        }
      }
    }
  }

  // ========================================================================
  // Internal — Gateway Communication
  // ========================================================================

  /**
   * Build the generation context from a writing request.
   */
  private buildGenerationContext(
    request: AIWritingRequest,
    taskType: string,
  ): ScreenplayAIGenerationContext {
    return {
      projectId: request.projectId,
      documentId: request.documentId,
      sceneId: request.sceneId,
      taskType,
      originalText: request.originalText,
      selectedBlockIds: request.selectedBlockIds,
      sceneContext: request.sceneContext,
      characterRefs: request.characterRefs,
      locationRefs: request.locationRefs,
      assetRefs: request.assetRefs,
      instruction: request.instruction,
      parameters: request.parameters,
    };
  }

  /**
   * Call the AI gateway with error normalization.
   * Converts provider-specific errors into HairuiboError.
   */
  private async callGateway(
    taskType: string,
    context: ScreenplayAIGenerationContext,
  ): Promise<ScreenplayAIGenerationResult> {
    try {
      return await this.gateway.generateScreenplayText(taskType, context);
    } catch (error) {
      // Normalize provider errors — never leak provider-specific error details
      this.logger?.error('AIWritingService: gateway call failed', {
        taskType,
        projectId: context.projectId,
        documentId: context.documentId,
        error: error instanceof Error ? error.message : String(error),
      });

      // Re-throw as a normalized error
      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_AI_CAPABILITY_UNAVAILABLE,
        'AI generation failed',
        { taskType, projectId: context.projectId },
      );
    }
  }

  // ========================================================================
  // Internal — Proposal Construction
  // ========================================================================

  /**
   * Build an AIEditProposal from the gateway result.
   */
  private buildProposal(
    request: AIWritingRequest,
    taskType: string,
    operation: AIEditProposalOperation,
    result: ScreenplayAIGenerationResult,
  ): AIEditProposal {
    return {
      id: generateUuid(),
      requestId: request.requestId,
      projectId: request.projectId,
      documentId: request.documentId,
      sceneId: request.sceneId,
      taskType,
      operation,
      originalText: request.originalText,
      originalChecksum: request.originalChecksum,
      proposedText: result.text,
      proposedBlocks: result.proposedBlocks ? [...result.proposedBlocks] : null,
      affectedBlockIds: [...request.selectedBlockIds],
      warnings: [...result.warnings],
      providerTraceId: result.providerTraceId,
      modelProfileId: result.modelProfileId,
      providerMetadata: this.sanitizeProviderMetadata(result.providerMetadata),
      createdAt: nowIso(),
    };
  }

  /**
   * Sanitize provider metadata to remove any sensitive information.
   * Removes API keys, tokens, and other secrets.
   */
  private sanitizeProviderMetadata(metadata: string | null): string | null {
    if (!metadata) return null;
    try {
      const parsed = JSON.parse(metadata) as Record<string, unknown>;
      const sanitized: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(parsed)) {
        // Remove any keys that look like secrets
        const lowerKey = key.toLowerCase();
        if (
          lowerKey.includes('key') ||
          lowerKey.includes('token') ||
          lowerKey.includes('secret') ||
          lowerKey.includes('password') ||
          lowerKey.includes('credential') ||
          lowerKey.includes('auth')
        ) {
          sanitized[key] = '[REDACTED]';
        } else {
          sanitized[key] = value;
        }
      }
      return JSON.stringify(sanitized);
    } catch {
      // If not valid JSON, return as-is (it's already a string)
      return metadata;
    }
  }
}
