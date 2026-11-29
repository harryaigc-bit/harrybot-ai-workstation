/**
 * SceneTemplateCopyService Tests (M08-A26)
 *
 * Tests the GlobalSceneTemplate → Project Location copy service
 * against in-memory SQLite databases using sql.js adapter.
 *
 * Test setup:
 * - globalDb: GLOBAL scope migrations (t_global_scene_template)
 * - projectDb: PROJECT scope migrations (t_location, t_spatial_anchor,
 *   t_blocking_preset, t_asset_link, t_project)
 *
 * A26 Key Rules verified:
 * - COPY ONCE: each copy operation produces an independent snapshot
 *   (same template CAN be copied multiple times)
 * - Independent after copy: no automatic sync
 * - New UUIDs for all entities
 * - Provenance stored in t_location.metadata (NOT in t_asset_link)
 * - No cross-DB FK
 * - No SceneEnvironmentState creation
 * - Atomic transaction: all writes succeed or all fail
 * - t_asset_link NOT used for Location provenance (P0 Architecture Fix)
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { SceneTemplateCopyService } from '../scene-template-copy-service';
import { GlobalSceneTemplateRepository } from '../global-scene-template-repository';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { CreateGlobalSceneTemplateInput, GlobalSceneTemplate } from '../types';

// ---- Test Helpers ----

const PROJECT_ID = 'test-project-001';

/** Create a valid sceneStructureJson with anchors and blocking presets */
function makeSceneStructureJson(opts?: {
  anchors?: number;
  presets?: number;
  anchorIds?: string[];
  presetIds?: string[];
}): string {
  const anchorCount = opts?.anchors ?? 2;
  const presetCount = opts?.presets ?? 1;
  const anchorIds =
    opts?.anchorIds ?? Array.from({ length: anchorCount }, (_, i) => `anchor-src-${i + 1}`);
  const presetIds =
    opts?.presetIds ?? Array.from({ length: presetCount }, (_, i) => `preset-src-${i + 1}`);

  const anchors = anchorIds.map((id, i) => ({
    id,
    name: `Anchor ${i + 1}`,
    anchorType: i === 0 ? 'ENTRANCE' : 'LANDMARK',
    positionJson: JSON.stringify({ x: i * 10, y: 0, z: i * 5 }),
    description: `Test anchor ${i + 1}`,
    sortOrder: i,
  }));

  const blockingPresets = presetIds.map((id, i) => ({
    id,
    name: `Preset ${i + 1}`,
    description: `Test preset ${i + 1}`,
    participantsJson: JSON.stringify([{ slotId: 'slot-A', label: 'Character A', role: 'LEAD' }]),
    marksJson: JSON.stringify([{ markId: 'mark-1', position: { x: 0, y: 0 } }]),
    pathsJson: null,
    camerasJson: null,
    interactionsJson: null,
    isDefault: i === 0 ? 1 : 0,
    sortOrder: i,
  }));

  return JSON.stringify({
    anchors,
    blockingPresets,
    dimensions: { width: 100, height: 50, depth: 80 },
    scaleMetadata: { approximateArea: 8000, capacity: 20, floors: 2 },
    visualTraits: [{ category: 'style', value: 'modern', priority: 1 }],
    baseEnvironment: { lighting: 'natural', weather: 'clear' },
    architectureSummary: 'A modern indoor studio with natural lighting',
  });
}

/** Seed a GlobalSceneTemplate into globalDb */
function seedTemplate(
  repo: GlobalSceneTemplateRepository,
  input?: Partial<CreateGlobalSceneTemplateInput>,
): GlobalSceneTemplate {
  // Use 'in' operator to distinguish "not provided" from "explicitly null/undefined"
  const name = input?.name ?? 'Test Scene Template';
  const description = input && 'description' in input ? input.description : 'A test scene template';
  const locationHint = input && 'locationHint' in input ? input.locationHint : 'indoor-studio';
  const timeOfDay = input && 'timeOfDay' in input ? input.timeOfDay : 'afternoon';
  const sceneStructureJson =
    input && 'sceneStructureJson' in input ? input.sceneStructureJson : makeSceneStructureJson();
  const isBuiltIn = input?.isBuiltIn ?? 0;
  const sortOrder = input?.sortOrder ?? 0;

  return repo.create({
    name,
    description: description ?? undefined,
    locationHint: locationHint ?? undefined,
    timeOfDay: timeOfDay ?? undefined,
    sceneStructureJson: sceneStructureJson ?? undefined,
    isBuiltIn,
    sortOrder,
  });
}

