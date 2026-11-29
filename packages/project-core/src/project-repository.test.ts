/**
 * Project Repository Tests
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
import { ProjectRepository, type CreateProjectInput } from './project-repository';
import { HairuiboError } from '@hairuibo/error-codes';

// Schema for t_project table
const PROJECT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS t_project (
    id                    TEXT PRIMARY KEY NOT NULL,
    name                  TEXT NOT NULL,
    type                  TEXT NOT NULL,
    description           TEXT,
    aspect_ratio          TEXT,
    resolution_width      INTEGER,
    resolution_height     INTEGER,
    target_duration_sec   INTEGER,
    target_episode_count  INTEGER,
    storage_path          TEXT NOT NULL,
    project_format_version INTEGER NOT NULL DEFAULT 1,
    metadata              TEXT,
    created_at            TEXT NOT NULL,
    updated_at            TEXT NOT NULL,
    last_opened_at        TEXT,
    archived_at           TEXT,
    deleted_at            TEXT
  );
`;

let db: BetterSqlite3Database;
let repo: ProjectRepository;

const VALID_INPUT: CreateProjectInput = {
  name: 'Test Movie',
  type: 'MOVIE',
  storagePath: '/tmp/test-project',
};

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  db.exec(PROJECT_SCHEMA);
  repo = new ProjectRepository(db as any);
});

afterEach(() => {
  db.close();
});

describe('ProjectRepository', () => {
  describe('create', () => {
    it('should create a project and return it', () => {
      const project = repo.create(VALID_INPUT);

      expect(project.id).toBeTruthy();
      expect(project.name).toBe('Test Movie');
      expect(project.type).toBe('MOVIE');
      expect(project.storagePath).toBe('/tmp/test-project');
      expect(project.projectFormatVersion).toBe(1);
      expect(project.createdAt).toBeTruthy();
      expect(project.archivedAt).toBeNull();
      expect(project.deletedAt).toBeNull();
    });

    it('should throw for invalid project type', () => {
      expect(() => repo.create({ ...VALID_INPUT, type: 'INVALID_TYPE' })).toThrow(HairuiboError);
    });

    it('should use default projectFormatVersion of 1', () => {
      const project = repo.create(VALID_INPUT);
      expect(project.projectFormatVersion).toBe(1);
    });

    it('should accept optional fields', () => {
      const project = repo.create({
        ...VALID_INPUT,
        description: 'A test movie',
        aspectRatio: '16:9',
        resolutionWidth: 3840,
        resolutionHeight: 2160,
      });
      expect(project.description).toBe('A test movie');
      expect(project.aspectRatio).toBe('16:9');
      expect(project.resolutionWidth).toBe(3840);
      expect(project.resolutionHeight).toBe(2160);
    });
  });

  describe('findById', () => {
    it('should find a project by ID', () => {
      const created = repo.create(VALID_INPUT);
      const found = repo.findById(created.id);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
      expect(found!.name).toBe('Test Movie');
    });

    it('should return null for non-existent ID', () => {
      const found = repo.findById('nonexistent-id');
      expect(found).toBeNull();
    });
  });

  describe('update', () => {
    it('should update project name', () => {
      const created = repo.create(VALID_INPUT);
      const updated = repo.update(created.id, { name: 'Renamed Movie' });
      expect(updated.name).toBe('Renamed Movie');
    });

    it('should update archivedAt', () => {
      const created = repo.create(VALID_INPUT);
      const updated = repo.update(created.id, { archivedAt: '2025-06-01T00:00:00.000Z' });
      expect(updated.archivedAt).toBe('2025-06-01T00:00:00.000Z');
    });
  });

  describe('findByStoragePath', () => {
    it('should find project by storage path', () => {
      repo.create(VALID_INPUT);
      const found = repo.findByStoragePath('/tmp/test-project');
      expect(found).not.toBeNull();
      expect(found!.name).toBe('Test Movie');
    });

    it('should return null for unknown path', () => {
      const found = repo.findByStoragePath('/nonexistent/path');
      expect(found).toBeNull();
    });
  });

  describe('findActive', () => {
    it('should return non-archived, non-deleted projects', () => {
      repo.create({ ...VALID_INPUT, name: 'Active 1' });
      repo.create({ ...VALID_INPUT, name: 'Active 2', storagePath: '/tmp/test-project-2' });

      const active = repo.findActive();
      expect(active).toHaveLength(2);
    });

    it('should exclude archived projects', () => {
      const created = repo.create(VALID_INPUT);
      repo.archive(created.id);

      const active = repo.findActive();
      expect(active).toHaveLength(0);
    });
  });

  describe('findArchived', () => {
    it('should return archived projects', () => {
      const created = repo.create(VALID_INPUT);
      repo.archive(created.id);

      const archived = repo.findArchived();
      expect(archived).toHaveLength(1);
      expect(archived[0]!.id).toBe(created.id);
    });
  });

  describe('archive / unarchive', () => {
    it('should archive a project', () => {
      const created = repo.create(VALID_INPUT);
      repo.archive(created.id);

      const found = repo.findById(created.id);
      expect(found!.archivedAt).not.toBeNull();
    });

    it('should unarchive a project', () => {
      const created = repo.create(VALID_INPUT);
      repo.archive(created.id);
      repo.unarchive(created.id);

      const found = repo.findById(created.id);
      expect(found!.archivedAt).toBeNull();
    });
  });

  describe('updateLastOpenedAt', () => {
    it('should update lastOpenedAt', () => {
      const created = repo.create(VALID_INPUT);
      expect(created.lastOpenedAt).toBeNull();

      repo.updateLastOpenedAt(created.id);
      const found = repo.findById(created.id);
      expect(found!.lastOpenedAt).not.toBeNull();
    });
  });

  describe('hardDelete', () => {
    it('should permanently delete a project', () => {
      const created = repo.create(VALID_INPUT);
      repo.hardDelete(created.id);

      const found = repo.findById(created.id, true);
      expect(found).toBeNull();
    });
  });
});
