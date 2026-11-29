/**
 * Character Asset Service Tests
 *
 * M05-09, M05-10 — Tests for CharacterAssetService.
 * Covers: bind/unbind, listStateReferences, listCharacterReferences,
 * Portrait/Face/Voice resolvers, role validation.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  createCharacterTables,
  createProjectTable,
  insertTestProject,
} from './test-helpers/character-schema';
import { CharacterService } from './character-service';
import {
  CharacterAssetService,
  CHARACTER_ASSET_ROLE_VALUES,
  CHARACTER_ASSET_EXTENDED_ROLES,
  PORTRAIT_ROLES,
  VOICE_ROLES,
  CHARACTER_DOMAIN_TYPE,
  CHARACTER_STATE_TARGET_TYPE,
} from './character-asset-service';
import type { AssetReferenceInfo } from '@hairuibo/asset-core';

// ---- Mock AssetReferenceService ----

interface MockReferenceStore {
  references: Map<string, AssetReferenceInfo>;
  nextId: number;
}

function createMockAssetReferenceService() {
  const store: MockReferenceStore = {
    references: new Map(),
    nextId: 1,
  };

  const generateId = () => `ref-${store.nextId++}`;

  return {
    store,

    list: (
      _projectId: string,
      assetId?: string,
      targetType?: string,
      targetId?: string,
      role?: string,
    ): { references: AssetReferenceInfo[]; total: number } => {
      let refs = Array.from(store.references.values());
      if (assetId) refs = refs.filter((r) => r.assetId === assetId);
      if (targetType) refs = refs.filter((r) => r.targetType === targetType);
      if (targetId) refs = refs.filter((r) => r.targetId === targetId);
      if (role) refs = refs.filter((r) => r.role === role);
      return { references: refs, total: refs.length };
    },

    attach: (
      _projectId: string,
      assetId: string,
      domainType: string,
      targetType: string,
      targetId: string,
      role: string,
    ): AssetReferenceInfo => {
      const refId = generateId();
      const ref: AssetReferenceInfo = {
        referenceId: refId,
        assetId,
        domainType,
        targetType,
        targetId,
        role,
      };
      store.references.set(refId, ref);
      return ref;
    },

    detach: (_projectId: string, referenceId: string): boolean => {
      const ref = store.references.get(referenceId);
      if (ref) {
        store.references.delete(referenceId);
        return true;
      }
      return false;
    },
  };
}

describe('CharacterAssetService', () => {
  let db: BetterSqlite3Database;
  let characterService: CharacterService;
  let assetService: CharacterAssetService;
  let mockAssetRefService: ReturnType<typeof createMockAssetReferenceService>;
  const projectId = 'proj-test-1';

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createProjectTable(db);
    createCharacterTables(db);
    insertTestProject(db, projectId);
    // Disable FK constraints for unit tests — createCharacter uses a placeholder
    // character_id pattern that violates FK. FK constraints are tested in migration tests.
    db.exec('PRAGMA foreign_keys = OFF');
    characterService = new CharacterService(db as any);
    mockAssetRefService = createMockAssetReferenceService();
    assetService = new CharacterAssetService(db as any, mockAssetRefService);
  });

  afterEach(() => {
    db.close();
  });

  // ---- Helpers ----

  function setupCharacterAndState(): {
    collectionId: string;
    characterId: string;
    stateId: string;
  } {
    const coll = characterService.createCollection({ projectId, name: 'Test' });
    const result = characterService.createCharacter({
      projectId,
      collectionId: coll.id,
      name: 'Alice',
    });
    return {
      collectionId: coll.id,
      characterId: result.character.id,
      stateId: result.defaultState.id,
    };
  }

  // ================================================================
  // Constants
  // ================================================================

  describe('CHARACTER_ASSET_ROLES', () => {
    it('should have exactly 15 roles', () => {
      expect(CHARACTER_ASSET_ROLE_VALUES).toHaveLength(15);
    });

    it('should include all portrait roles', () => {
      expect(PORTRAIT_ROLES).toHaveLength(8);
      expect(PORTRAIT_ROLES).toContain('FACE_CLOSEUP');
      expect(PORTRAIT_ROLES).toContain('PORTRAIT');
      expect(PORTRAIT_ROLES).toContain('HALF_BODY');
      expect(PORTRAIT_ROLES).toContain('FULL_BODY');
    });

    it('should include all voice roles', () => {
      expect(VOICE_ROLES).toHaveLength(3);
      expect(VOICE_ROLES).toContain('VOICE_SAMPLE');
      expect(VOICE_ROLES).toContain('SPEECH_SAMPLE');
      expect(VOICE_ROLES).toContain('EMOTION_SAMPLE');
    });

    it('should have CHARACTER_DOMAIN_TYPE = CHARACTER', () => {
      expect(CHARACTER_DOMAIN_TYPE).toBe('CHARACTER');
    });

    it('should have CHARACTER_STATE_TARGET_TYPE = CHARACTER_STATE', () => {
      expect(CHARACTER_STATE_TARGET_TYPE).toBe('CHARACTER_STATE');
    });
  });

  // ================================================================
  // Bind / Unbind
  // ================================================================

  describe('bindAssetToState()', () => {
    it('should bind an asset to a character state with valid role', () => {
      const { stateId } = setupCharacterAndState();

      const ref = assetService.bindAssetToState(projectId, 'asset-1', stateId, 'PORTRAIT');
      expect(ref.referenceId).toBeTruthy();
      expect(ref.assetId).toBe('asset-1');
      expect(ref.targetId).toBe(stateId);
      expect(ref.role).toBe('PORTRAIT');
      expect(ref.domainType).toBe('CHARACTER');
      expect(ref.targetType).toBe('CHARACTER_STATE');
    });

    it('should throw for invalid role', () => {
      const { stateId } = setupCharacterAndState();

      expect(() =>
        assetService.bindAssetToState(projectId, 'asset-1', stateId, 'INVALID_ROLE'),
      ).toThrow(/Invalid character asset role/);
    });

    it('should throw for non-existent state', () => {
      expect(() =>
        assetService.bindAssetToState(projectId, 'asset-1', 'non-existent-state', 'PORTRAIT'),
      ).toThrow();
    });

    it('should bind with context', () => {
      const { stateId } = setupCharacterAndState();

      const ref = assetService.bindAssetToState(projectId, 'asset-1', stateId, 'PORTRAIT', {
        layer: 0,
      });
      expect(ref.referenceId).toBeTruthy();
    });
  });

  describe('M14 additional roles', () => {
    it('keeps the sealed 15 roles and accepts 侧面, 视频参考, and 声纹图 beside them', () => {
      expect(CHARACTER_ASSET_ROLE_VALUES).toHaveLength(15);
      expect(CHARACTER_ASSET_EXTENDED_ROLES).toEqual(['SIDE_VIEW', 'VIDEO_REFERENCE', 'VOICEPRINT']);
      const { stateId } = setupCharacterAndState();
      for (const role of CHARACTER_ASSET_EXTENDED_ROLES) {
        expect(assetService.bindAssetToState(projectId, 'asset-1', stateId, role).role).toBe(role);
      }
      expect(() =>
        assetService.bindAssetToState(projectId, 'asset-1', stateId, 'NOT_A_ROLE'),
      ).toThrow();
    });
  });

  describe('unbindAssetFromState()', () => {
    it('should unbind an asset reference', () => {
      const { stateId } = setupCharacterAndState();
      const ref = assetService.bindAssetToState(projectId, 'asset-1', stateId, 'PORTRAIT');

      const result = assetService.unbindAssetFromState(projectId, ref.referenceId);
      expect(result).toBe(true);
    });

    it('should return false for non-existent reference', () => {
      const result = assetService.unbindAssetFromState(projectId, 'non-existent');
      expect(result).toBe(false);
    });
  });

  // ================================================================
  // Query
  // ================================================================

  describe('listStateReferences()', () => {
    it('should list all references for a state', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-1', stateId, 'PORTRAIT');
      assetService.bindAssetToState(projectId, 'asset-2', stateId, 'VOICE_SAMPLE');

      const result = assetService.listStateReferences(projectId, stateId);
      expect(result.references).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    it('should filter by role', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-1', stateId, 'PORTRAIT');
      assetService.bindAssetToState(projectId, 'asset-2', stateId, 'VOICE_SAMPLE');

      const result = assetService.listStateReferences(projectId, stateId, 'PORTRAIT');
      expect(result.references).toHaveLength(1);
      expect(result.references[0]!.role).toBe('PORTRAIT');
    });

    it('should return empty for state with no references', () => {
      const { stateId } = setupCharacterAndState();

      const result = assetService.listStateReferences(projectId, stateId);
      expect(result.references).toHaveLength(0);
    });
  });

  describe('listCharacterReferences()', () => {
    it('should list references across all states of a character', () => {
      const { characterId, stateId: defaultStateId } = setupCharacterAndState();
      const extraStateId = characterService.createState({
        projectId,
        characterId,
        name: 'Extra',
      }).id;

      assetService.bindAssetToState(projectId, 'asset-1', defaultStateId, 'PORTRAIT');
      assetService.bindAssetToState(projectId, 'asset-2', extraStateId, 'VOICE_SAMPLE');

      const result = assetService.listCharacterReferences(projectId, characterId);
      expect(result.references).toHaveLength(2);
    });

    it('should filter by role across all states', () => {
      const { characterId, stateId: defaultStateId } = setupCharacterAndState();
      const extraStateId = characterService.createState({
        projectId,
        characterId,
        name: 'Extra',
      }).id;

      assetService.bindAssetToState(projectId, 'asset-1', defaultStateId, 'PORTRAIT');
      assetService.bindAssetToState(projectId, 'asset-2', extraStateId, 'VOICE_SAMPLE');
      assetService.bindAssetToState(projectId, 'asset-3', extraStateId, 'PORTRAIT');

      const result = assetService.listCharacterReferences(projectId, characterId, 'PORTRAIT');
      expect(result.references).toHaveLength(2);
    });
  });

  // ================================================================
  // Portrait / Face / Voice Resolvers (M05-10)
  // ================================================================

  describe('resolvePortrait()', () => {
    it('should resolve FACE_CLOSEUP first', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-face', stateId, 'FACE_CLOSEUP');
      assetService.bindAssetToState(projectId, 'asset-portrait', stateId, 'PORTRAIT');

      const result = assetService.resolvePortrait(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('FACE_CLOSEUP');
    });

    it('should resolve PORTRAIT when no FACE_CLOSEUP', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-portrait', stateId, 'PORTRAIT');
      assetService.bindAssetToState(projectId, 'asset-half', stateId, 'HALF_BODY');

      const result = assetService.resolvePortrait(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('PORTRAIT');
    });

    it('should resolve HALF_BODY when no FACE_CLOSEUP or PORTRAIT', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-half', stateId, 'HALF_BODY');
      assetService.bindAssetToState(projectId, 'asset-full', stateId, 'FULL_BODY');

      const result = assetService.resolvePortrait(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('HALF_BODY');
    });

    it('should resolve FULL_BODY as last resort', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-full', stateId, 'FULL_BODY');

      const result = assetService.resolvePortrait(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('FULL_BODY');
    });

    it('should return null when no portrait roles bound', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-voice', stateId, 'VOICE_SAMPLE');

      const result = assetService.resolvePortrait(projectId, stateId);
      expect(result).toBeNull();
    });

    it('should return null when no assets bound', () => {
      const { stateId } = setupCharacterAndState();

      const result = assetService.resolvePortrait(projectId, stateId);
      expect(result).toBeNull();
    });
  });

  describe('resolveFaceCloseup()', () => {
    it('should resolve FACE_CLOSEUP when available', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-face', stateId, 'FACE_CLOSEUP');

      const result = assetService.resolveFaceCloseup(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('FACE_CLOSEUP');
    });

    it('should return null when no FACE_CLOSEUP', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-portrait', stateId, 'PORTRAIT');

      const result = assetService.resolveFaceCloseup(projectId, stateId);
      expect(result).toBeNull();
    });
  });

  describe('resolveVoice()', () => {
    it('should resolve VOICE_SAMPLE first', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-voice', stateId, 'VOICE_SAMPLE');
      assetService.bindAssetToState(projectId, 'asset-speech', stateId, 'SPEECH_SAMPLE');

      const result = assetService.resolveVoice(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('VOICE_SAMPLE');
    });

    it('should resolve SPEECH_SAMPLE when no VOICE_SAMPLE', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-speech', stateId, 'SPEECH_SAMPLE');
      assetService.bindAssetToState(projectId, 'asset-emotion', stateId, 'EMOTION_SAMPLE');

      const result = assetService.resolveVoice(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('SPEECH_SAMPLE');
    });

    it('should resolve EMOTION_SAMPLE as last resort', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-emotion', stateId, 'EMOTION_SAMPLE');

      const result = assetService.resolveVoice(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('EMOTION_SAMPLE');
    });

    it('should return null when no voice roles bound', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-portrait', stateId, 'PORTRAIT');

      const result = assetService.resolveVoice(projectId, stateId);
      expect(result).toBeNull();
    });
  });

  describe('resolveFullBody()', () => {
    it('should resolve FULL_BODY first', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-full', stateId, 'FULL_BODY');
      assetService.bindAssetToState(projectId, 'asset-half', stateId, 'HALF_BODY');

      const result = assetService.resolveFullBody(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('FULL_BODY');
    });

    it('should resolve HALF_BODY when no FULL_BODY', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-half', stateId, 'HALF_BODY');
      assetService.bindAssetToState(projectId, 'asset-portrait', stateId, 'PORTRAIT');

      const result = assetService.resolveFullBody(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('HALF_BODY');
    });

    it('should resolve PORTRAIT as last resort', () => {
      const { stateId } = setupCharacterAndState();
      assetService.bindAssetToState(projectId, 'asset-portrait', stateId, 'PORTRAIT');

      const result = assetService.resolveFullBody(projectId, stateId);
      expect(result).not.toBeNull();
      expect(result!.role).toBe('PORTRAIT');
    });
  });
});
