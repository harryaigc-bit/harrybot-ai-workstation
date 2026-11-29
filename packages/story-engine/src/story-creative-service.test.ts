/**
 * Story Creative Service Tests (M06-16 / M06-17)
 *
 * Tests AI Contract integration and AIProposal session-only memory:
 * - MockAICapabilityGateway success path
 * - Capability unavailable (no TEXT_GENERATION)
 * - Proposal apply, reject, stale
 * - Cross-project deny
 * - AIProposal session-only (Map, no persistence)
 * - Provider-neutral contract verification
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';
import { StoryService } from './story-service';
import {
  StoryCreativeService,
  type AICapabilityGateway,
  type AIModelCapability,
  type AIGenerationContext,
  type AIGenerationResult,
} from './story-creative-service';

const PROJECT_ID = 'proj-creative-test-001';
const PROJECT_ID_2 = 'proj-creative-test-002';

// ---- Custom Gateway Stubs ----

/** Gateway that lacks TEXT_GENERATION capability */
class NoTextGenerationGateway implements AICapabilityGateway {
  readonly name = 'NoTextGenerationGateway';
  readonly capabilities: readonly AIModelCapability[] = ['STRUCTURED_OUTPUT'];

  async generateText(taskType: string, _context: AIGenerationContext): Promise<AIGenerationResult> {
    return {
      text: `Should not be called for ${taskType}`,
      warnings: [],
      providerTraceId: null,
      modelProfileId: null,
      providerMetadata: null,
    };
  }
}

/** Gateway that simulates timeout by throwing */
class TimeoutGateway implements AICapabilityGateway {
  readonly name = 'TimeoutGateway';
  readonly capabilities: readonly AIModelCapability[] = ['TEXT_GENERATION'];

  async generateText(): Promise<AIGenerationResult> {
    throw new Error('AI request timed out after 30000ms');
  }
}

/** Gateway that returns malformed output */
class MalformedGateway implements AICapabilityGateway {
  readonly name = 'MalformedGateway';
  readonly capabilities: readonly AIModelCapability[] = ['TEXT_GENERATION'];

  async generateText(
    _taskType: string,
    _context: AIGenerationContext,
  ): Promise<AIGenerationResult> {
    return {
      text: '', // Empty text = malformed
      warnings: ['Empty response from provider'],
      providerTraceId: null,
      modelProfileId: null,
      providerMetadata: null,
    };
  }
}

