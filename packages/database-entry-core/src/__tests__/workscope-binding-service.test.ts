/**
 * WorkScopeBindingService Tests (M08-A31)
 *
 * Tests the WorkScope-aware binding service that wraps DatabaseBindingService
 * with typed WorkScopeRef contract and consumer-facing BindingStatus.
 *
 * Test setup:
 * - globalDb: GLOBAL scope migrations (t_database_entry, t_database_entry_asset_ref, etc.)
 * - projectDb: PROJECT scope migrations (t_asset_link, t_database_entry_binding_snapshot, t_project)
 *
 * A31 Key Rules verified:
 * - WorkScopeRef V1: scopeType must be 'PROJECT', scopeId is Project.id
 * - BindingStatus: 5-value consumer enum (CURRENT/UPDATE_AVAILABLE/SOURCE_MISSING/DISCONNECTED/LOCAL_FORK)
 * - toBindingStatus: LOCAL_MODIFIED+FORKED → LOCAL_FORK
 * - All methods validate WorkScopeRef before delegation
 * - A27 read aggregation: DatabaseEntry + DatabaseEntryAssetRef
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { WorkScopeBindingService } from '../workscope-binding-service';
import {
  createProjectScopeRef,
  isValidWorkScopeRef,
  toBindingStatus,
} from '../workscope-binding-service';
import { DatabaseEntryService } from '../database-entry-service';
import { DatabaseEntryAssetRefRepository } from '../database-entry-asset-ref-repository';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { WorkScopeRef } from '@hairuibo/shared-types';

// ---- Test Helpers ----

const PROJECT_ID = 'test-project-001';

/** Seed a minimal project row so FK constraints pass */
function seedProject(db: Database.Database, projectId: string = PROJECT_ID): void {
  db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
    projectId,
    'Test Project',
    'FILM',
    '/tmp/test-project',
  );
}

