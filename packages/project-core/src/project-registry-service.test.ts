/**
 * Project Registry Service Tests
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
import { ProjectRegistryService } from './project-registry-service';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

// Schema for t_registered_project table (AppRegistry)
const REGISTRY_SCHEMA = `
  CREATE TABLE IF NOT EXISTS t_registered_project (
    id              TEXT PRIMARY KEY NOT NULL,
    project_id      TEXT NOT NULL UNIQUE,
    project_path    TEXT NOT NULL,
    last_seen_at    TEXT NOT NULL,
    last_known_status TEXT NOT NULL DEFAULT 'active',
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at      TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_registered_project_path ON t_registered_project(project_path);
  CREATE INDEX IF NOT EXISTS idx_registered_project_deleted ON t_registered_project(deleted_at);
`;

let db: BetterSqlite3Database;
let service: ProjectRegistryService;

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  db.exec(REGISTRY_SCHEMA);
  service = new ProjectRegistryService();
});

afterEach(() => {
  db.close();
});

describe('ProjectRegistryService', () => {
  // ---- registerProject ----

  describe('registerProject', () => {
    it('should create new registration', () => {
      const result = service.registerProject('proj-1', '/path/to/project', db as any);

      expect(result.projectId).toBe('proj-1');
      expect(result.projectPath).toBe('/path/to/project');
      expect(result.lastKnownStatus).toBe('active');
      expect(result.deletedAt).toBeNull();
    });

    it('should update existing registration (re-register)', () => {
      // First registration
      service.registerProject('proj-1', '/path/to/project', db as any);

      // Re-register (should update, not create duplicate)
      const result = service.registerProject('proj-1', '/path/to/project', db as any);

      expect(result.projectId).toBe('proj-1');
      expect(result.lastKnownStatus).toBe('active');

      // Should only have one entry
      const entries = service.listRecentProjects(db as any);
      expect(entries).toHaveLength(1);
    });

    it('should set status to active on re-register', () => {
      service.registerProject('proj-1', '/path/to/project', db as any);
      service.updateStatus('proj-1', 'missing', db as any);

      // Re-register should set status back to active
      const result = service.registerProject('proj-1', '/path/to/project', db as any);
      expect(result.lastKnownStatus).toBe('active');
    });
  });

  // ---- updateRecentMetadata ----

  describe('updateRecentMetadata', () => {
    it('should update lastSeenAt timestamp', async () => {
      service.registerProject('proj-1', '/path/to/project', db as any);
      const before = service.getRegisteredProject('proj-1', db as any)!;

      // Delay to ensure timestamp changes (nowIso has millisecond precision)
      await new Promise((resolve) => setTimeout(resolve, 2));

      service.updateRecentMetadata('proj-1', db as any);

      const after = service.getRegisteredProject('proj-1', db as any)!;
      expect(after.lastSeenAt).not.toBe(before.lastSeenAt);
    });

    it('should update status when provided', () => {
      service.registerProject('proj-1', '/path/to/project', db as any);

      service.updateRecentMetadata('proj-1', db as any, 'archived');

      const result = service.getRegisteredProject('proj-1', db as any)!;
      expect(result.lastKnownStatus).toBe('archived');
    });

    it('should not change status when not provided', () => {
      service.registerProject('proj-1', '/path/to/project', db as any);

      service.updateRecentMetadata('proj-1', db as any);

      const result = service.getRegisteredProject('proj-1', db as any)!;
      expect(result.lastKnownStatus).toBe('active');
    });
  });

  // ---- listRecentProjects ----

  describe('listRecentProjects', () => {
    it('should return empty list when no projects', () => {
      const result = service.listRecentProjects(db as any);
      expect(result).toHaveLength(0);
    });

    it('should return all active registrations', () => {
      service.registerProject('proj-1', '/path/a', db as any);
      service.registerProject('proj-2', '/path/b', db as any);

      const result = service.listRecentProjects(db as any);
      expect(result).toHaveLength(2);
    });

    it('should respect limit option', () => {
      service.registerProject('proj-1', '/path/a', db as any);
      service.registerProject('proj-2', '/path/b', db as any);
      service.registerProject('proj-3', '/path/c', db as any);

      const result = service.listRecentProjects(db as any, { limit: 2 });
      expect(result).toHaveLength(2);
    });

    it('should filter by status', () => {
      service.registerProject('proj-1', '/path/a', db as any);
      service.registerProject('proj-2', '/path/b', db as any);
      service.updateStatus('proj-2', 'missing', db as any);

      const result = service.listRecentProjects(db as any, { statusFilter: 'missing' });
      expect(result).toHaveLength(1);
      expect(result[0]!.registration.projectId).toBe('proj-2');
    });

    it('should return null healthCheck when not requested', () => {
      service.registerProject('proj-1', '/path/a', db as any);

      const result = service.listRecentProjects(db as any);
      expect(result[0]!.healthCheck).toBeNull();
    });

    it('should include healthCheck when requested', () => {
      service.registerProject('proj-1', '/path/a', db as any);

      const result = service.listRecentProjects(db as any, { includeHealthCheck: true });
      // Path doesn't exist, so health check should return MISSING
      expect(result[0]!.healthCheck).not.toBeNull();
      expect(result[0]!.healthCheck!.status).toBe('MISSING');
    });
  });

  // ---- resolveProjectRoot ----

  describe('resolveProjectRoot', () => {
    it('should return project path for registered project', () => {
      service.registerProject('proj-1', '/path/to/project', db as any);

      const result = service.resolveProjectRoot('proj-1', db as any);
      expect(result).toBe('/path/to/project');
    });

    it('should return null for unregistered project', () => {
      const result = service.resolveProjectRoot('unknown', db as any);
      expect(result).toBeNull();
    });
  });

  // ---- getRegisteredProject ----

  describe('getRegisteredProject', () => {
    it('should return registered project', () => {
      service.registerProject('proj-1', '/path/to/project', db as any);

      const result = service.getRegisteredProject('proj-1', db as any);
      expect(result).not.toBeNull();
      expect(result!.projectId).toBe('proj-1');
      expect(result!.projectPath).toBe('/path/to/project');
    });

    it('should return null for unregistered project', () => {
      const result = service.getRegisteredProject('unknown', db as any);
      expect(result).toBeNull();
    });
  });

  // ---- removeRegistration ----

  describe('removeRegistration', () => {
    it('should soft-delete registration', () => {
      service.registerProject('proj-1', '/path/to/project', db as any);

      service.removeRegistration('proj-1', db as any);

      // Should no longer appear in active list
      const result = service.getRegisteredProject('proj-1', db as any);
      expect(result).toBeNull();
    });

    it('should throw PROJECT_NOT_FOUND for unregistered project', () => {
      expect(() => service.removeRegistration('unknown', db as any)).toThrow(HairuiboError);
      expect(() => service.removeRegistration('unknown', db as any)).toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_NOT_FOUND }),
      );
    });
  });

  // ---- updateStatus ----

  describe('updateStatus', () => {
    it('should update project status', () => {
      service.registerProject('proj-1', '/path/to/project', db as any);

      service.updateStatus('proj-1', 'archived', db as any);

      const result = service.getRegisteredProject('proj-1', db as any)!;
      expect(result.lastKnownStatus).toBe('archived');
    });
  });

  // ---- batchHealthCheck ----

  describe('batchHealthCheck', () => {
    it('should run health checks on all active projects', () => {
      service.registerProject('proj-1', '/path/a', db as any);
      service.registerProject('proj-2', '/path/b', db as any);

      const results = service.batchHealthCheck(db as any);

      expect(results.size).toBe(2);
      expect(results.has('proj-1')).toBe(true);
      expect(results.has('proj-2')).toBe(true);
    });

    it('should update status based on health check result', () => {
      service.registerProject('proj-1', '/nonexistent/path', db as any);

      service.batchHealthCheck(db as any);

      // Path doesn't exist, so status should be updated to 'missing'
      const result = service.getRegisteredProject('proj-1', db as any)!;
      expect(result.lastKnownStatus).toBe('missing');
    });

    it('should skip soft-deleted projects', () => {
      service.registerProject('proj-1', '/path/a', db as any);
      service.registerProject('proj-2', '/path/b', db as any);
      service.removeRegistration('proj-1', db as any);

      const results = service.batchHealthCheck(db as any);

      // Only proj-2 should be checked (proj-1 is soft-deleted)
      expect(results.size).toBe(1);
      expect(results.has('proj-2')).toBe(true);
    });
  });
});