describe('Story Creative Service', () => {
  let db: BetterSqlite3Database;
  let storyService: StoryService;
  let creativeService: StoryCreativeService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'Creative Test Project');
    insertProjectRow(db, PROJECT_ID_2, 'Creative Test Project 2');
    storyService = new StoryService(db as any);
    creativeService = new StoryCreativeService(db as any);
  });

  // ========================================================================
  // Helper: create a story with hierarchy
  // ========================================================================

  function createStoryWithScene() {
    const story = storyService.createStory({
      projectId: PROJECT_ID,
      title: 'AI Test Story',
      logline: 'Original logline',
    });
    const act = storyService.createAct({
      projectId: PROJECT_ID,
      storyId: story.id,
      title: 'Act 1',
    });
    const seq = storyService.createSequence({
      projectId: PROJECT_ID,
      actId: act.id,
      title: 'Seq 1',
    });
    const scene = storyService.createScene({
      projectId: PROJECT_ID,
      sequenceId: seq.id,
      title: 'Scene 1',
      summary: 'Original summary',
    });
    return { story, act, seq, scene };
  }

  // ========================================================================
  // MockAICapabilityGateway — success path
  // ========================================================================

  describe('MockAICapabilityGateway success', () => {
    it('should generate a logline proposal', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      expect(proposal.id).toBeDefined();
      expect(proposal.projectId).toBe(PROJECT_ID);
      expect(proposal.taskType).toBe('STORY_LOGLINE');
      expect(proposal.entityType).toBe('STORY');
      expect(proposal.entityId).toBe(story.id);
      expect(proposal.status).toBe('PENDING');
      expect(proposal.proposed).toContain('[Mock Logline]');
      expect(proposal.original).toBe('Original logline');
      expect(proposal.originalChecksum).toBeDefined();
    });

    it('should generate a synopsis proposal', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateSynopsis(story.id, PROJECT_ID);

      expect(proposal.taskType).toBe('STORY_SYNOPSIS');
      expect(proposal.proposed).toContain('[Mock Synopsis]');
    });

    it('should generate a premise proposal', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generatePremise(story.id, PROJECT_ID);

      expect(proposal.taskType).toBe('STORY_PREMISE');
      expect(proposal.proposed).toContain('[Mock Premise]');
    });

    it('should generate an outline suggestion', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateOutlineSuggestion(story.id, PROJECT_ID);

      expect(proposal.taskType).toBe('STORY_OUTLINE');
      expect(proposal.proposed).toContain('[Mock Outline]');
    });

    it('should generate a scene suggestion', async () => {
      const { scene } = createStoryWithScene();
      const proposal = await creativeService.generateSceneSuggestion(scene.id, PROJECT_ID);

      expect(proposal.taskType).toBe('SCENE_DESCRIPTION');
      expect(proposal.entityType).toBe('SCENE');
      expect(proposal.proposed).toContain('[Mock Scene]');
    });

    it('should generate a beat suggestion', async () => {
      const { scene } = createStoryWithScene();
      const proposal = await creativeService.generateBeatSuggestion(scene.id, PROJECT_ID);

      expect(proposal.taskType).toBe('BEAT_SUGGESTION');
      expect(proposal.proposed).toContain('[Mock Beat]');
    });
  });

  // ========================================================================
  // Capability unavailable
  // ========================================================================

  describe('capability unavailable', () => {
    it('should throw when gateway lacks TEXT_GENERATION', async () => {
      const service = new StoryCreativeService(db as any, new NoTextGenerationGateway());
      const { story } = createStoryWithScene();

      await expect(service.generateLogline(story.id, PROJECT_ID)).rejects.toThrow();
    });
  });

  // ========================================================================
  // Timeout simulation
  // ========================================================================

  describe('timeout handling', () => {
    it('should propagate timeout error from gateway', async () => {
      const service = new StoryCreativeService(db as any, new TimeoutGateway());
      const { story } = createStoryWithScene();

      await expect(service.generateLogline(story.id, PROJECT_ID)).rejects.toThrow(/timed out/i);
    });
  });

  // ========================================================================
  // Malformed output
  // ========================================================================

  describe('malformed output', () => {
    it('should accept empty text from gateway (gateway responsibility)', async () => {
      const service = new StoryCreativeService(db as any, new MalformedGateway());
      const { story } = createStoryWithScene();

      // The service doesn't validate gateway output — it creates a proposal regardless
      const proposal = await service.generateLogline(story.id, PROJECT_ID);
      expect(proposal.proposed).toBe('');
      expect(proposal.warnings).toContain('Empty response from provider');
    });
  });

  // ========================================================================
  // Apply proposal
  // ========================================================================

  describe('apply proposal', () => {
    it('should apply a PENDING proposal and update story', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      creativeService.applyProposal(proposal.id, PROJECT_ID);

      // Proposal status should be APPLIED
      const updated = creativeService.getProposal(proposal.id);
      expect(updated?.status).toBe('APPLIED');

      // Story logline should be updated
      const updatedStory = storyService.getStory(story.id, PROJECT_ID);
      expect(updatedStory.logline).toBe(proposal.proposed);
    });

    it('should throw when applying non-existent proposal', () => {
      expect(() => creativeService.applyProposal('non-existent', PROJECT_ID)).toThrow();
    });

    it('should throw when applying proposal from different project', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      expect(() => creativeService.applyProposal(proposal.id, PROJECT_ID_2)).toThrow(
        /different project/i,
      );
    });

    it('should throw when applying STALE proposal', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      // Manually modify the story logline to make proposal stale
      storyService.updateStory(story.id, PROJECT_ID, { logline: 'Changed logline' });

      // Check staleness
      const isStale = creativeService.checkStale(proposal.id);
      expect(isStale).toBe(true);

      // Now try to apply the stale proposal
      expect(() => creativeService.applyProposal(proposal.id, PROJECT_ID)).toThrow(/stale/i);
    });

    it('should throw when applying already APPLIED proposal', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      creativeService.applyProposal(proposal.id, PROJECT_ID);

      expect(() => creativeService.applyProposal(proposal.id, PROJECT_ID)).toThrow(
        /already APPLIED/i,
      );
    });
  });

  // ========================================================================
  // Reject proposal
  // ========================================================================

  describe('reject proposal', () => {
    it('should reject a PENDING proposal', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      creativeService.rejectProposal(proposal.id);

      const updated = creativeService.getProposal(proposal.id);
      expect(updated?.status).toBe('REJECTED');
    });

    it('should throw when rejecting non-existent proposal', () => {
      expect(() => creativeService.rejectProposal('non-existent')).toThrow();
    });

    it('should not modify story data when rejecting', async () => {
      const { story } = createStoryWithScene();
      const originalLogline = story.logline;
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      creativeService.rejectProposal(proposal.id);

      const unchangedStory = storyService.getStory(story.id, PROJECT_ID);
      expect(unchangedStory.logline).toBe(originalLogline);
    });
  });

  // ========================================================================
  // Staleness detection
  // ========================================================================

  describe('staleness detection', () => {
    it('should detect stale proposal when original content changes', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      // Change the story logline
      storyService.updateStory(story.id, PROJECT_ID, { logline: 'New logline' });

      const isStale = creativeService.checkStale(proposal.id);
      expect(isStale).toBe(true);

      // Proposal status should be updated to STALE
      const updated = creativeService.getProposal(proposal.id);
      expect(updated?.status).toBe('STALE');
    });

    it('should not mark proposal as stale when content unchanged', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      const isStale = creativeService.checkStale(proposal.id);
      expect(isStale).toBe(false);
    });

    it('should return false for non-existent proposal', () => {
      const isStale = creativeService.checkStale('non-existent');
      expect(isStale).toBe(false);
    });
  });

  // ========================================================================
  // AIProposal session-only memory (M06-17)
  // ========================================================================

  describe('AIProposal session-only memory', () => {
    it('should store proposals in memory only (Map)', async () => {
      const { story } = createStoryWithScene();
      const proposal = await creativeService.generateLogline(story.id, PROJECT_ID);

      // Proposal should be retrievable
      expect(creativeService.getProposal(proposal.id)).toBeDefined();

      // Create a new service instance — proposals should NOT persist
      const newService = new StoryCreativeService(db as any);
      expect(newService.getProposal(proposal.id)).toBeUndefined();
    });

    it('should not persist proposals to database', async () => {
      const { story } = createStoryWithScene();
      await creativeService.generateLogline(story.id, PROJECT_ID);

      // Check that no proposal table exists in the database
      const db2 = db as any;
      const tables = db2
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%proposal%'")
        .all() as Array<{ name: string }>;
      expect(tables).toHaveLength(0);
    });

    it('should handle multiple proposals independently', async () => {
      const { story } = createStoryWithScene();
      const { scene } = createStoryWithScene();

      const loglineProposal = await creativeService.generateLogline(story.id, PROJECT_ID);
      const sceneProposal = await creativeService.generateSceneSuggestion(scene.id, PROJECT_ID);

      expect(loglineProposal.taskType).toBe('STORY_LOGLINE');
      expect(sceneProposal.taskType).toBe('SCENE_DESCRIPTION');
      expect(loglineProposal.id).not.toBe(sceneProposal.id);

      // Apply one, reject the other
      creativeService.applyProposal(loglineProposal.id, PROJECT_ID);
      creativeService.rejectProposal(sceneProposal.id);

      expect(creativeService.getProposal(loglineProposal.id)?.status).toBe('APPLIED');
      expect(creativeService.getProposal(sceneProposal.id)?.status).toBe('REJECTED');
    });
  });

  // ========================================================================
  // Provider-neutral contract
  // ========================================================================

  describe('provider-neutral contract', () => {
    it('should work with any AICapabilityGateway implementation', async () => {
      const customGateway: AICapabilityGateway = {
        name: 'TestGateway',
        capabilities: ['TEXT_GENERATION'] as readonly AIModelCapability[],
        async generateText(
          taskType: string,
          context: AIGenerationContext,
        ): Promise<AIGenerationResult> {
          return {
            text: `Custom ${taskType} for ${context.entityId}`,
            warnings: [],
            providerTraceId: 'custom-trace-001',
            modelProfileId: 'custom-model-001',
            providerMetadata: null,
          };
        },
      };

      const service = new StoryCreativeService(db as any, customGateway);
      const { story } = createStoryWithScene();
      const proposal = await service.generateLogline(story.id, PROJECT_ID);

      expect(proposal.proposed).toBe(`Custom STORY_LOGLINE for ${story.id}`);
      expect(proposal.providerTraceId).toBe('custom-trace-001');
      expect(proposal.modelProfileId).toBe('custom-model-001');
    });
  });
});
