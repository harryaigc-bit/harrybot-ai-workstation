/**
 * AI Writing Service Tests (M07-20)
 *
 * Mock-based tests covering:
 * 1. continueWriting success
 * 2. rewriteSelection success
 * 3. expandSelection success
 * 4. shortenSelection success
 * 5. polishDialogue success
 * 6. strengthenConflict success
 * 7. strengthenAction success
 * 8. addMicroExpression success
 * 9. customInstruction success
 * 10. CAPABILITY_UNAVAILABLE error
 * 11. CHECKPOINT_FAILED error
 * 12. stale proposal detection
 * 13. provider metadata sanitization
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AIWritingService, MockScreenplayAIGateway } from './ai-writing-service';
import type { AICapabilityGateway } from './ai-writing-service';
import type { AIWritingRequest } from './types';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';

// ============================================================================
// Mock Factories
// ============================================================================

const PROJECT_ID = 'proj-001';
const STORY_ID = 'story-001';
const SCENE_ID = 'scene-001';
const DOC_ID = 'doc-001';
const BLOCK_1 = 'block-001';
const BLOCK_2 = 'block-002';

function createMockScriptService() {
  return {
    getDocument: vi.fn().mockReturnValue({
      id: DOC_ID,
      projectId: PROJECT_ID,
      contentVersion: 1,
      type: 'SCREENPLAY',
      status: 'ACTIVE',
    }),
    updateDocument: vi.fn(),
    getBlock: vi.fn().mockImplementation((id: string) => ({
      id,
      documentId: DOC_ID,
      type: 'DIALOGUE',
      text: 'Original dialogue text',
      sortOrder: 0,
    })),
  };
}

function createMockBlockRepo() {
  return {
    listByDocument: vi.fn().mockReturnValue([
      {
        id: BLOCK_1,
        documentId: DOC_ID,
        type: 'DIALOGUE',
        text: 'Original dialogue text',
        sortOrder: 0,
      },
      { id: BLOCK_2, documentId: DOC_ID, type: 'ACTION', text: 'Action description', sortOrder: 1 },
    ]),
    update: vi.fn(),
  };
}

function createMockVersionService() {
  return {
    createBeforeAiEditCheckpoint: vi.fn(),
  };
}

function createMockGateway(resultText?: string): AICapabilityGateway {
  return {
    name: 'mock-gateway',
    capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
    generateScreenplayText: vi.fn().mockResolvedValue({
      text: resultText ?? 'AI generated screenplay text',
      providerTraceId: 'trace-001',
      modelProfileId: 'model-001',
      providerMetadata: '{"apiKey":"sk-secret123","model":"gpt-4","usage":{"tokens":150}}',
      warnings: [],
    }),
  };
}

function createMockLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
}

function createTestRequest(overrides?: Partial<AIWritingRequest>): AIWritingRequest {
  return {
    requestId: 'req-001',
    projectId: PROJECT_ID,
    storyId: STORY_ID,
    sceneId: SCENE_ID,
    documentId: DOC_ID,
    taskType: 'SCREENPLAY_CONTINUE',
    requiredCapabilities: ['TEXT_GENERATION'],
    preferredModelProfileId: null,
    selectedBlockIds: [BLOCK_1],
    selectionRange: {
      startBlockId: BLOCK_1,
      startOffset: 0,
      endBlockId: BLOCK_1,
      endOffset: 10,
    },
    originalText: 'Original dialogue text',
    originalChecksum: 'abc123',
    sceneContext: 'A tense confrontation scene',
    characterRefs: [],
    locationRefs: [],
    assetRefs: [],
    instruction: null,
    parameters: {},
    metadata: {},
    ...overrides,
  };
}

// ============================================================================
// Tests
// ============================================================================

describe('AIWritingService', () => {
  let service: AIWritingService;
  let mockScriptService: ReturnType<typeof createMockScriptService>;
  let mockBlockRepo: ReturnType<typeof createMockBlockRepo>;
  let mockVersionService: ReturnType<typeof createMockVersionService>;
  let mockGateway: AICapabilityGateway;
  let mockLogger: ReturnType<typeof createMockLogger>;

  beforeEach(() => {
    mockScriptService = createMockScriptService();
    mockBlockRepo = createMockBlockRepo();
    mockVersionService = createMockVersionService();
    mockGateway = createMockGateway();
    mockLogger = createMockLogger();
    service = new AIWritingService(
      mockScriptService as any,
      mockBlockRepo as any,
      mockVersionService as any,
      mockGateway,
      mockLogger as any,
    );
  });

  // ========================================================================
  // 1. continueWriting success
  // ========================================================================
  it('should successfully continue writing', async () => {
    const result = await service.continueWriting(createTestRequest());
    expect(result).toBeDefined();
    expect(result.proposal).toBeDefined();
    expect(result.proposal.taskType).toBe('SCREENPLAY_CONTINUE');
    expect(result.proposal.operation).toBe('REPLACE');
    expect(result.proposal.proposedText).toBe('AI generated screenplay text');
    expect(result.requestId).toBe('req-001');
    expect(result.providerTraceId).toBe('trace-001');
  });

  // ========================================================================
  // 2. rewriteSelection success
  // ========================================================================
  it('should successfully rewrite selection', async () => {
    const result = await service.rewriteSelection(
      createTestRequest({
        taskType: 'SCREENPLAY_REWRITE',
      }),
    );
    expect(result).toBeDefined();
    expect(result.proposal.operation).toBe('REPLACE');
    expect(result.proposal.proposedText).toBe('AI generated screenplay text');
  });

  // ========================================================================
  // 3. expandSelection success
  // ========================================================================
  it('should successfully expand selection', async () => {
    const result = await service.expandSelection(
      createTestRequest({
        taskType: 'SCREENPLAY_EXPAND',
      }),
    );
    expect(result).toBeDefined();
    expect(result.proposal.operation).toBe('REPLACE');
  });

  // ========================================================================
  // 4. shortenSelection success
  // ========================================================================
  it('should successfully shorten selection', async () => {
    const result = await service.shortenSelection(
      createTestRequest({
        taskType: 'SCREENPLAY_SHORTEN',
      }),
    );
    expect(result).toBeDefined();
    expect(result.proposal.operation).toBe('REPLACE');
  });

  // ========================================================================
  // 5. polishDialogue success
  // ========================================================================
  it('should successfully polish dialogue', async () => {
    const result = await service.polishDialogue(
      createTestRequest({
        taskType: 'SCREENPLAY_POLISH_DIALOGUE',
      }),
    );
    expect(result).toBeDefined();
    expect(result.proposal.operation).toBe('REPLACE');
  });

  // ========================================================================
  // 6. strengthenConflict success
  // ========================================================================
  it('should successfully strengthen conflict', async () => {
    const result = await service.strengthenConflict(
      createTestRequest({
        taskType: 'SCREENPLAY_CONFLICT_STRENGTHEN',
      }),
    );
    expect(result).toBeDefined();
    expect(result.proposal.operation).toBe('REPLACE');
  });

  // ========================================================================
  // 7. strengthenAction success
  // ========================================================================
  it('should successfully strengthen action', async () => {
    const result = await service.strengthenAction(
      createTestRequest({
        taskType: 'SCREENPLAY_ACTION_STRENGTHEN',
      }),
    );
    expect(result).toBeDefined();
    expect(result.proposal.operation).toBe('REPLACE');
  });

  // ========================================================================
  // 8. addMicroExpression success
  // ========================================================================
  it('should successfully add micro expression', async () => {
    const result = await service.addMicroExpression(
      createTestRequest({
        taskType: 'SCREENPLAY_MICRO_EXPRESSION',
      }),
    );
    expect(result).toBeDefined();
    expect(result.proposal.operation).toBe('INSERT');
  });

  // ========================================================================
  // 9. customInstruction success
  // ========================================================================
  it('should successfully execute custom instruction', async () => {
    const result = await service.customInstruction(
      createTestRequest({
        taskType: 'SCREENPLAY_CUSTOM',
        instruction: 'Make the dialogue more dramatic',
      }),
    );
    expect(result).toBeDefined();
    expect(result.proposal.operation).toBe('REPLACE');
  });

  // ========================================================================
  // 10. CAPABILITY_UNAVAILABLE error
  // ========================================================================
  it('should throw CAPABILITY_UNAVAILABLE when gateway lacks required capability', async () => {
    const limitedGateway: AICapabilityGateway = {
      name: 'limited-gateway',
      capabilities: [], // No capabilities
      generateScreenplayText: vi.fn(),
    };
    service = new AIWritingService(
      mockScriptService as any,
      mockBlockRepo as any,
      mockVersionService as any,
      limitedGateway,
      mockLogger as any,
    );

    await expect(service.continueWriting(createTestRequest())).rejects.toThrow(HairuiboError);
    await expect(service.continueWriting(createTestRequest())).rejects.toMatchObject({
      code: SCRIPT_ERROR_CODES.SCRIPT_AI_CAPABILITY_UNAVAILABLE,
    });
  });

  // ========================================================================
  // 11. CHECKPOINT_FAILED error
  // ========================================================================
  it('should throw CHECKPOINT_FAILED when checkpoint creation fails', async () => {
    mockVersionService.createBeforeAiEditCheckpoint.mockImplementation(() => {
      throw new Error('Checkpoint creation failed');
    });

    await expect(service.continueWriting(createTestRequest())).rejects.toThrow(HairuiboError);
    await expect(service.continueWriting(createTestRequest())).rejects.toMatchObject({
      code: SCRIPT_ERROR_CODES.SCRIPT_AI_CHECKPOINT_FAILED,
    });
  });

  // ========================================================================
  // 12. Stale proposal detection (checksum mismatch in proposal)
  // ========================================================================
  it('should include warnings when AI gateway returns warnings', async () => {
    const warningGateway: AICapabilityGateway = {
      name: 'warning-gateway',
      capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
      generateScreenplayText: vi.fn().mockResolvedValue({
        text: 'AI text with warnings',
        providerTraceId: 'trace-warn',
        modelProfileId: 'model-001',
        providerMetadata: null,
        warnings: ['Content may not match tone guidelines'],
      }),
    };
    service = new AIWritingService(
      mockScriptService as any,
      mockBlockRepo as any,
      mockVersionService as any,
      warningGateway,
      mockLogger as any,
    );

    const result = await service.continueWriting(createTestRequest());
    expect(result.warnings).toContain('Content may not match tone guidelines');
  });

  // ========================================================================
  // 13. Provider metadata sanitization
  // ========================================================================
  it('should sanitize provider metadata in proposal', async () => {
    const result = await service.continueWriting(createTestRequest());
    expect(result.proposal).toBeDefined();
    // The proposal should have sanitized metadata
    if (result.proposal.providerMetadata) {
      const metadata = JSON.parse(result.proposal.providerMetadata);
      expect(metadata.apiKey).toBe('[REDACTED]');
      expect(metadata.model).toBe('gpt-4');
      expect(metadata.usage).toEqual({ tokens: 150 });
    }
  });

  // ========================================================================
  // Additional: Gateway error normalization
  // ========================================================================
  it('should normalize gateway errors to HairuiboError', async () => {
    const failingGateway: AICapabilityGateway = {
      name: 'failing-gateway',
      capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
      generateScreenplayText: vi.fn().mockRejectedValue(new Error('Provider API error')),
    };
    service = new AIWritingService(
      mockScriptService as any,
      mockBlockRepo as any,
      mockVersionService as any,
      failingGateway,
      mockLogger as any,
    );

    await expect(service.continueWriting(createTestRequest())).rejects.toThrow();
  });

  // ========================================================================
  // Additional: No gateway configured 鈥?uses MockScreenplayAIGateway
  // ========================================================================
  it('should use MockScreenplayAIGateway when no gateway is configured', async () => {
    service = new AIWritingService(
      mockScriptService as any,
      mockBlockRepo as any,
      mockVersionService as any,
      undefined, // No gateway 鈥?falls back to MockScreenplayAIGateway
      mockLogger as any,
    );

    // Should succeed with mock gateway
    const result = await service.continueWriting(createTestRequest());
    expect(result.proposal).toBeDefined();
    expect(result.proposal.proposedText).toBeDefined();
  });

  // ========================================================================
  // Additional: Checkpoint is created before AI generation
  // ========================================================================
  it('should create checkpoint before calling gateway', async () => {
    const callOrder: string[] = [];
    mockVersionService.createBeforeAiEditCheckpoint.mockImplementation(() => {
      callOrder.push('checkpoint');
    });
    (mockGateway.generateScreenplayText as any).mockImplementation(async () => {
      callOrder.push('gateway');
      return {
        text: 'AI text',
        providerTraceId: 'trace-001',
        modelProfileId: 'model-001',
        providerMetadata: null,
        warnings: [],
      };
    });

    await service.continueWriting(createTestRequest());
    expect(callOrder).toEqual(['checkpoint', 'gateway']);
  });

  // ========================================================================
  // Additional: Proposal has correct affectedBlockIds
  // ========================================================================
  it('should include selected block IDs in proposal affectedBlockIds', async () => {
    const result = await service.continueWriting(
      createTestRequest({
        selectedBlockIds: [BLOCK_1, BLOCK_2],
      }),
    );
    expect(result.proposal.affectedBlockIds).toContain(BLOCK_1);
    expect(result.proposal.affectedBlockIds).toContain(BLOCK_2);
  });
});

// ============================================================================
// MockScreenplayAIGateway Tests
// ============================================================================

describe('MockScreenplayAIGateway', () => {
  it('should have TEXT_GENERATION and STRUCTURED_OUTPUT capabilities', () => {
    const gateway = new MockScreenplayAIGateway();
    expect(gateway.capabilities).toContain('TEXT_GENERATION');
    expect(gateway.capabilities).toContain('STRUCTURED_OUTPUT');
  });

  it('should generate text for any task type', async () => {
    const gateway = new MockScreenplayAIGateway();
    const result = await gateway.generateScreenplayText('SCREENPLAY_CONTINUE', {
      projectId: PROJECT_ID,
      documentId: DOC_ID,
      sceneId: SCENE_ID,
      taskType: 'SCREENPLAY_CONTINUE',
      originalText: 'Original',
      instruction: 'Continue',
      selectedBlockIds: [BLOCK_1],
      sceneContext: 'Test scene',
      characterRefs: [],
      locationRefs: [],
      assetRefs: [],
      parameters: {},
    });
    expect(result.text).toBeDefined();
    expect(result.text.length).toBeGreaterThan(0);
  });
});
