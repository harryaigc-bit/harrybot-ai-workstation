/**
 * Project AI Settings Repository Tests
 *
 * Integration tests using sql.js (WASM SQLite) instead of better-sqlite3 native.
 * This allows tests to run without native module compilation.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  ProjectAISettingsRepository,
  type CreateProjectAISettingsInput,
} from './project-ai-settings-repository';
import { HairuiboError } from '@hairuibo/error-codes';

// Schema for t_project_ai_settings table
const AI_SETTINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS t_project_ai_settings (
    id                              TEXT PRIMARY KEY NOT NULL,
    project_id                      TEXT NOT NULL UNIQUE,
    default_text_model_profile_id   TEXT,
    default_image_model_profile_id  TEXT,
    default_video_model_profile_id  TEXT,
    default_vision_model_profile_id TEXT,
    default_audio_model_profile_id  TEXT,
    routing_mode                    TEXT NOT NULL DEFAULT 'DEFAULT',
    metadata                        TEXT,
    created_at                      TEXT NOT NULL,
    updated_at                      TEXT NOT NULL
  );
`;

let db: BetterSqlite3Database;
let repo: ProjectAISettingsRepository;

const VALID_INPUT: CreateProjectAISettingsInput = {
  projectId: '550e8400-e29b-41d4-a716-446655440000',
};

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  db.exec(AI_SETTINGS_SCHEMA);
  repo = new ProjectAISettingsRepository(db as any);
});

afterEach(() => {
  db.close();
});

describe('ProjectAISettingsRepository', () => {
  describe('create', () => {
    it('should create AI settings with defaults', () => {
      const settings = repo.create(VALID_INPUT);

      expect(settings.id).toBeTruthy();
      expect(settings.projectId).toBe(VALID_INPUT.projectId);
      expect(settings.routingMode).toBe('DEFAULT');
      expect(settings.defaultTextModelProfileId).toBeNull();
      expect(settings.createdAt).toBeTruthy();
    });

    it('should create AI settings with custom values', () => {
      const settings = repo.create({
        projectId: VALID_INPUT.projectId,
        defaultTextModelProfileId: 'text-model-123',
        routingMode: 'MANUAL',
      });

      expect(settings.defaultTextModelProfileId).toBe('text-model-123');
      expect(settings.routingMode).toBe('MANUAL');
    });

    it('should throw for invalid routing mode', () => {
      expect(() => repo.create({ ...VALID_INPUT, routingMode: 'INVALID' })).toThrow(HairuiboError);
    });
  });

  describe('getByProjectId', () => {
    it('should get settings by project ID', () => {
      repo.create(VALID_INPUT);
      const settings = repo.getByProjectId(VALID_INPUT.projectId);
      expect(settings).not.toBeNull();
      expect(settings!.projectId).toBe(VALID_INPUT.projectId);
    });

    it('should return null for non-existent project ID', () => {
      const settings = repo.getByProjectId('nonexistent');
      expect(settings).toBeNull();
    });
  });

  describe('update', () => {
    it('should update text model profile', () => {
      repo.create(VALID_INPUT);
      const updated = repo.update(VALID_INPUT.projectId, {
        defaultTextModelProfileId: 'new-text-model',
      });
      expect(updated.defaultTextModelProfileId).toBe('new-text-model');
    });

    it('should update routing mode', () => {
      repo.create(VALID_INPUT);
      const updated = repo.update(VALID_INPUT.projectId, {
        routingMode: 'MANUAL',
      });
      expect(updated.routingMode).toBe('MANUAL');
    });

    it('should clear model profile by setting to null', () => {
      repo.create({ ...VALID_INPUT, defaultTextModelProfileId: 'text-model' });
      const updated = repo.update(VALID_INPUT.projectId, {
        defaultTextModelProfileId: null,
      });
      expect(updated.defaultTextModelProfileId).toBeNull();
    });
  });

  describe('deleteByProjectId', () => {
    it('should delete settings by project ID', () => {
      repo.create(VALID_INPUT);
      repo.deleteByProjectId(VALID_INPUT.projectId);

      const settings = repo.getByProjectId(VALID_INPUT.projectId);
      expect(settings).toBeNull();
    });
  });
});