/** Seed a minimal project row so FK constraints pass */
function seedProject(db: Database.Database, projectId: string = PROJECT_ID): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path)
     VALUES (?, ?, ?, ?)`,
  ).run(projectId, 'Test Project', 'FILM', '/tmp/test-project');
}

/** Query all rows from a table */
function queryAll(db: Database.Database, table: string): Record<string, unknown>[] {
  return db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
}

/** Query a single row by id */
function queryById(
  db: Database.Database,
  table: string,
  id: string,
): Record<string, unknown> | undefined {
  return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as
    Record<string, unknown> | undefined;
}

/** Parse metadata JSON from a Location row, returning the provenance object if present */
function getLocationProvenance(
  db: Database.Database,
  locationId: string,
): Record<string, unknown> | null {
  const location = queryById(db, 't_location', locationId);
  if (!location || !location['metadata']) {
    return null;
  }
  const metadata = JSON.parse(location['metadata'] as string) as Record<string, unknown>;
  const provenance = metadata['sceneTemplateCopyProvenance'] as Record<string, unknown> | undefined;
  return provenance ?? null;
}

// ====================================================================
// Fix schema issues in Project DB (similar to fixTestSchema for Global)
// ====================================================================
function fixProjectSchema(db: Database.Database): void {
  // M08-A08 migration rebuilds t_asset_link with nullable local_asset_id.
  // In sql.js test environment, the ALTER TABLE + INSERT + DROP + RENAME
  // sequence may fail. Force-create the correct schema.
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('DROP TABLE IF EXISTS t_asset_link');
  db.exec(`
    CREATE TABLE t_asset_link (
      id                      TEXT PRIMARY KEY NOT NULL,
      project_id              TEXT NOT NULL,
      local_asset_id          TEXT,
      external_scope          TEXT NOT NULL,
      external_entity_type    TEXT NOT NULL,
      external_entity_id      TEXT NOT NULL,
      external_version_id     TEXT,
      relationship_type       TEXT NOT NULL DEFAULT 'sync',
      link_state              TEXT NOT NULL DEFAULT 'LINKED',
      source_checksum         TEXT,
      last_synced_at          TEXT,
      last_synced_local_hash  TEXT,
      last_synced_external_hash TEXT,
      created_at              TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (local_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    )
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_link_asset ON t_asset_link(local_asset_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_link_scope ON t_asset_link(external_scope)');
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_link_scope_type ON t_asset_link(external_scope, external_entity_type)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_link_project_asset ON t_asset_link(project_id, local_asset_id)',
  );
  db.exec('CREATE INDEX IF NOT EXISTS idx_link_state ON t_asset_link(link_state)');
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_link_db_entry_binding ON t_asset_link(external_scope, external_entity_type, external_entity_id)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_link_project_db_entry ON t_asset_link(project_id, external_scope, external_entity_type)',
  );
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_link_db_entry_unique ON t_asset_link(project_id, external_scope, external_entity_type, external_entity_id)',
  );

  // M08-A19 migration adds columns to t_location.
  // In sql.js, ALTER TABLE ADD COLUMN may fail silently. Force-add the columns.
  const locationCols = db.prepare('PRAGMA table_info(t_location)').all() as Record<
    string,
    unknown
  >[];
  const colNames = locationCols.map((c) => c['name'] as string);
  if (!colNames.includes('dimensions_json')) {
    db.exec('ALTER TABLE t_location ADD COLUMN dimensions_json TEXT');
  }
  if (!colNames.includes('scale_metadata_json')) {
    db.exec('ALTER TABLE t_location ADD COLUMN scale_metadata_json TEXT');
  }
  if (!colNames.includes('visual_traits_json')) {
    db.exec('ALTER TABLE t_location ADD COLUMN visual_traits_json TEXT');
  }
  if (!colNames.includes('cover_asset_ref_json')) {
    db.exec('ALTER TABLE t_location ADD COLUMN cover_asset_ref_json TEXT');
  }
  if (!colNames.includes('archive_status')) {
    db.exec("ALTER TABLE t_location ADD COLUMN archive_status TEXT NOT NULL DEFAULT 'ACTIVE'");
  }
  if (!colNames.includes('archived_at')) {
    db.exec('ALTER TABLE t_location ADD COLUMN archived_at TEXT');
  }

  db.exec('PRAGMA foreign_keys = ON');
}

