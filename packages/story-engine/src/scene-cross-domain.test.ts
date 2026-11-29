/**
 * Scene Cross-Domain Tests (M06-10 / M06-11)
 *
 * Tests SceneService cross-domain integrations:
 * - Scene Asset Reference: referenceId ≠ assetId, domainType='STORY', targetType='SCENE'
 * - CharacterState ownership: same-character accept, archived reject, no-state reject
 * - Duplicate scene-character binding prevention
 *
 * Uses mock CharacterService and AssetReferenceService for isolation.
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';
import { StoryService } from './story-service';
import { SceneService } from './scene-service';
import type { AssetReferenceInfo } from './types';

const PROJECT_ID = 'proj-cross-domain-001';
const PROJECT_ID_2 = 'proj-cross-domain-002';

// ---- Mock AssetReferenceService ----

function createMockAssetReferenceService() {
  const references: Map<string, AssetReferenceInfo & { _projectId: string }> = new Map();
  let nextRefId = 1;

  return {
    attach(
      projectId: string,
      assetId: string,
      domainType: string,
      targetType: string,
      targetId: string,
      role: string,
      _context?: Record<string, unknown>,
    ) {
      const referenceId = `ref-asset-${nextRefId++}`;
      const ref: AssetReferenceInfo & { _projectId: string } = {
        referenceId,
        assetId,
        domainType,
        targetType,
        targetId,
        role,
        _projectId: projectId,
      };
      references.set(referenceId, ref);
      return ref;
    },

    list(projectId: string, _assetId?: string, targetType?: string, targetId?: string) {
      let refs = Array.from(references.values()).filter((r) => r._projectId === projectId);
      if (targetType) refs = refs.filter((r) => r.targetType === targetType);
      if (targetId) refs = refs.filter((r) => r.targetId === targetId);
      return { references: refs, total: refs.length };
    },

    detach(_projectId: string, referenceId: string) {
      references.delete(referenceId);
    },

    // Helper for test assertions
    getReference(referenceId: string) {
      return references.get(referenceId);
    },
  };
}

// ---- Mock CharacterService ----

function createMockCharacterService(
  characters: Map<string, { archiveStatus: string; states: Array<{ id: string; name: string }> }>,
) {
  return {
    getCharacter(projectId: string, characterId: string) {
      const char = characters.get(characterId);
      if (!char) {
        const { HairuiboError, STORY_ERROR_CODES } = require('@hairuibo/error-codes');
        throw new HairuiboError(
          STORY_ERROR_CODES.CHARACTER_NOT_FOUND,
          `Character not found: ${characterId}`,
          { characterId, projectId },
        );
      }
      return {
        id: characterId,
        projectId,
        archiveStatus: char.archiveStatus,
        name: 'Test Character',
      };
    },

    getCharacterWithStates(projectId: string, characterId: string) {
      const char = characters.get(characterId);
      if (!char) {
        const { HairuiboError, STORY_ERROR_CODES } = require('@hairuibo/error-codes');
        throw new HairuiboError(
          STORY_ERROR_CODES.CHARACTER_NOT_FOUND,
          `Character not found: ${characterId}`,
          { characterId, projectId },
        );
      }
      return { id: characterId, projectId, states: char.states };
    },
  };
}

describe('Scene Cross-Domain Tests', () => {
  let db: BetterSqlite3Database;
  let storyService: StoryService;
  let sceneService: SceneService;
  let sequenceId: string;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'Cross-Domain Test Project');
    insertProjectRow(db, PROJECT_ID_2, 'Cross-Domain Test Project 2');
    storyService = new StoryService(db as any);
    sceneService = storyService.getSceneService();

    // Create hierarchy
    const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Test Story' });
    const act = storyService.createAct({
      projectId: PROJECT_ID,
      storyId: story.id,
      title: 'Test Act',
    });
    const seq = storyService.createSequence({
      projectId: PROJECT_ID,
      actId: act.id,
      title: 'Test Sequence',
    });
    sequenceId = seq.id;
  });

  // ========================================================================
  // Scene Asset Reference (M06-11)
  // ========================================================================

  describe('Scene Asset Reference', () => {
    it('should bind asset to scene with correct domainType and targetType', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Asset Scene',
      });
      const assetService = createMockAssetReferenceService();

      const result = sceneService.bindAssetToScene(
        PROJECT_ID,
        scene.id,
        'asset-001',
        'SCENE_BACKGROUND',
        assetService as any,
      );

      // Verify domainType = 'STORY' and targetType = 'SCENE'
      expect(result.domainType).toBe('STORY');
      expect(result.targetType).toBe('SCENE');
      expect(result.targetId).toBe(scene.id);
      expect(result.assetId).toBe('asset-001');
      expect(result.role).toBe('SCENE_BACKGROUND');
    });

    it('should distinguish referenceId from assetId', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Asset Scene',
      });
      const assetService = createMockAssetReferenceService();

      const result = sceneService.bindAssetToScene(
        PROJECT_ID,
        scene.id,
        'asset-001',
        'SCENE_CONCEPT_ART',
        assetService as any,
      );

      // referenceId ≠ assetId — this is the core M06-11 rule
      expect(result.referenceId).toBeDefined();
      expect(result.referenceId).not.toBe(result.assetId);
      expect(result.assetId).toBe('asset-001');
    });

    it('should list scene assets filtered by SCENE target type', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Asset Scene',
      });
      const assetService = createMockAssetReferenceService();

      sceneService.bindAssetToScene(
        PROJECT_ID,
        scene.id,
        'asset-001',
        'SCENE_BACKGROUND',
        assetService as any,
      );
      sceneService.bindAssetToScene(
        PROJECT_ID,
        scene.id,
        'asset-002',
        'SCENE_CONCEPT_ART',
        assetService as any,
      );

      const result = sceneService.listSceneAssets(PROJECT_ID, scene.id, assetService as any);

      expect(result.total).toBe(2);
      expect(result.references).toHaveLength(2);
    });

    it('should unbind asset from scene by referenceId (not assetId)', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Asset Scene',
      });
      const assetService = createMockAssetReferenceService();

      const bound = sceneService.bindAssetToScene(
        PROJECT_ID,
        scene.id,
        'asset-001',
        'SCENE_BACKGROUND',
        assetService as any,
      );

      // Detach by referenceId, not assetId
      sceneService.unbindAssetFromScene(PROJECT_ID, bound.referenceId, assetService as any);

      const result = sceneService.listSceneAssets(PROJECT_ID, scene.id, assetService as any);
      expect(result.total).toBe(0);
    });

    it('should reject invalid scene asset role', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Asset Scene',
      });
      const assetService = createMockAssetReferenceService();

      expect(() => {
        sceneService.bindAssetToScene(
          PROJECT_ID,
          scene.id,
          'asset-001',
          'INVALID_ROLE',
          assetService as any,
        );
      }).toThrow(/Invalid scene asset role/i);
    });

    it('should reject binding asset to non-existent scene', () => {
      const assetService = createMockAssetReferenceService();

      expect(() => {
        sceneService.bindAssetToScene(
          PROJECT_ID,
          'non-existent-scene',
          'asset-001',
          'SCENE_BACKGROUND',
          assetService as any,
        );
      }).toThrow();
    });
  });

  // ========================================================================
  // CharacterState Ownership (M06-10)
  // ========================================================================

  describe('CharacterState Ownership', () => {
    it('should add character to scene when character has states', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Char Scene',
      });

      const characters = new Map([
        ['char-001', { archiveStatus: 'ACTIVE', states: [{ id: 'state-001', name: 'Default' }] }],
      ]);
      const charService = createMockCharacterService(characters);

      const ref = sceneService.addCharacterToScene(
        { projectId: PROJECT_ID, sceneId: scene.id, characterId: 'char-001', role: 'PROTAGONIST' },
        charService as any,
      );

      expect(ref.characterId).toBe('char-001');
      expect(ref.sceneId).toBe(scene.id);
      expect(ref.role).toBe('PROTAGONIST');
    });

    it('should reject adding archived character to scene', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Char Scene',
      });

      const characters = new Map([
        [
          'char-archived',
          { archiveStatus: 'ARCHIVED', states: [{ id: 'state-001', name: 'Default' }] },
        ],
      ]);
      const charService = createMockCharacterService(characters);

      expect(() => {
        sceneService.addCharacterToScene(
          {
            projectId: PROJECT_ID,
            sceneId: scene.id,
            characterId: 'char-archived',
            role: 'PROTAGONIST',
          },
          charService as any,
        );
      }).toThrow(/archived/i);
    });

    it('should reject adding character with no states', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Char Scene',
      });

      const characters = new Map([['char-nostate', { archiveStatus: 'ACTIVE', states: [] }]]);
      const charService = createMockCharacterService(characters);

      expect(() => {
        sceneService.addCharacterToScene(
          {
            projectId: PROJECT_ID,
            sceneId: scene.id,
            characterId: 'char-nostate',
            role: 'PROTAGONIST',
          },
          charService as any,
        );
      }).toThrow(/no states/i);
    });

    it('should reject adding non-existent character to scene', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Char Scene',
      });

      const characters = new Map(); // Empty — no characters
      const charService = createMockCharacterService(characters);

      expect(() => {
        sceneService.addCharacterToScene(
          {
            projectId: PROJECT_ID,
            sceneId: scene.id,
            characterId: 'char-nonexistent',
            role: 'PROTAGONIST',
          },
          charService as any,
        );
      }).toThrow();
    });

    it('should reject duplicate scene-character binding', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Char Scene',
      });

      const characters = new Map([
        ['char-001', { archiveStatus: 'ACTIVE', states: [{ id: 'state-001', name: 'Default' }] }],
      ]);
      const charService = createMockCharacterService(characters);

      // First add should succeed
      sceneService.addCharacterToScene(
        { projectId: PROJECT_ID, sceneId: scene.id, characterId: 'char-001', role: 'PROTAGONIST' },
        charService as any,
      );

      // Second add should fail (duplicate)
      expect(() => {
        sceneService.addCharacterToScene(
          { projectId: PROJECT_ID, sceneId: scene.id, characterId: 'char-001', role: 'SUPPORTING' },
          charService as any,
        );
      }).toThrow(/already/i);
    });

    it('should allow same character in different scenes', () => {
      const scene1 = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Scene 1',
      });
      const scene2 = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Scene 2',
      });

      const characters = new Map([
        ['char-001', { archiveStatus: 'ACTIVE', states: [{ id: 'state-001', name: 'Default' }] }],
      ]);
      const charService = createMockCharacterService(characters);

      // Add to scene1
      const ref1 = sceneService.addCharacterToScene(
        { projectId: PROJECT_ID, sceneId: scene1.id, characterId: 'char-001', role: 'PROTAGONIST' },
        charService as any,
      );
      expect(ref1.sceneId).toBe(scene1.id);

      // Add same character to scene2 — should succeed
      const ref2 = sceneService.addCharacterToScene(
        { projectId: PROJECT_ID, sceneId: scene2.id, characterId: 'char-001', role: 'PROTAGONIST' },
        charService as any,
      );
      expect(ref2.sceneId).toBe(scene2.id);
    });

    it('should allow different characters in same scene', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Char Scene',
      });

      const characters = new Map([
        ['char-001', { archiveStatus: 'ACTIVE', states: [{ id: 'state-001', name: 'Default' }] }],
        ['char-002', { archiveStatus: 'ACTIVE', states: [{ id: 'state-002', name: 'Default' }] }],
      ]);
      const charService = createMockCharacterService(characters);

      const ref1 = sceneService.addCharacterToScene(
        { projectId: PROJECT_ID, sceneId: scene.id, characterId: 'char-001', role: 'PROTAGONIST' },
        charService as any,
      );
      const ref2 = sceneService.addCharacterToScene(
        { projectId: PROJECT_ID, sceneId: scene.id, characterId: 'char-002', role: 'ANTAGONIST' },
        charService as any,
      );

      expect(ref1.characterId).toBe('char-001');
      expect(ref2.characterId).toBe('char-002');
    });
  });

  // ========================================================================
  // Scene CRUD (independent boundary verification)
  // ========================================================================

  describe('SceneService independent boundary', () => {
    it('should be accessible via StoryService.getSceneService()', () => {
      const sceneServiceFromStory = storyService.getSceneService();
      expect(sceneServiceFromStory).toBeDefined();
      expect(sceneServiceFromStory).toBe(sceneService);
    });

    it('should have its own repository accessors', () => {
      expect(sceneService.getSceneRepository()).toBeDefined();
      expect(sceneService.getBeatRepository()).toBeDefined();
      expect(sceneService.getSceneCharacterReferenceRepository()).toBeDefined();
    });
  });
});