/** Fix test schema to match current code expectations */
function fixTestSchema(db: Database.Database): void {
  try {
    db.exec(
      "ALTER TABLE t_database_entry ADD COLUMN source_identity TEXT NOT NULL DEFAULT 'USER_CREATED'",
    );
  } catch {
    /* already exists */
  }
  try {
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_db_entry_source_identity ON t_database_entry(source_identity)',
    );
  } catch {
    /* already exists */
  }
  try {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN entry_type TEXT');
  } catch {
    /* already exists */
  }
  try {
    db.exec('UPDATE t_database_entry SET entry_type = category WHERE entry_type IS NULL');
  } catch {
    /* no rows */
  }
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_db_entry_entry_type ON t_database_entry(entry_type)');
  } catch {
    /* already exists */
  }
  // M08-A07: t_database_entry_version table (required by DatabaseBindingService.bindEntryToProject)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS t_database_entry_version (
        id                TEXT PRIMARY KEY NOT NULL,
        entry_id          TEXT NOT NULL,
        version_number    INTEGER NOT NULL,
        checksum          TEXT NOT NULL,
        source_version    TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        created_by        TEXT,
        source            TEXT,
        metadata          TEXT,
        FOREIGN KEY (entry_id) REFERENCES t_database_entry(id) ON DELETE CASCADE
      )
    `);
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_db_entry_version_entry ON t_database_entry_version(entry_id)',
    );
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_db_entry_version_entry_num ON t_database_entry_version(entry_id, version_number)',
    );
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_db_entry_version_checksum ON t_database_entry_version(checksum)',
    );
  } catch {
    /* already exists */
  }
}

// ---- Tests ----

describe('WorkScopeBindingService (M08-A31)', () => {
  let globalDb: Database.Database;
  let projectDb: Database.Database;
  let globalRawDb: BetterSqlite3Database;
  let projectRawDb: BetterSqlite3Database;
  let service: WorkScopeBindingService;
  let entryService: DatabaseEntryService;
  const workScope: WorkScopeRef = { scopeType: 'PROJECT', scopeId: PROJECT_ID };

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    globalRawDb = createTestDatabase();
    globalDb = globalRawDb as unknown as Database.Database;
    const globalRunner = new MigrationRunner();
    const globalMigrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
    globalRunner.run(globalDb, globalMigrations);
    fixTestSchema(globalDb);

    projectRawDb = createTestDatabase();
    projectDb = projectRawDb as unknown as Database.Database;
    const projectRunner = new MigrationRunner();
    const projectMigrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    projectRunner.run(projectDb, projectMigrations);

    seedProject(projectDb);

    service = new WorkScopeBindingService(globalDb, projectDb);
    entryService = new DatabaseEntryService(globalDb);
  });

  afterEach(() => {
    globalRawDb.close();
    projectRawDb.close();
  });

  // ================================================================
  // 1. WorkScopeRef Validation
  // ================================================================

  describe('1. WorkScopeRef Validation', () => {
    it('should accept valid PROJECT WorkScopeRef', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Test' });
      expect(() =>
        service.bindToWorkScope({
          sourceEntryId: entry.id,
          workScope: { scopeType: 'PROJECT', scopeId: PROJECT_ID },
        }),
      ).not.toThrow();
    });

    it('should reject invalid WorkScopeRef with WORKSCOPE_REF_INVALID (E_1600)', () => {
      expect(() =>
        service.bindToWorkScope({
          sourceEntryId: 'some-id',
          workScope: { scopeType: 'PROJECT', scopeId: '' },
        }),
      ).toThrow(HairuiboError);

      try {
        service.bindToWorkScope({
          sourceEntryId: 'some-id',
          workScope: { scopeType: 'PROJECT', scopeId: '' },
        });
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_REF_INVALID,
        );
      }
    });

    it('should reject unsupported scopeType with WORKSCOPE_REF_UNSUPPORTED_TYPE (E_1601)', () => {
      expect(() =>
        service.bindToWorkScope({
          sourceEntryId: 'some-id',
          workScope: { scopeType: 'WORKSPACE' as 'PROJECT', scopeId: PROJECT_ID },
        }),
      ).toThrow(HairuiboError);

      try {
        service.bindToWorkScope({
          sourceEntryId: 'some-id',
          workScope: { scopeType: 'WORKSPACE' as 'PROJECT', scopeId: PROJECT_ID },
        });
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_REF_UNSUPPORTED_TYPE,
        );
      }
    });
  });

  // ================================================================
  // 2. bindToWorkScope
  // ================================================================

  describe('2. bindToWorkScope', () => {
    it('should create REFERENCE binding with CURRENT status and snapshot', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Bind Test' });
      const result = service.bindToWorkScope({
        sourceEntryId: entry.id,
        workScope,
      });

      expect(result.binding.sourceEntryId).toBe(entry.id);
      expect(result.binding.projectId).toBe(PROJECT_ID);
      expect(result.binding.bindingState).toBe('CURRENT');
      expect(result.binding.relationshipType).toBe('REFERENCE');
      expect(result.status).toBe('CURRENT');
      expect(result.workScope).toEqual(workScope);
      expect(result.snapshot).toBeDefined();
      expect(result.snapshot!.sourceEntryId).toBe(entry.id);
    });

    it('should create binding with COPY relationship type', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Copy Test' });
      const result = service.bindToWorkScope({
        sourceEntryId: entry.id,
        workScope,
        relationshipType: 'COPY',
      });

      expect(result.binding.relationshipType).toBe('COPY');
      expect(result.status).toBe('CURRENT');
    });

    it('should throw on duplicate binding', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Dup Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      expect(() => service.bindToWorkScope({ sourceEntryId: entry.id, workScope })).toThrow();
    });

    it('should throw on invalid WorkScopeRef', () => {
      expect(() =>
        service.bindToWorkScope({
          sourceEntryId: 'some-id',
          workScope: { scopeType: 'PROJECT', scopeId: '' },
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ================================================================
  // 3. unbindFromWorkScope
  // ================================================================

  describe('3. unbindFromWorkScope', () => {
    it('should disconnect binding successfully', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Unbind Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      const result = service.unbindFromWorkScope({ sourceEntryId: entry.id, workScope });
      expect(result).toBe(true);

      const binding = service.getWorkScopeBinding(entry.id, workScope);
      expect(binding).not.toBeNull();
      expect(binding!.binding.bindingState).toBe('DISCONNECTED');
      expect(binding!.status).toBe('DISCONNECTED');
    });

    it('should throw on binding not found', () => {
      expect(() =>
        service.unbindFromWorkScope({
          sourceEntryId: 'nonexistent',
          workScope,
        }),
      ).toThrow();
    });

    it('should throw on invalid WorkScopeRef', () => {
      expect(() =>
        service.unbindFromWorkScope({
          sourceEntryId: 'some-id',
          workScope: { scopeType: 'PROJECT', scopeId: '' },
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ================================================================
  // 4. copyToWorkScope
  // ================================================================

  describe('4. copyToWorkScope', () => {
    it('should create COPY binding with CURRENT status', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Copy WS Test' });
      const result = service.copyToWorkScope({ sourceEntryId: entry.id, workScope });

      expect(result.binding.sourceEntryId).toBe(entry.id);
      expect(result.binding.relationshipType).toBe('COPY');
      expect(result.status).toBe('CURRENT');
      expect(result.snapshot).toBeDefined();
    });

    it('should throw on duplicate binding', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Copy Dup' });
      service.copyToWorkScope({ sourceEntryId: entry.id, workScope });

      expect(() => service.copyToWorkScope({ sourceEntryId: entry.id, workScope })).toThrow();
    });

    it('should throw on invalid WorkScopeRef', () => {
      expect(() =>
        service.copyToWorkScope({
          sourceEntryId: 'some-id',
          workScope: { scopeType: 'PROJECT', scopeId: '' },
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ================================================================
  // 5. getWorkScopeBinding
  // ================================================================

  describe('5. getWorkScopeBinding', () => {
    it('should return binding with status and snapshot', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Get Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      const result = service.getWorkScopeBinding(entry.id, workScope);
      expect(result).not.toBeNull();
      expect(result!.binding.sourceEntryId).toBe(entry.id);
      expect(result!.status).toBe('CURRENT');
      expect(result!.snapshot).toBeDefined();
      expect(result!.workScope).toEqual(workScope);
    });

    it('should return null when binding not found', () => {
      const result = service.getWorkScopeBinding('nonexistent', workScope);
      expect(result).toBeNull();
    });

    it('should throw on invalid WorkScopeRef', () => {
      expect(() =>
        service.getWorkScopeBinding('some-id', {
          scopeType: 'PROJECT',
          scopeId: '',
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ================================================================
  // 6. refreshWorkScopeBinding
  // ================================================================

  describe('6. refreshWorkScopeBinding', () => {
    it('should refresh binding state and return updated result', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Refresh Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      const result = service.refreshWorkScopeBinding(entry.id, workScope);
      expect(result.binding.sourceEntryId).toBe(entry.id);
      expect(result.status).toBe('CURRENT');
      expect(result.snapshot).toBeDefined();
    });

    it('should throw on invalid WorkScopeRef', () => {
      expect(() =>
        service.refreshWorkScopeBinding('some-id', {
          scopeType: 'PROJECT',
          scopeId: '',
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ================================================================
  // 7. compareWorkScopeBinding
  // ================================================================

  describe('7. compareWorkScopeBinding', () => {
    it('should return comparison result for bound entry', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Compare Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      const result = service.compareWorkScopeBinding(entry.id, workScope);
      expect(result).toBeDefined();
    });

    it('should throw on invalid WorkScopeRef', () => {
      expect(() =>
        service.compareWorkScopeBinding('some-id', {
          scopeType: 'PROJECT',
          scopeId: '',
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ================================================================
  // 8. forkWorkScopeBinding
  // ================================================================

  describe('8. forkWorkScopeBinding', () => {
    it('should fork binding and return LOCAL_FORK status', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Fork Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      const result = service.forkWorkScopeBinding(entry.id, workScope, 'Forked Name');
      expect(result.binding.sourceEntryId).toBe(entry.id);
      expect(result.binding.bindingState).toBe('FORKED');
      expect(result.status).toBe('LOCAL_FORK');
      expect(result.snapshot).toBeDefined();
    });

    it('should throw on invalid WorkScopeRef', () => {
      expect(() =>
        service.forkWorkScopeBinding('some-id', {
          scopeType: 'PROJECT',
          scopeId: '',
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ================================================================
  // 9. updateFromSource
  // ================================================================

  describe('9. updateFromSource', () => {
    it('should update from source and return CURRENT status', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'Update Test',
        contentJson: '{"v": 1}',
      });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      // Modify source to trigger UPDATE_AVAILABLE
      entryService.updateEntry(entry.id, { contentJson: '{"v": 2}' });
      service.refreshWorkScopeBinding(entry.id, workScope);

      const result = service.updateFromSource(entry.id, workScope);
      expect(result.binding.sourceEntryId).toBe(entry.id);
      expect(result.status).toBe('CURRENT');
      expect(result.snapshot).toBeDefined();
    });

    it('should throw on invalid WorkScopeRef', () => {
      expect(() =>
        service.updateFromSource('some-id', {
          scopeType: 'PROJECT',
          scopeId: '',
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ================================================================
  // 10. listWorkScopeBindings
  // ================================================================

  describe('10. listWorkScopeBindings', () => {
    it('should list all bindings for a WorkScope', () => {
      const entry1 = entryService.createEntry({ category: 'EXPRESSION', name: 'List 1' });
      const entry2 = entryService.createEntry({ category: 'ACTION', name: 'List 2' });
      service.bindToWorkScope({ sourceEntryId: entry1.id, workScope });
      service.bindToWorkScope({ sourceEntryId: entry2.id, workScope });

      const result = service.listWorkScopeBindings({ workScope });
      expect(result.records.length).toBe(2);
      expect(result.total).toBe(2);
    });

    it('should filter by BindingStatus', () => {
      const entry1 = entryService.createEntry({ category: 'EXPRESSION', name: 'Filter 1' });
      const entry2 = entryService.createEntry({ category: 'ACTION', name: 'Filter 2' });
      service.bindToWorkScope({ sourceEntryId: entry1.id, workScope });
      service.bindToWorkScope({ sourceEntryId: entry2.id, workScope });

      // Disconnect one
      service.unbindFromWorkScope({ sourceEntryId: entry2.id, workScope });

      const currentResult = service.listWorkScopeBindings({ workScope, status: 'CURRENT' });
      expect(currentResult.records.length).toBe(1);
      expect(currentResult.records[0]!.status).toBe('CURRENT');

      const disconnectedResult = service.listWorkScopeBindings({
        workScope,
        status: 'DISCONNECTED',
      });
      expect(disconnectedResult.records.length).toBe(1);
      expect(disconnectedResult.records[0]!.status).toBe('DISCONNECTED');
    });

    it('should apply pagination', () => {
      const entries = Array.from({ length: 5 }, (_, i) =>
        entryService.createEntry({ category: 'EXPRESSION', name: `Page ${i}` }),
      );
      for (const entry of entries) {
        service.bindToWorkScope({ sourceEntryId: entry.id, workScope });
      }

      const page1 = service.listWorkScopeBindings({ workScope, limit: 2, offset: 0 });
      expect(page1.records.length).toBe(2);
      expect(page1.total).toBe(5);

      const page2 = service.listWorkScopeBindings({ workScope, limit: 2, offset: 2 });
      expect(page2.records.length).toBe(2);

      const page3 = service.listWorkScopeBindings({ workScope, limit: 2, offset: 4 });
      expect(page3.records.length).toBe(1);
    });
  });

  // ================================================================
  // 11. getWorkScopeBindingWithSource (A27 read aggregation)
  // ================================================================

  describe('11. getWorkScopeBindingWithSource', () => {
    it('should return binding with source entry and asset refs', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Agg Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      const result = service.getWorkScopeBindingWithSource(entry.id, workScope);
      expect(result).not.toBeNull();
      expect(result!.binding.sourceEntryId).toBe(entry.id);
      expect(result!.sourceEntry).not.toBeNull();
      expect(result!.sourceEntry!.id).toBe(entry.id);
      expect(result!.assetRefs).toBeDefined();
      expect(result!.workScope).toEqual(workScope);
      expect(result!.status).toBe('CURRENT');
    });

    it('should return null when binding not found', () => {
      const result = service.getWorkScopeBindingWithSource('nonexistent', workScope);
      expect(result).toBeNull();
    });
  });

  // ================================================================
  // 12. getEntryWithAssetRefs (A27 read aggregation)
  // ================================================================

  describe('12. getEntryWithAssetRefs', () => {
    it('should return entry with asset refs', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Entry Agg' });

      const result = service.getEntryWithAssetRefs(entry.id);
      expect(result).not.toBeNull();
      expect(result!.entry.id).toBe(entry.id);
      expect(result!.assetRefs).toBeDefined();
    });

    it('should return null when entry not found', () => {
      const result = service.getEntryWithAssetRefs('nonexistent');
      expect(result).toBeNull();
    });
  });

  // ================================================================
  // 13. countActiveWorkScopeBindings
  // ================================================================

  describe('13. countActiveWorkScopeBindings', () => {
    it('should count active bindings', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Count Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      expect(service.countActiveWorkScopeBindings(entry.id)).toBe(1);

      // Disconnect reduces active count
      service.unbindFromWorkScope({ sourceEntryId: entry.id, workScope });
      expect(service.countActiveWorkScopeBindings(entry.id)).toBe(0);
    });
  });

  // ================================================================
  // 14. toBindingStatus mapping
  // ================================================================

  describe('14. toBindingStatus mapping', () => {
    it('should map CURRENT → CURRENT', () => {
      expect(toBindingStatus('CURRENT')).toBe('CURRENT');
    });

    it('should map UPDATE_AVAILABLE → UPDATE_AVAILABLE', () => {
      expect(toBindingStatus('UPDATE_AVAILABLE')).toBe('UPDATE_AVAILABLE');
    });

    it('should map SOURCE_MISSING → SOURCE_MISSING', () => {
      expect(toBindingStatus('SOURCE_MISSING')).toBe('SOURCE_MISSING');
    });

    it('should map DISCONNECTED → DISCONNECTED', () => {
      expect(toBindingStatus('DISCONNECTED')).toBe('DISCONNECTED');
    });

    it('should map LOCAL_MODIFIED → LOCAL_FORK', () => {
      expect(toBindingStatus('LOCAL_MODIFIED')).toBe('LOCAL_FORK');
    });

    it('should map FORKED → LOCAL_FORK', () => {
      expect(toBindingStatus('FORKED')).toBe('LOCAL_FORK');
    });
  });

  // ================================================================
  // 15. createProjectScopeRef
  // ================================================================

  describe('15. createProjectScopeRef', () => {
    it('should create valid PROJECT WorkScopeRef', () => {
      const ref = createProjectScopeRef('project-123');
      expect(ref.scopeType).toBe('PROJECT');
      expect(ref.scopeId).toBe('project-123');
    });
  });

  // ================================================================
  // 16. isValidWorkScopeRef
  // ================================================================

  describe('16. isValidWorkScopeRef', () => {
    it('should return true for valid ref', () => {
      expect(isValidWorkScopeRef({ scopeType: 'PROJECT', scopeId: 'proj-1' })).toBe(true);
    });

    it('should return false for invalid ref (empty scopeId)', () => {
      expect(isValidWorkScopeRef({ scopeType: 'PROJECT', scopeId: '' })).toBe(false);
    });

    it('should return false for invalid ref (unknown scopeType)', () => {
      expect(isValidWorkScopeRef({ scopeType: 'INVALID' as 'PROJECT', scopeId: 'proj-1' })).toBe(
        false,
      );
    });
  });

  // ================================================================
  // 17. LOCAL_FORK status filter (listWorkScopeBindings)
  // ================================================================

  describe('17. LOCAL_FORK status filter', () => {
    it('should list LOCAL_MODIFIED and FORKED bindings when filtering by LOCAL_FORK', () => {
      const entry1 = entryService.createEntry({ category: 'EXPRESSION', name: 'LF 1' });
      const entry2 = entryService.createEntry({ category: 'ACTION', name: 'LF 2' });
      service.bindToWorkScope({ sourceEntryId: entry1.id, workScope });
      service.bindToWorkScope({ sourceEntryId: entry2.id, workScope });

      // Fork one binding → FORKED state → LOCAL_FORK status
      service.forkWorkScopeBinding(entry1.id, workScope);

      const result = service.listWorkScopeBindings({ workScope, status: 'LOCAL_FORK' });
      expect(result.records.length).toBe(1);
      expect(result.records[0]!.status).toBe('LOCAL_FORK');
    });
  });

  // ================================================================
  // 18. Relationship type filter (listWorkScopeBindings)
  // ================================================================

  describe('18. Relationship type filter', () => {
    it('should filter by relationshipType', () => {
      const entry1 = entryService.createEntry({ category: 'EXPRESSION', name: 'Rel 1' });
      const entry2 = entryService.createEntry({ category: 'ACTION', name: 'Rel 2' });
      service.bindToWorkScope({
        sourceEntryId: entry1.id,
        workScope,
        relationshipType: 'REFERENCE',
      });
      service.copyToWorkScope({ sourceEntryId: entry2.id, workScope });

      const refResult = service.listWorkScopeBindings({ workScope, relationshipType: 'REFERENCE' });
      expect(refResult.records.length).toBe(1);
      expect(refResult.records[0]!.binding.relationshipType).toBe('REFERENCE');

      const copyResult = service.listWorkScopeBindings({ workScope, relationshipType: 'COPY' });
      expect(copyResult.records.length).toBe(1);
      expect(copyResult.records[0]!.binding.relationshipType).toBe('COPY');
    });
  });

  // ================================================================
  // 19. Multiple projects isolation
  // ================================================================

  describe('19. Multiple projects isolation', () => {
    it('should isolate bindings between different projects', () => {
      const PROJECT_2 = 'test-project-002';
      seedProject(projectDb, PROJECT_2);
      const workScope2: WorkScopeRef = { scopeType: 'PROJECT', scopeId: PROJECT_2 };

      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Iso Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope: workScope2 });

      const result1 = service.getWorkScopeBinding(entry.id, workScope);
      const result2 = service.getWorkScopeBinding(entry.id, workScope2);
      expect(result1).not.toBeNull();
      expect(result2).not.toBeNull();
      expect(result1!.binding.projectId).toBe(PROJECT_ID);
      expect(result2!.binding.projectId).toBe(PROJECT_2);

      expect(service.countActiveWorkScopeBindings(entry.id)).toBe(2);
    });
  });

  // ================================================================
  // 20. Snapshot preservation after unbind
  // ================================================================

  describe('20. Snapshot preservation after unbind', () => {
    it('should preserve snapshot after disconnect', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Snap Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      service.unbindFromWorkScope({ sourceEntryId: entry.id, workScope });

      const result = service.getWorkScopeBinding(entry.id, workScope);
      expect(result).not.toBeNull();
      expect(result!.snapshot).toBeDefined();
      expect(result!.snapshot!.sourceEntryId).toBe(entry.id);
    });
  });

  // ================================================================
  // 21. UPDATE_AVAILABLE status detection
  // ================================================================

  describe('21. UPDATE_AVAILABLE status detection', () => {
    it('should detect UPDATE_AVAILABLE when source entry is modified after binding', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'UA Test',
        contentJson: '{"v": 1}',
      });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      // Initial status should be CURRENT
      const before = service.getWorkScopeBinding(entry.id, workScope);
      expect(before!.status).toBe('CURRENT');

      // Modify source entry to create divergence
      entryService.updateEntry(entry.id, { contentJson: '{"v": 2}' });

      // Refresh to recompute state
      const after = service.refreshWorkScopeBinding(entry.id, workScope);
      expect(after.status).toBe('UPDATE_AVAILABLE');
    });
  });

  // ================================================================
  // 22. SOURCE_MISSING status detection
  // ================================================================

  describe('22. SOURCE_MISSING status detection', () => {
    it('should detect SOURCE_MISSING when source entry is deleted after binding', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'SM Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      // Soft-delete the source entry from Global DB
      entryService.softDeleteEntry(entry.id);

      // Refresh to recompute state — source is now missing
      const result = service.refreshWorkScopeBinding(entry.id, workScope);
      expect(result.status).toBe('SOURCE_MISSING');
    });
  });

  // ================================================================
  // 23. FORK + DISCONNECTED irreversibility
  // ================================================================

  describe('23. FORK + DISCONNECTED irreversibility', () => {
    it('should not allow updateFromSource on a FORKED binding', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'Fork Irrev Test',
        contentJson: '{"v": 1}',
      });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      // Fork the binding
      service.forkWorkScopeBinding(entry.id, workScope, 'Forked Name');

      // Attempting updateFromSource on a forked binding should throw or return error
      expect(() => service.updateFromSource(entry.id, workScope)).toThrow();
    });

    it('should show DISCONNECTED status after unbind, not revert to CURRENT', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Disc Irrev Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      service.unbindFromWorkScope({ sourceEntryId: entry.id, workScope });

      const result = service.getWorkScopeBinding(entry.id, workScope);
      expect(result!.status).toBe('DISCONNECTED');
      expect(result!.binding.bindingState).toBe('DISCONNECTED');
    });
  });

  // ================================================================
  // 24. Cross-project delete protection
  // ================================================================

  describe('24. Cross-project delete protection', () => {
    it('should keep binding in project 2 when project 1 binding is disconnected', () => {
      const PROJECT_2 = 'test-project-024';
      seedProject(projectDb, PROJECT_2);
      const workScope2: WorkScopeRef = { scopeType: 'PROJECT', scopeId: PROJECT_2 };

      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Cross Del Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope: workScope2 });

      // Disconnect in project 1
      service.unbindFromWorkScope({ sourceEntryId: entry.id, workScope });

      // Project 2 binding should still be CURRENT
      const result2 = service.getWorkScopeBinding(entry.id, workScope2);
      expect(result2).not.toBeNull();
      expect(result2!.status).toBe('CURRENT');
      expect(result2!.binding.projectId).toBe(PROJECT_2);
    });
  });

  // ================================================================
  // 25. Binding state transition: CURRENT → UPDATE_AVAILABLE → CURRENT
  // ================================================================

  describe('25. Binding state transition: CURRENT → UPDATE_AVAILABLE → CURRENT', () => {
    it('should transition CURRENT → UPDATE_AVAILABLE → CURRENT via updateFromSource', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'Transition Test',
        contentJson: '{"v": 1}',
      });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      // Step 1: Initial state is CURRENT
      expect(service.getWorkScopeBinding(entry.id, workScope)!.status).toBe('CURRENT');

      // Step 2: Modify source → UPDATE_AVAILABLE after refresh
      entryService.updateEntry(entry.id, { contentJson: '{"v": 2}' });
      const refreshed = service.refreshWorkScopeBinding(entry.id, workScope);
      expect(refreshed.status).toBe('UPDATE_AVAILABLE');

      // Step 3: Update from source → back to CURRENT
      const updated = service.updateFromSource(entry.id, workScope);
      expect(updated.status).toBe('CURRENT');
    });
  });

  // ================================================================
  // 26. getWorkScopeBindingWithSource with asset refs
  // ================================================================

  describe('26. getWorkScopeBindingWithSource with asset refs', () => {
    it('should include asset refs in aggregated result', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Asset Ref Test' });
      // Create a second entry to serve as the asset entry
      const assetEntry = entryService.createEntry({ category: 'ACTION', name: 'Asset Entry' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      // Create an asset ref linking entry to assetEntry
      const assetRefRepo = new DatabaseEntryAssetRefRepository(globalDb);
      assetRefRepo.create({
        entryId: entry.id,
        assetEntryId: assetEntry.id,
        relationshipType: 'DEPENDS_ON',
        label: 'Test Asset Ref',
      });

      const result = service.getWorkScopeBindingWithSource(entry.id, workScope);
      expect(result).not.toBeNull();
      expect(result!.assetRefs).toBeDefined();
      expect(result!.assetRefs.length).toBe(1);
      expect(result!.assetRefs[0]!.assetEntryId).toBe(assetEntry.id);
    });
  });

  // ================================================================
  // 27. compareWorkScopeBinding with differences
  // ================================================================

  describe('27. compareWorkScopeBinding with differences', () => {
    it('should detect differences between snapshot and current source', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'Compare Diff Test',
        contentJson: '{"v": 1}',
      });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      // Modify source to create divergence
      entryService.updateEntry(entry.id, { contentJson: '{"v": 2}' });
      service.refreshWorkScopeBinding(entry.id, workScope);

      const result = service.compareWorkScopeBinding(entry.id, workScope);
      expect(result).toBeDefined();
      // The comparison should detect that source has changed (not identical)
      expect(result.isIdentical).toBe(false);
    });
  });

  // ================================================================
  // 28. countActiveWorkScopeBindings across multiple entries
  // ================================================================

  describe('28. countActiveWorkScopeBindings across multiple entries', () => {
    it('should count active bindings independently per entry', () => {
      const entry1 = entryService.createEntry({ category: 'EXPRESSION', name: 'Count A' });
      const entry2 = entryService.createEntry({ category: 'ACTION', name: 'Count B' });

      service.bindToWorkScope({ sourceEntryId: entry1.id, workScope });
      service.bindToWorkScope({ sourceEntryId: entry2.id, workScope });

      expect(service.countActiveWorkScopeBindings(entry1.id)).toBe(1);
      expect(service.countActiveWorkScopeBindings(entry2.id)).toBe(1);

      // Disconnect entry1
      service.unbindFromWorkScope({ sourceEntryId: entry1.id, workScope });
      expect(service.countActiveWorkScopeBindings(entry1.id)).toBe(0);
      expect(service.countActiveWorkScopeBindings(entry2.id)).toBe(1);
    });
  });

  // ================================================================
  // 29. A31 Error Codes: validateWorkScopeRef uses E_1600/E_1601
  // ================================================================

  describe('29. A31 Error Codes: validateWorkScopeRef', () => {
    it('should throw WORKSCOPE_REF_INVALID (E_1600) for empty scopeId across all methods', () => {
      const invalidScope: WorkScopeRef = { scopeType: 'PROJECT', scopeId: '' };

      // Test multiple methods to ensure consistent error code usage
      const methods = [
        () => service.bindToWorkScope({ sourceEntryId: 'x', workScope: invalidScope }),
        () => service.unbindFromWorkScope({ sourceEntryId: 'x', workScope: invalidScope }),
        () => service.copyToWorkScope({ sourceEntryId: 'x', workScope: invalidScope }),
        () => service.getWorkScopeBinding('x', invalidScope),
        () => service.refreshWorkScopeBinding('x', invalidScope),
        () => service.compareWorkScopeBinding('x', invalidScope),
        () => service.forkWorkScopeBinding('x', invalidScope),
        () => service.updateFromSource('x', invalidScope),
        () => service.listWorkScopeBindings({ workScope: invalidScope }),
        () => service.getWorkScopeBindingWithSource('x', invalidScope),
      ];

      for (const fn of methods) {
        try {
          fn();
          expect.unreachable('Should have thrown');
        } catch (error) {
          expect(error).toBeInstanceOf(HairuiboError);
          expect((error as HairuiboError).code).toBe(
            DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_REF_INVALID,
          );
        }
      }
    });

    it('should throw WORKSCOPE_REF_UNSUPPORTED_TYPE (E_1601) for WORKSPACE scopeType', () => {
      const unsupportedScope: WorkScopeRef = {
        scopeType: 'WORKSPACE' as 'PROJECT',
        scopeId: PROJECT_ID,
      };

      try {
        service.bindToWorkScope({ sourceEntryId: 'x', workScope: unsupportedScope });
        expect.unreachable('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_REF_UNSUPPORTED_TYPE,
        );
      }
    });
  });

  // ================================================================
  // 30. getWorkScopeBindingWithSource: only NOT_FOUND → null
  // ================================================================

  describe('30. getWorkScopeBindingWithSource: only NOT_FOUND → null', () => {
    it('should return null for NOT_FOUND (non-existent binding)', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Null Test' });
      // Entry exists in Global DB but has no binding → NOT_FOUND → null
      const result = service.getWorkScopeBindingWithSource(entry.id, workScope);
      expect(result).toBeNull();
    });

    it('should return null for NOT_FOUND (completely unknown entry)', () => {
      const result = service.getWorkScopeBindingWithSource('nonexistent-entry-id', workScope);
      expect(result).toBeNull();
    });

    it('should not swallow non-NOT_FOUND errors (A31 catch-all fix)', () => {
      // This test verifies that getWorkScopeBindingWithSource does NOT
      // catch all errors — only DB_ENTRY_BINDING_NOT_FOUND returns null.
      // Other errors (like validation errors) must propagate.
      const invalidScope: WorkScopeRef = { scopeType: 'PROJECT', scopeId: '' };
      expect(() => service.getWorkScopeBindingWithSource('some-id', invalidScope)).toThrow(
        HairuiboError,
      );
    });
  });

  // ================================================================
  // 31. A31 Error Codes: mutation methods wrap A08 errors
  // ================================================================

  describe('31. A31 Error Codes: mutation methods wrap A08 errors', () => {
    it('should throw WORKSCOPE_BIND_FAILED (E_1602) on duplicate binding', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'E1602 Test' });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });

      try {
        service.bindToWorkScope({ sourceEntryId: entry.id, workScope });
        expect.unreachable('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_BIND_FAILED,
        );
        // Original A08 code should be preserved in context
        expect((error as HairuiboError).context?.['originalCode']).toBeDefined();
      }
    });

    it('should throw WORKSCOPE_UNBIND_FAILED (E_1603) on unbind non-existent binding', () => {
      try {
        service.unbindFromWorkScope({ sourceEntryId: 'nonexistent', workScope });
        expect.unreachable('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_UNBIND_FAILED,
        );
      }
    });

    it('should throw WORKSCOPE_FORK_FAILED (E_1605) on fork non-existent binding', () => {
      try {
        service.forkWorkScopeBinding('nonexistent', workScope);
        expect.unreachable('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_FORK_FAILED,
        );
      }
    });

    it('should throw WORKSCOPE_FORK_FAILED (E_1605) on fork already-forked binding', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'Fork E1605',
        contentJson: '{"v": 1}',
      });
      service.bindToWorkScope({ sourceEntryId: entry.id, workScope });
      service.forkWorkScopeBinding(entry.id, workScope, 'First Fork');

      try {
        service.forkWorkScopeBinding(entry.id, workScope, 'Second Fork');
        expect.unreachable('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_FORK_FAILED,
        );
      }
    });

    it('should throw WORKSCOPE_UPDATE_FROM_SOURCE_FAILED (E_1606) on update non-existent binding', () => {
      try {
        service.updateFromSource('nonexistent', workScope);
        expect.unreachable('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_UPDATE_FROM_SOURCE_FAILED,
        );
      }
    });
  });
});