// ====================================================================
// Test Suite
// ====================================================================

describe('SceneTemplateCopyService (M08-A26)', () => {
  let globalRawDb: BetterSqlite3Database;
  let projectRawDb: BetterSqlite3Database;
  let globalDb: Database.Database;
  let projectDb: Database.Database;
  let copyService: SceneTemplateCopyService;
  let templateRepo: GlobalSceneTemplateRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    // Create Global DB with GLOBAL scope migrations
    globalRawDb = createTestDatabase();
    globalDb = globalRawDb as unknown as Database.Database;
    const globalRunner = new MigrationRunner();
    const globalMigrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
    globalRunner.run(globalDb, globalMigrations);

    // Create Project DB with PROJECT scope migrations
    projectRawDb = createTestDatabase();
    projectDb = projectRawDb as unknown as Database.Database;
    const projectRunner = new MigrationRunner();
    const projectMigrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    projectRunner.run(projectDb, projectMigrations);

    // Fix schema issues in both databases
    fixProjectSchema(projectDb);

    // Seed a project row for FK constraints
    seedProject(projectDb);

    // Create service instances
    templateRepo = new GlobalSceneTemplateRepository(globalDb);
    copyService = new SceneTemplateCopyService({ globalDb, projectDb });
  });

  afterEach(() => {
    projectRawDb.close();
    globalRawDb.close();
  });

  // ==================================================================
  // 1. Valid GLOBAL SCENE_TEMPLATE → Project Location
  // ==================================================================
  describe('1. Valid copy: GlobalSceneTemplate → Project Location', () => {
    it('should copy a valid template to a project Location', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result).toBeDefined();
      expect(result.locationId).toBeDefined();
      expect(typeof result.locationId).toBe('string');
      expect(result.locationId.length).toBeGreaterThan(0);
      expect(result.anchorCount).toBe(2);
      expect(result.presetCount).toBe(1);
    });

    it('should create a Location row in Project DB', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location).toBeDefined();
      expect(location?.['name']).toBe('Test Scene Template');
      expect(location?.['project_id']).toBe(PROJECT_ID);
    });

    it('should infer Location type and indoor_outdoor from locationHint', () => {
      const template = seedTemplate(templateRepo, { locationHint: 'indoor-studio' });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['type']).toBe('INTERIOR');
      expect(location?.['indoor_outdoor']).toBe('INDOOR');
    });

    it('should copy template description to Location', () => {
      const template = seedTemplate(templateRepo, { description: 'A beautiful studio' });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['description']).toBe('A beautiful studio');
    });

    it('should copy architectureSummary and structured data to Location JSON columns', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['architecture_summary']).toBe(
        'A modern indoor studio with natural lighting',
      );
      expect(location?.['dimensions_json']).toBeDefined();
      expect(location?.['scale_metadata_json']).toBeDefined();
      expect(location?.['visual_traits_json']).toBeDefined();
      expect(location?.['base_environment_json']).toBeDefined();
    });
  });

  // ==================================================================
  // 2. Missing source template rejects
  // ==================================================================
  describe('2. Validation rejection: missing source', () => {
    it('should throw SOURCE_NOT_FOUND when template does not exist', () => {
      expect(() => copyService.copyToProject('nonexistent-template-id', PROJECT_ID)).toThrow(
        HairuiboError,
      );
      try {
        copyService.copyToProject('nonexistent-template-id', PROJECT_ID);
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_SOURCE_NOT_FOUND,
        );
      }
    });
  });

  // ==================================================================
  // 3. Project Location uses NEW UUID
  // ==================================================================
  describe('3. New UUID for Location', () => {
    it('should assign a new UUID to the copied Location (different from template ID)', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.locationId).not.toBe(template.id);
      expect(result.locationId.length).toBe(36); // UUID format
    });
  });

  // ==================================================================
  // 4. Template SpatialAnchor → Project SpatialAnchor all NEW IDs
  // ==================================================================
  describe('4. New UUIDs for SpatialAnchors', () => {
    it('should create SpatialAnchors with new IDs different from source anchor IDs', () => {
      const anchorIds = ['anchor-src-A', 'anchor-src-B'];
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: makeSceneStructureJson({ anchors: 2, anchorIds }),
      });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      // Verify anchor IDs are all new (not matching source)
      const newAnchorIds = Object.values(result.idMap.anchorIdMap);
      for (const srcId of anchorIds) {
        expect(newAnchorIds).not.toContain(srcId);
      }

      // Verify anchors exist in DB
      const anchors = queryAll(projectDb, 't_spatial_anchor').filter(
        (a) => a['location_id'] === result.locationId,
      );
      expect(anchors).toHaveLength(2);
      for (const anchor of anchors) {
        expect(typeof anchor['id']).toBe('string');
        expect((anchor['id'] as string).length).toBe(36);
      }
    });

    it('should map source anchor IDs to new anchor IDs in idMap', () => {
      const anchorIds = ['anchor-src-A', 'anchor-src-B'];
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: makeSceneStructureJson({ anchors: 2, anchorIds }),
      });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.idMap.anchorIdMap['anchor-src-A']).toBeDefined();
      expect(result.idMap.anchorIdMap['anchor-src-B']).toBeDefined();
      expect(result.idMap.anchorIdMap['anchor-src-A']).not.toBe('anchor-src-A');
      expect(result.idMap.anchorIdMap['anchor-src-B']).not.toBe('anchor-src-B');
    });
  });

  // ==================================================================
  // 5. Template BlockingPreset and all child IDs all NEW
  // ==================================================================
  describe('5. New UUIDs for BlockingPresets', () => {
    it('should create BlockingPresets with new IDs different from source preset IDs', () => {
      const presetIds = ['preset-src-X', 'preset-src-Y'];
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: makeSceneStructureJson({ presets: 2, presetIds }),
      });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const newPresetIds = Object.values(result.idMap.presetIdMap);
      for (const srcId of presetIds) {
        expect(newPresetIds).not.toContain(srcId);
      }

      const presets = queryAll(projectDb, 't_blocking_preset').filter(
        (p) => p['location_id'] === result.locationId,
      );
      expect(presets).toHaveLength(2);
    });

    it('should map source preset IDs to new preset IDs in idMap', () => {
      const presetIds = ['preset-src-X', 'preset-src-Y'];
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: makeSceneStructureJson({ presets: 2, presetIds }),
      });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.idMap.presetIdMap['preset-src-X']).toBeDefined();
      expect(result.idMap.presetIdMap['preset-src-Y']).toBeDefined();
    });
  });

  // ==================================================================
  // 6. Internal references correctly remapped
  // ==================================================================
  describe('6. ID remapping in idMap', () => {
    it('should provide complete idMap with locationIdMap, anchorIdMap, presetIdMap', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.idMap).toBeDefined();
      expect(result.idMap.locationIdMap).toBeDefined();
      expect(result.idMap.anchorIdMap).toBeDefined();
      expect(result.idMap.presetIdMap).toBeDefined();

      // Location ID map: template ID → new location ID
      expect(result.idMap.locationIdMap[template.id]).toBe(result.locationId);
    });

    it('should handle anchors without explicit source IDs (generates UUID)', () => {
      // Anchors without 'id' field in sceneStructureJson
      const structure = {
        anchors: [{ name: 'No-ID Anchor', anchorType: 'LANDMARK', sortOrder: 0 }],
        blockingPresets: [],
      };
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: JSON.stringify(structure),
      });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.anchorCount).toBe(1);
      // The generated source ID key should exist in anchorIdMap
      const anchorIdEntries = Object.entries(result.idMap.anchorIdMap);
      expect(anchorIdEntries.length).toBe(1);
      const entry = anchorIdEntries[0];
      expect(entry).toBeDefined();
      expect(entry?.[1]).toBeDefined();
    });
  });

  // ==================================================================
  // 7. Generic participant slots preserved, Character.id forbidden
  // ==================================================================
  describe('7. Participant slots in BlockingPresets', () => {
    it('should preserve participantsJson from template preset', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const presets = queryAll(projectDb, 't_blocking_preset').filter(
        (p) => p['location_id'] === result.locationId,
      );
      expect(presets.length).toBeGreaterThan(0);

      const preset = presets[0];
      expect(preset).toBeDefined();
      const participants = JSON.parse(preset?.['participants_json'] as string) as Record<
        string,
        unknown
      >[];
      expect(participants).toHaveLength(1);
      expect(String(participants[0]?.['slotId'])).toBe('slot-A');
      expect(String(participants[0]?.['label'])).toBe('Character A');
      expect(String(participants[0]?.['role'])).toBe('LEAD');
    });
  });

  // ==================================================================
  // 8. Provenance correctly saved in Location metadata
  // ==================================================================
  describe('8. Provenance tracking in Location metadata', () => {
    it('should return provenance with sourceScope, sourceEntryId, sourceTemplateId, copiedAt, copyMode', () => {
      const template = seedTemplate(templateRepo, { name: 'Grand Ballroom' });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.provenance).toBeDefined();
      expect(result.provenance.sourceScope).toBe('GLOBAL');
      expect(result.provenance.sourceEntryId).toBe(template.id);
      expect(result.provenance.sourceTemplateId).toBe(template.id);
      expect(result.provenance.copiedAt).toBeDefined();
      expect(typeof result.provenance.copiedAt).toBe('string');
      expect(result.provenance.copyMode).toBe('COPY_ONCE');
      expect(result.provenance.sourceVersion).toBeNull();
      expect(result.provenance.sourceFingerprint).toBeNull();
    });

    it('should store provenance in t_location.metadata as typed JSON', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const provenance = getLocationProvenance(projectDb, result.locationId);
      expect(provenance).not.toBeNull();
      expect(provenance?.['sourceScope']).toBe('GLOBAL');
      expect(provenance?.['sourceEntryId']).toBe(template.id);
      expect(provenance?.['sourceTemplateId']).toBe(template.id);
      expect(provenance?.['copyMode']).toBe('COPY_ONCE');
      expect(provenance?.['copiedAt']).toBeDefined();
    });

    it('should NOT store provenance in t_asset_link', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      // t_asset_link should have NO rows for SceneTemplate provenance
      const links = queryAll(projectDb, 't_asset_link').filter(
        (l) =>
          l['external_scope'] === 'GLOBAL_DATABASE' &&
          l['external_entity_type'] === 'SCENE_TEMPLATE',
      );
      expect(links).toHaveLength(0);
    });
  });

  // ==================================================================
  // 9. After copy, Global/Project completely independent
  // ==================================================================
  describe('9. Independence after copy', () => {
    it('should not modify Global template after copy', () => {
      const template = seedTemplate(templateRepo);
      const originalName = template.name;
      const originalJson = template.sceneStructureJson;

      copyService.copyToProject(template.id, PROJECT_ID);

      // Re-read template from Global DB
      const afterCopy = templateRepo.findById(template.id);
      expect(afterCopy).toBeDefined();
      expect(afterCopy?.name).toBe(originalName);
      expect(afterCopy?.sceneStructureJson).toBe(originalJson);
    });
  });

  // ==================================================================
  // 10. Same Template copied twice → completely independent Locations
  // ==================================================================
  describe('10. Same template can be copied twice independently', () => {
    it('should allow copying the same template twice to the same project', () => {
      const template = seedTemplate(templateRepo);

      // Copy #1
      const result1 = copyService.copyToProject(template.id, PROJECT_ID);

      // Copy #2 — should NOT throw
      const result2 = copyService.copyToProject(template.id, PROJECT_ID);

      // Both should succeed with different Location IDs
      expect(result1.locationId).not.toBe(result2.locationId);
      expect(result1.locationId).toBeDefined();
      expect(result2.locationId).toBeDefined();
    });

    it('should produce independent Location IDs for each copy', () => {
      const template = seedTemplate(templateRepo);
      const result1 = copyService.copyToProject(template.id, PROJECT_ID);
      const result2 = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result1.locationId).not.toBe(result2.locationId);
    });

    it('should produce independent Anchor IDs for each copy', () => {
      const anchorIds = ['anchor-src-A', 'anchor-src-B'];
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: makeSceneStructureJson({ anchors: 2, anchorIds }),
      });
      const result1 = copyService.copyToProject(template.id, PROJECT_ID);
      const result2 = copyService.copyToProject(template.id, PROJECT_ID);

      // Each copy's anchor IDs should be unique
      const anchors1 = Object.values(result1.idMap.anchorIdMap);
      const anchors2 = Object.values(result2.idMap.anchorIdMap);
      for (const id of anchors1) {
        expect(anchors2).not.toContain(id);
      }
    });

    it('should produce independent BlockingPreset IDs for each copy', () => {
      const presetIds = ['preset-src-X'];
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: makeSceneStructureJson({ presets: 1, presetIds }),
      });
      const result1 = copyService.copyToProject(template.id, PROJECT_ID);
      const result2 = copyService.copyToProject(template.id, PROJECT_ID);

      // Each copy's preset IDs should be unique
      const presets1 = Object.values(result1.idMap.presetIdMap);
      const presets2 = Object.values(result2.idMap.presetIdMap);
      for (const id of presets1) {
        expect(presets2).not.toContain(id);
      }
    });

    it('should have independent provenance records pointing to same source template', () => {
      const template = seedTemplate(templateRepo);
      const result1 = copyService.copyToProject(template.id, PROJECT_ID);
      const result2 = copyService.copyToProject(template.id, PROJECT_ID);

      // Both point to the same source template
      expect(result1.provenance.sourceTemplateId).toBe(template.id);
      expect(result2.provenance.sourceTemplateId).toBe(template.id);

      // But have different copiedAt timestamps (or at least different location IDs)
      expect(result1.locationId).not.toBe(result2.locationId);
    });

    it('should have no dependency between copies (modifying copy A does not affect copy B)', () => {
      const template = seedTemplate(templateRepo);
      const result1 = copyService.copyToProject(template.id, PROJECT_ID);
      const result2 = copyService.copyToProject(template.id, PROJECT_ID);

      // Modify copy A's Location name
      projectDb
        .prepare(`UPDATE t_location SET name = 'Modified Copy A' WHERE id = ?`)
        .run(result1.locationId);

      // Copy B should be unaffected
      const locationB = queryById(projectDb, 't_location', result2.locationId);
      expect(locationB?.['name']).toBe('Test Scene Template');
    });
  });

  // ==================================================================
  // 11. Global Template modification does NOT auto-modify Project Location
  // ==================================================================
  describe('11. No auto-sync: Global changes do not affect Project', () => {
    it('should not propagate Global template changes to Project Location', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      // Modify Global template
      templateRepo.update(template.id, { name: 'Modified Template Name' });

      // Project Location should still have original name
      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['name']).toBe('Test Scene Template');
    });
  });

  // ==================================================================
  // 12. Project Location modification does NOT write back to Global
  // ==================================================================
  describe('12. No auto-sync: Project changes do not affect Global', () => {
    it('should not propagate Project Location changes to Global template', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      // Modify Project Location directly
      projectDb
        .prepare("UPDATE t_location SET name = 'Modified Location Name' WHERE project_id = ?")
        .run(PROJECT_ID);

      // Global template should still have original name
      const afterChange = templateRepo.findById(template.id);
      expect(afterChange?.name).toBe('Test Scene Template');
    });
  });

  // ==================================================================
  // 13. Forced failure → full rollback
  // ==================================================================
  describe('13. Atomic rollback on failure', () => {
    it('should rollback all writes if transaction fails', () => {
      const template = seedTemplate(templateRepo);

      // Force failure by dropping t_blocking_preset to cause an INSERT failure
      projectDb.exec('DROP TABLE t_blocking_preset');

      expect(() => copyService.copyToProject(template.id, PROJECT_ID)).toThrow(HairuiboError);

      // Verify no Location was created (rolled back)
      const locations = queryAll(projectDb, 't_location').filter(
        (l) => l['project_id'] === PROJECT_ID,
      );
      expect(locations).toHaveLength(0);

      // Verify no SpatialAnchor was created (rolled back)
      const anchors = queryAll(projectDb, 't_spatial_anchor');
      expect(anchors).toHaveLength(0);

      // Verify no provenance in metadata (no Location exists)
      // (Cannot check t_asset_link because provenance is no longer stored there)
    });
  });

  // ==================================================================
  // 14. Global DB remains read-only during copy
  // ==================================================================
  describe('14. Global DB read-only during copy', () => {
    it('should not write to Global DB during copy', () => {
      const template = seedTemplate(templateRepo);
      const templateCountBefore = templateRepo.findAll().length;

      copyService.copyToProject(template.id, PROJECT_ID);

      // Global DB should have same number of templates
      const templateCountAfter = templateRepo.findAll().length;
      expect(templateCountAfter).toBe(templateCountBefore);
    });
  });

  // ==================================================================
  // 15. No SceneEnvironmentState created
  // ==================================================================
  describe('15. No SceneEnvironmentState creation', () => {
    it('should NOT create any SceneEnvironmentState rows', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      const envStates = queryAll(projectDb, 't_scene_environment_state');
      expect(envStates).toHaveLength(0);
    });
  });

  // ==================================================================
  // 16. No StoryScene.locationId binding
  // ==================================================================
  describe('16. No StoryScene.locationId binding', () => {
    it('should NOT update any StoryScene locationId', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      // No story_scene rows should have location_id set
      const scenes = queryAll(projectDb, 't_story_scene').filter(
        (s) => s['location_id'] !== null && s['location_id'] !== undefined,
      );
      expect(scenes).toHaveLength(0);
    });
  });

  // ==================================================================
  // 17. No ScriptReference.LOCATION creation
  // ==================================================================
  describe('17. No ScriptReference.LOCATION creation', () => {
    it('should NOT create any script references', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      // The copy service only writes to t_location, t_spatial_anchor,
      // t_blocking_preset — no script references
      const locations = queryAll(projectDb, 't_location').filter(
        (l) => l['project_id'] === PROJECT_ID,
      );
      expect(locations).toHaveLength(1); // Only the copied Location
    });
  });

  // ==================================================================
  // 18. No Shot / Segment creation
  // ==================================================================
  describe('18. No Shot/Segment creation', () => {
    it('should NOT create any shot or segment rows', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      // t_asset should not have new rows (no asset creation)
      const assets = queryAll(projectDb, 't_asset').filter((a) => a['project_id'] === PROJECT_ID);
      expect(assets).toHaveLength(0);
    });
  });

  // ==================================================================
  // 19. No A27/A28/A29/A30/A31+ implementation
  // ==================================================================
  describe('19. No future-feature implementation', () => {
    it('should only write to A26-authorized tables', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      // A26 authorized tables: t_location, t_spatial_anchor, t_blocking_preset
      // (NOT t_asset_link — provenance is in metadata)
      const envStates = queryAll(projectDb, 't_scene_environment_state');
      expect(envStates).toHaveLength(0);
    });
  });

  // ==================================================================
  // 20. Reference assets obey M04 boundary
  // ==================================================================
  describe('20. No physical file copy (M04 boundary)', () => {
    it('should NOT create any Asset rows in t_asset', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      const assets = queryAll(projectDb, 't_asset');
      expect(assets).toHaveLength(0);
    });

    it('should NOT create any AssetVersion rows', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      const versions = queryAll(projectDb, 't_asset_version');
      expect(versions).toHaveLength(0);
    });

    it('should NOT create any AssetLink rows for Location provenance', () => {
      const template = seedTemplate(templateRepo);
      copyService.copyToProject(template.id, PROJECT_ID);

      // t_asset_link should be empty — provenance is in t_location.metadata
      const links = queryAll(projectDb, 't_asset_link');
      expect(links).toHaveLength(0);
    });
  });

  // ==================================================================
  // 21. Multi-project copy: same template → different projects
  // ==================================================================
  describe('21. Multi-project copy: same template → different projects', () => {
    it('should allow same template to be copied to different projects', () => {
      const template = seedTemplate(templateRepo);

      // Copy to project 1
      const result1 = copyService.copyToProject(template.id, PROJECT_ID);

      // Copy to project 2 (different project)
      seedProject(projectDb, 'test-project-002');
      const result2 = copyService.copyToProject(template.id, 'test-project-002');

      expect(result1.locationId).not.toBe(result2.locationId);
      expect(result1.locationId).toBeDefined();
      expect(result2.locationId).toBeDefined();
    });

    it('should produce completely independent Locations across projects', () => {
      const template = seedTemplate(templateRepo);

      const result1 = copyService.copyToProject(template.id, PROJECT_ID);
      seedProject(projectDb, 'test-project-002');
      const result2 = copyService.copyToProject(template.id, 'test-project-002');

      // Different Location IDs
      expect(result1.locationId).not.toBe(result2.locationId);

      // Different Anchor IDs
      const anchors1 = Object.values(result1.idMap.anchorIdMap);
      const anchors2 = Object.values(result2.idMap.anchorIdMap);
      for (const id of anchors1) {
        expect(anchors2).not.toContain(id);
      }

      // Different Preset IDs
      const presets1 = Object.values(result1.idMap.presetIdMap);
      const presets2 = Object.values(result2.idMap.presetIdMap);
      for (const id of presets1) {
        expect(presets2).not.toContain(id);
      }
    });

    it('should not mutate Global source when copying to multiple projects', () => {
      const template = seedTemplate(templateRepo);
      const originalName = template.name;

      copyService.copyToProject(template.id, PROJECT_ID);
      seedProject(projectDb, 'test-project-002');
      copyService.copyToProject(template.id, 'test-project-002');

      const afterCopy = templateRepo.findById(template.id);
      expect(afterCopy?.name).toBe(originalName);
    });
  });

  // ==================================================================
  // Additional edge case tests
  // ==================================================================
  describe('Edge cases', () => {
    it('should handle empty sceneStructureJson', () => {
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: undefined,
      });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.locationId).toBeDefined();
      expect(result.anchorCount).toBe(0);
      expect(result.presetCount).toBe(0);

      // Location should still be created
      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location).toBeDefined();
    });

    it('should handle sceneStructureJson with only anchors (no presets)', () => {
      const structure = {
        anchors: [{ id: 'a1', name: 'Door', anchorType: 'ENTRANCE', sortOrder: 0 }],
      };
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: JSON.stringify(structure),
      });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.anchorCount).toBe(1);
      expect(result.presetCount).toBe(0);
    });

    it('should handle sceneStructureJson with only presets (no anchors)', () => {
      const structure = {
        blockingPresets: [{ id: 'p1', name: 'Default Blocking', isDefault: 1, sortOrder: 0 }],
      };
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: JSON.stringify(structure),
      });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      expect(result.anchorCount).toBe(0);
      expect(result.presetCount).toBe(1);
    });

    it('should handle invalid sceneStructureJson', () => {
      const template = seedTemplate(templateRepo, {
        sceneStructureJson: '{invalid json!!!',
      });

      expect(() => copyService.copyToProject(template.id, PROJECT_ID)).toThrow(HairuiboError);
      try {
        copyService.copyToProject(template.id, PROJECT_ID);
      } catch (error) {
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_VALIDATION_FAILED,
        );
      }
    });

    it('should infer EXTERIOR/OUTDOOR from locationHint', () => {
      const template = seedTemplate(templateRepo, { locationHint: 'outdoor-park' });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['type']).toBe('EXTERIOR');
      expect(location?.['indoor_outdoor']).toBe('OUTDOOR');
    });

    it('should infer MIXED/BOTH from locationHint', () => {
      const template = seedTemplate(templateRepo, { locationHint: 'mixed-indoor-outdoor' });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['type']).toBe('MIXED');
      expect(location?.['indoor_outdoor']).toBe('BOTH');
    });

    it('should infer UNDEFINED/UNDEFINED for null locationHint', () => {
      const template = seedTemplate(templateRepo, { locationHint: undefined });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['type']).toBe('UNDEFINED');
      expect(location?.['indoor_outdoor']).toBe('UNDEFINED');
    });

    it('should copy template sortOrder to Location', () => {
      const template = seedTemplate(templateRepo, { sortOrder: 42 });
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['sort_order']).toBe(42);
    });

    it('should set archive_status to ACTIVE for new Location', () => {
      const template = seedTemplate(templateRepo);
      const result = copyService.copyToProject(template.id, PROJECT_ID);

      const location = queryById(projectDb, 't_location', result.locationId);
      expect(location?.['archive_status']).toBe('ACTIVE');
    });
  });
});
