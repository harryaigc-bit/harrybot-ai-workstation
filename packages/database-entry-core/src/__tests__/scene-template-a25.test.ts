/**
 * M08-A25 Global Scene Template Integration Tests
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import {
  getMigrationsForScope,
  DATABASE_SCOPES,
  MigrationRunner,
  generateUuid,
} from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { DatabaseEntryService } from '../database-entry-service';
import { SceneTemplateDomainPayloadContributor } from '../scene-template-domain-payload-contributor';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import {
  DatabaseEntryAssetService,
  EXTERNAL_ENTITY_TYPE_DATABASE_ENTRY,
  EXTERNAL_SCOPE_GLOBAL_DATABASE,
} from '../database-entry-asset-service';
import type { CreateSceneTemplateFullInput, CreateSceneTemplateWithEntryInput } from '../types';

function fixTestSchema(db: Database.Database): void {
  try {
    db.exec(
      `ALTER TABLE t_database_entry ADD COLUMN source_identity TEXT NOT NULL DEFAULT 'USER_CREATED'`,
    );
  } catch {
    /* already exists */
  }
  try {
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_db_entry_source_identity ON t_database_entry(source_identity)`,
    );
  } catch {
    /* already exists */
  }
}

describe('M08-A25 Global Scene Template', () => {
  let db: Database.Database;
  let service: DatabaseEntryService;
  let rawDb: BetterSqlite3Database;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    rawDb = createTestDatabase();
    db = rawDb as unknown as Database.Database;
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
    runner.run(db, migrations);
    fixTestSchema(db);
    service = new DatabaseEntryService(db);
  });

  describe('Migration', () => {
    it('should create t_global_scene_template table', () => {
      const row = db
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='table' AND name='t_global_scene_template'`,
        )
        .get();
      expect(row).toBeDefined();
    });

    it('should create UNIQUE index on entry_id', () => {
      const rows = db
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='index' AND name='idx_global_scene_tpl_entry'`,
        )
        .all();
      expect(rows).toHaveLength(1);
      const idx = db
        .prepare(`SELECT sql FROM sqlite_master WHERE name='idx_global_scene_tpl_entry'`)
        .get() as { sql: string };
      expect(idx.sql).toContain('UNIQUE');
    });

    it('should create all 9 child tables', () => {
      const tables = [
        't_template_spatial_anchor',
        't_template_blocking_preset',
        't_template_participant_slot',
        't_template_actor_mark',
        't_template_movement_path',
        't_template_action_axis',
        't_template_camera_setup',
        't_template_interaction_point',
        't_template_impact_point',
      ];
      for (const table of tables) {
        const row = db
          .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`)
          .get(table);
        expect(row).toBeDefined();
      }
    });

    it('should enforce entry_id UNIQUE constraint', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Test Entry',
      });
      service.createSceneTemplate({ name: 'Template 1', entryId: entry.id });
      expect(() => {
        service.createSceneTemplate({ name: 'Template 2', entryId: entry.id });
      }).toThrow();
    });
  });

  describe('Service', () => {
    it('should validate entryId references existing entry', () => {
      expect(() => {
        service.createSceneTemplate({ name: 'Bad', entryId: 'nonexistent-id' });
      }).toThrow(HairuiboError);
    });

    it('should validate entryId references SCENE_TEMPLATE entryType', () => {
      const entry = service.createEntry({
        entryType: 'FACS_UNIT',
        category: 'FACS_UNIT',
        name: 'Not Scene Template',
      });
      expect(() => {
        service.createSceneTemplate({ name: 'Bad', entryId: entry.id });
      }).toThrow(HairuiboError);
    });

    it('should create template with valid entryId', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Scene Entry',
      });
      const tmpl = service.createSceneTemplate({ name: 'Park', entryId: entry.id });
      expect(tmpl.entryId).toBe(entry.id);
    });

    it('should getSceneTemplateSummary with counts', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Scene Entry',
      });
      const tmpl = service.createSceneTemplate({ name: 'Park', entryId: entry.id });
      const summary = service.getSceneTemplateSummary(tmpl.id);
      expect(summary.id).toBe(tmpl.id);
      expect(summary.entryId).toBe(entry.id);
      expect(summary.name).toBe('Park');
      expect(summary.anchorCount).toBe(0);
      expect(summary.blockingPresetCount).toBe(0);
    });

    it('should getSceneTemplateDetail with flat collections', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Scene Entry',
      });
      const tmpl = service.createSceneTemplate({ name: 'Park', entryId: entry.id });
      const detail = service.getSceneTemplateDetail(tmpl.id);
      expect(detail.template.id).toBe(tmpl.id);
      expect(detail.anchors).toEqual([]);
      expect(detail.blockingPresets).toEqual([]);
      expect(detail.participantSlots).toEqual([]);
    });

    it('should archive scene template', () => {
      const tmpl = service.createSceneTemplate({ name: 'Archive Test' });
      service.archiveSceneTemplate(tmpl.id);
      const listed = service.listSceneTemplates();
      expect(listed.find((t) => t.id === tmpl.id)).toBeUndefined();
    });

    it('should createSceneTemplateWithEntry atomically', () => {
      const input: CreateSceneTemplateWithEntryInput = {
        entry: { category: 'SCENE_TEMPLATE', name: 'Atomic Entry' },
        template: { name: 'Atomic Template', architecture: 'OUTDOOR' },
        anchors: [{ templateId: 'placeholder', type: 'POINT', name: 'Start', sortOrder: 0 }],
        blockingPresets: [
          {
            preset: { templateId: 'placeholder', name: 'BP1', sortOrder: 0 },
            participantSlots: [
              { presetId: 'placeholder', slotId: 's1', label: 'Hero', role: 'LEAD', sortOrder: 0 },
            ],
          },
        ],
      };
      const detail = service.createSceneTemplateWithEntry(input);
      expect(detail.template.name).toBe('Atomic Template');
      expect(detail.template.entryId).toBeDefined();
      const entry = service.getEntry(detail.template.entryId ?? '');
      expect(entry.entryType).toBe('SCENE_TEMPLATE');
      expect(entry.name).toBe('Atomic Entry');
      expect(detail.anchors).toHaveLength(1);
      expect(detail.participantSlots).toHaveLength(1);
    });

    it('should enforce 1:1 entry_id UNIQUE constraint', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: '1:1 Test',
      });
      service.createSceneTemplate({ name: 'First', entryId: entry.id });
      expect(() => service.createSceneTemplate({ name: 'Second', entryId: entry.id })).toThrow();
    });

    it('should createSceneTemplateWithChildren in transaction', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Scene Entry',
      });
      const fullInput: CreateSceneTemplateFullInput = {
        template: { name: 'Full Template', entryId: entry.id, architecture: 'INDOOR' },
        anchors: [{ templateId: 'placeholder', type: 'POINT', name: 'Entry Point', sortOrder: 0 }],
        blockingPresets: [
          {
            preset: { templateId: 'placeholder', name: 'Blocking 1', sortOrder: 0 },
            participantSlots: [
              {
                presetId: 'placeholder',
                slotId: 'slot-1',
                label: 'Actor 1',
                role: 'LEAD',
                sortOrder: 0,
              },
            ],
          },
        ],
      };
      const detail = service.createSceneTemplateWithChildren(fullInput);
      expect(detail.template.name).toBe('Full Template');
      expect(detail.template.architecture).toBe('INDOOR');
      expect(detail.anchors).toHaveLength(1);
      expect(detail.anchors[0]?.name).toBe('Entry Point');
      expect(detail.blockingPresets).toHaveLength(1);
      expect(detail.blockingPresets[0]?.name).toBe('Blocking 1');
      expect(detail.participantSlots).toHaveLength(1);
      expect(detail.participantSlots[0]?.label).toBe('Actor 1');
    });
  });

  describe('DomainPayloadContributor', () => {
    function createContributor(): SceneTemplateDomainPayloadContributor {
      const s = service as unknown as Record<string, unknown>;
      return new SceneTemplateDomainPayloadContributor(
        s['sceneTemplateRepo'] as never,
        s['templateAnchorRepo'] as never,
        s['templateBlockingPresetRepo'] as never,
        s['templateParticipantSlotRepo'] as never,
        s['templateActorMarkRepo'] as never,
        s['templateMovementPathRepo'] as never,
        s['templateActionAxisRepo'] as never,
        s['templateCameraSetupRepo'] as never,
        s['templateInteractionPointRepo'] as never,
        s['templateImpactPointRepo'] as never,
      );
    }

    it('should support SCENE_TEMPLATE category entries', () => {
      const contributor = createContributor();
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Payload Test',
      });
      expect(contributor.supports(entry)).toBe(true);
    });

    it('should not support non-SCENE_TEMPLATE entryType entries', () => {
      const contributor = createContributor();
      const entry = service.createEntry({
        entryType: 'FACS_UNIT',
        category: 'FACS_UNIT',
        name: 'Not Scene',
      });
      expect(contributor.supports(entry)).toBe(false);
    });

    it('should return null payload for entry without template', () => {
      const contributor = createContributor();
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'No Template',
      });
      const payload = contributor.getCanonicalPayload(entry);
      expect(payload).toBeNull();
    });

    it('should return canonical payload for entry with template', () => {
      const contributor = createContributor();
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'With Template',
      });
      service.createSceneTemplate({ name: 'Payload Template', entryId: entry.id });
      const payload = contributor.getCanonicalPayload(entry);
      expect(payload).not.toBeNull();
      expect(payload?.key).toBe('sceneTemplatePayload');
      expect((payload?.payload as Record<string, unknown>)['template']).toBeDefined();
      expect((payload?.payload as Record<string, unknown>)['anchors']).toBeDefined();
      expect((payload?.payload as Record<string, unknown>)['blockingPresets']).toBeDefined();
    });
  });
  // ================================================================
  // §2 Migration Final Audit
  // ================================================================
  describe('§2 Migration Final Audit', () => {
    it('should have entry_type column on t_database_entry', () => {
      const cols = db.prepare('PRAGMA table_info(t_database_entry)').all() as { name: string }[];
      const colNames = cols.map((c) => c.name);
      expect(colNames).toContain('entry_type');
    });

    it('should backfill entry_type from category', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Backfill Test',
      });
      const row = db
        .prepare('SELECT entry_type, category FROM t_database_entry WHERE id = ?')
        .get(entry.id) as { entry_type: string; category: string };
      expect(row.entry_type).toBe(row.category);
    });

    it('should have entry_type index', () => {
      const indexes = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='t_database_entry'",
        )
        .all() as { name: string }[];
      const indexNames = indexes.map((i) => i.name);
      expect(indexNames.some((n) => n.includes('entry_type'))).toBe(true);
    });

    it('should have foreign_keys ON', () => {
      const result = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      expect(result.foreign_keys).toBe(1);
    });

    it('should pass foreign_key_check', () => {
      const violations = db.prepare('PRAGMA foreign_key_check').all();
      expect(violations).toHaveLength(0);
    });

    it('should be idempotent (run migrations twice)', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
      expect(() => runner.run(db, migrations)).not.toThrow();
    });

    it('should have 5 new columns on t_global_scene_template', () => {
      const cols = db.prepare('PRAGMA table_info(t_global_scene_template)').all() as {
        name: string;
      }[];
      const colNames = cols.map((c) => c.name);
      expect(colNames).toContain('entry_id');
      expect(colNames).toContain('architecture');
      expect(colNames).toContain('spatial_structure_json');
      expect(colNames).toContain('base_environment_json');
      expect(colNames).toContain('visual_traits_json');
    });
  });

  // ================================================================
  // §4 Reference Assets
  // ================================================================
  describe('§4 Reference Assets', () => {
    it('should have correct external entity type and scope constants', () => {
      expect(EXTERNAL_ENTITY_TYPE_DATABASE_ENTRY).toBe('DATABASE_ENTRY');
      expect(EXTERNAL_SCOPE_GLOBAL_DATABASE).toBe('GLOBAL_DATABASE');
    });

    it('should allow SCENE_TEMPLATE entry to use DatabaseEntryAssetService.getVersionInfo', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'AssetSvc Test',
      });
      const assetSvc = new DatabaseEntryAssetService(db);
      const info = assetSvc.getVersionInfo(entry.id);
      expect(info).toBeDefined();
      expect(info.id).toBe(entry.id);
    });

    it('should have no scene%asset table (no second asset truth)', () => {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'scene%asset'")
        .all();
      expect(tables).toHaveLength(0);
    });
  });

  // ================================================================
  // §5 Tags
  // ================================================================
  describe('§5 Tags', () => {
    it('should addTag to SCENE_TEMPLATE entry', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Tag Test',
      });
      const tag = service.addTag({ entryId: entry.id, tag: 'outdoor' });
      expect(tag.tag).toBe('outdoor');
      expect(tag.entryId).toBe(entry.id);
    });

    it('should support multiple tags on an entry', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Multi Tag Test',
      });
      service.addTag({ entryId: entry.id, tag: 'outdoor' });
      service.addTag({ entryId: entry.id, tag: 'park' });
      const tags = service.getTagsForEntry(entry.id);
      expect(tags).toHaveLength(2);
      expect(tags.map((t) => t.tag)).toContain('outdoor');
      expect(tags.map((t) => t.tag)).toContain('park');
    });

    it('should removeTag from entry', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Remove Tag Test',
      });
      service.addTag({ entryId: entry.id, tag: 'temp' });
      expect(service.getTagsForEntry(entry.id)).toHaveLength(1);
      service.removeTag(entry.id, 'temp');
      expect(service.getTagsForEntry(entry.id)).toHaveLength(0);
    });

    it('should replaceTagsForEntry', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Replace Tag Test',
      });
      service.addTag({ entryId: entry.id, tag: 'old1' });
      service.addTag({ entryId: entry.id, tag: 'old2' });
      const newTags = service.replaceTagsForEntry(entry.id, [{ tag: 'new1' }, { tag: 'new2' }]);
      expect(newTags).toHaveLength(2);
      expect(newTags.map((t) => t.tag)).toContain('new1');
      expect(newTags.map((t) => t.tag)).toContain('new2');
    });

    it('should have entryType distinct from category', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'ENVIRONMENT',
        name: 'Distinct Fields Test',
      });
      expect(entry.entryType).toBe('SCENE_TEMPLATE');
      expect(entry.category).toBe('ENVIRONMENT');
      expect(entry.entryType).not.toBe(entry.category);
    });
  });

  // ================================================================
  // §6 Search
  // ================================================================
  describe('§6 Search', () => {
    it('should search by name', () => {
      service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Sunset Park',
      });
      const result = service.searchEntries({ text: 'Sunset' });
      expect(result.entries.length).toBeGreaterThan(0);
      expect(result.entries[0]?.name).toContain('Sunset');
    });

    it('should search by description', () => {
      service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Desc Test',
        description: 'A beautiful garden scene',
      });
      const result = service.searchEntries({ text: 'garden' });
      expect(result.entries.length).toBeGreaterThan(0);
    });

    it('should search by category', () => {
      service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Cat Search Test',
      });
      const result = service.searchEntries({ text: 'SCENE_TEMPLATE', category: 'SCENE_TEMPLATE' });
      expect(result.entries.length).toBeGreaterThan(0);
    });

    it('should search with entryType filter', () => {
      service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'EntryType Filter Test',
      });
      service.createEntry({
        entryType: 'FACS_UNIT',
        category: 'FACS_UNIT',
        name: 'FACS Filter Test',
      });
      const result = service.searchEntries({ text: 'Filter', entryType: 'SCENE_TEMPLATE' });
      expect(result.entries.every((e) => e.entryType === 'SCENE_TEMPLATE')).toBe(true);
    });

    it('should listEntries with entryType filter', () => {
      service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'List ET Test',
      });
      service.createEntry({
        entryType: 'FACS_UNIT',
        category: 'FACS_UNIT',
        name: 'List FACS Test',
      });
      const result = service.listEntries({ entryType: 'SCENE_TEMPLATE' });
      expect(result.entries.every((e) => e.entryType === 'SCENE_TEMPLATE')).toBe(true);
    });

    it('should have no SceneTemplateSearchEngine table', () => {
      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%SceneTemplate%Search%'",
        )
        .all();
      expect(tables).toHaveLength(0);
    });
  });

  // ================================================================
  // §7+8 DomainPayload
  // ================================================================
  describe('§7+8 DomainPayload', () => {
    function createContributor(): SceneTemplateDomainPayloadContributor {
      const s = service as unknown as Record<string, unknown>;
      return new SceneTemplateDomainPayloadContributor(
        s['sceneTemplateRepo'] as never,
        s['templateAnchorRepo'] as never,
        s['templateBlockingPresetRepo'] as never,
        s['templateParticipantSlotRepo'] as never,
        s['templateActorMarkRepo'] as never,
        s['templateMovementPathRepo'] as never,
        s['templateActionAxisRepo'] as never,
        s['templateCameraSetupRepo'] as never,
        s['templateInteractionPointRepo'] as never,
        s['templateImpactPointRepo'] as never,
      );
    }

    it('should include template, architecture, spatialStructureJson, baseEnvironmentJson, visualTraitsJson, anchors, blockingPresets in payload', () => {
      const contributor = createContributor();
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Payload Fields Test',
      });
      service.createSceneTemplate({
        name: 'Payload Fields Template',
        entryId: entry.id,
        architecture: 'OUTDOOR',
        spatialStructureJson: '{"zones":[]}',
        baseEnvironmentJson: '{"sky":"clear"}',
        visualTraitsJson: '{"lighting":"golden"}',
      });
      const payload = contributor.getCanonicalPayload(entry);
      expect(payload).not.toBeNull();
      const p = payload?.payload as Record<string, unknown>;
      expect(p['template']).toBeDefined();
      expect(p['architecture']).toBe('OUTDOOR');
      expect(p['spatialStructureJson']).toBe('{"zones":[]}');
      expect(p['baseEnvironmentJson']).toBe('{"sky":"clear"}');
      expect(p['visualTraitsJson']).toBe('{"lighting":"golden"}');
      expect(p['anchors']).toBeDefined();
      expect(p['blockingPresets']).toBeDefined();
    });

    it('should not include referenceAssets/assetLinks in payload', () => {
      const contributor = createContributor();
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'No RefAssets Test',
      });
      service.createSceneTemplate({ name: 'No RefAssets Template', entryId: entry.id });
      const payload = contributor.getCanonicalPayload(entry);
      expect(payload).not.toBeNull();
      const p = payload?.payload as Record<string, unknown>;
      expect(p['referenceAssets']).toBeUndefined();
      expect(p['assetLinks']).toBeUndefined();
    });

    it('should produce deterministic payload (same input → same JSON)', () => {
      const contributor = createContributor();
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Deterministic Test',
      });
      service.createSceneTemplate({
        name: 'Deterministic Template',
        entryId: entry.id,
        architecture: 'INDOOR',
      });
      const payload1 = contributor.getCanonicalPayload(entry);
      const payload2 = contributor.getCanonicalPayload(entry);
      expect(JSON.stringify(payload1)).toBe(JSON.stringify(payload2));
    });

    it('should sort payload by sortOrder + id', () => {
      const detail = service.createSceneTemplateWithEntry({
        entry: { category: 'SCENE_TEMPLATE', name: 'Sort Order Entry' },
        template: { name: 'Sort Order Template', architecture: 'OUTDOOR' },
        anchors: [
          { templateId: 'placeholder', type: 'POINT', name: 'B Anchor', sortOrder: 2 },
          { templateId: 'placeholder', type: 'POINT', name: 'A Anchor', sortOrder: 1 },
        ],
      });
      expect(detail.anchors).toHaveLength(2);
      expect(detail.anchors[0]?.sortOrder ?? 0).toBeLessThanOrEqual(
        detail.anchors[1]?.sortOrder ?? 0,
      );
    });
  });

  // ================================================================
  // §9 Version/Checksum
  // ================================================================
  describe('§9 Version/Checksum', () => {
    it('should change payload when anchor changes', () => {
      const contributor = new SceneTemplateDomainPayloadContributor(
        (service as unknown as Record<string, unknown>)['sceneTemplateRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateAnchorRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateBlockingPresetRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateParticipantSlotRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateActorMarkRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateMovementPathRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateActionAxisRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateCameraSetupRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateInteractionPointRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateImpactPointRepo'] as never,
      );
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Anchor Change Test',
      });
      const tmpl = service.createSceneTemplate({
        name: 'Anchor Change Template',
        entryId: entry.id,
      });
      const payloadBefore = JSON.stringify(contributor.getCanonicalPayload(entry));
      db.prepare(
        "INSERT INTO t_template_spatial_anchor (id, template_id, type, name, sort_order, created_at, updated_at) VALUES (?, ?, 'POINT', 'New Anchor', 0, datetime('now'), datetime('now'))",
      ).run(generateUuid(), tmpl.id);
      const payloadAfter = JSON.stringify(contributor.getCanonicalPayload(entry));
      expect(payloadAfter).not.toBe(payloadBefore);
    });

    it('should change payload when visual traits change', () => {
      const contributor = new SceneTemplateDomainPayloadContributor(
        (service as unknown as Record<string, unknown>)['sceneTemplateRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateAnchorRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateBlockingPresetRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateParticipantSlotRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateActorMarkRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateMovementPathRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateActionAxisRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateCameraSetupRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateInteractionPointRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateImpactPointRepo'] as never,
      );
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Visual Change Test',
      });
      const tmpl = service.createSceneTemplate({
        name: 'Visual Change Template',
        entryId: entry.id,
        visualTraitsJson: '{"lighting":"golden"}',
      });
      const payloadBefore = JSON.stringify(contributor.getCanonicalPayload(entry));
      service.updateSceneTemplate(tmpl.id, { visualTraitsJson: '{"lighting":"blue"}' });
      const payloadAfter = JSON.stringify(contributor.getCanonicalPayload(entry));
      expect(payloadAfter).not.toBe(payloadBefore);
    });
  });

  // ================================================================
  // §10 Forbidden State
  // ================================================================
  describe('§10 Forbidden State', () => {
    it('should not contain projectId/sceneId/characterId/shotId/segmentId in payload JSON', () => {
      const contributor = new SceneTemplateDomainPayloadContributor(
        (service as unknown as Record<string, unknown>)['sceneTemplateRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateAnchorRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateBlockingPresetRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateParticipantSlotRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateActorMarkRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateMovementPathRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateActionAxisRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateCameraSetupRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateInteractionPointRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateImpactPointRepo'] as never,
      );
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Forbidden Fields Test',
      });
      service.createSceneTemplate({ name: 'Forbidden Fields Template', entryId: entry.id });
      const payload = contributor.getCanonicalPayload(entry);
      const json = JSON.stringify(payload);
      expect(json).not.toContain('projectId');
      expect(json).not.toContain('sceneId');
      expect(json).not.toContain('characterId');
      expect(json).not.toContain('shotId');
      expect(json).not.toContain('segmentId');
    });

    it('should not contain SceneEnvironmentState in payload JSON', () => {
      const contributor = new SceneTemplateDomainPayloadContributor(
        (service as unknown as Record<string, unknown>)['sceneTemplateRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateAnchorRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateBlockingPresetRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateParticipantSlotRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateActorMarkRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateMovementPathRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateActionAxisRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateCameraSetupRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateInteractionPointRepo'] as never,
        (service as unknown as Record<string, unknown>)['templateImpactPointRepo'] as never,
      );
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'No EnvState Test',
      });
      service.createSceneTemplate({ name: 'No EnvState Template', entryId: entry.id });
      const payload = contributor.getCanonicalPayload(entry);
      const json = JSON.stringify(payload);
      expect(json).not.toContain('SceneEnvironmentState');
    });
  });

  // ================================================================
  // §11 Base Environment
  // ================================================================
  describe('§11 Base Environment', () => {
    it('should store baseEnvironmentJson as generic baseline', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'BaseEnv Test',
      });
      const tmpl = service.createSceneTemplate({
        name: 'BaseEnv Template',
        entryId: entry.id,
        baseEnvironmentJson: '{"sky":"clear","ambient":"daylight"}',
      });
      expect(tmpl.baseEnvironmentJson).toBe('{"sky":"clear","ambient":"daylight"}');
    });

    it('should not contain sceneId/projectId in baseEnvironmentJson', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Clean BaseEnv Test',
      });
      const tmpl = service.createSceneTemplate({
        name: 'Clean BaseEnv Template',
        entryId: entry.id,
        baseEnvironmentJson: '{"sky":"clear"}',
      });
      expect(tmpl.baseEnvironmentJson).not.toContain('sceneId');
      expect(tmpl.baseEnvironmentJson).not.toContain('projectId');
    });
  });

  // ================================================================
  // §12 Cross-reference
  // ================================================================
  describe('§12 Cross-reference', () => {
    it('should have actorMark slotId reference slot in same preset', () => {
      const detail = service.createSceneTemplateWithEntry({
        entry: { category: 'SCENE_TEMPLATE', name: 'ActorMark XRef Entry' },
        template: { name: 'ActorMark XRef Template', architecture: 'INDOOR' },
        blockingPresets: [
          {
            preset: { templateId: 'placeholder', name: 'XRef BP', sortOrder: 0 },
            participantSlots: [
              {
                presetId: 'placeholder',
                slotId: 'hero-slot',
                label: 'Hero',
                role: 'LEAD',
                sortOrder: 0,
              },
            ],
            actorMarks: [
              {
                presetId: 'placeholder',
                slotId: 'hero-slot',
                kind: 'ENTER',
                positionX: 1,
                positionY: 2,
                sortOrder: 0,
              },
            ],
          },
        ],
      });
      expect(detail.actorMarks).toHaveLength(1);
      expect(detail.participantSlots.map((s) => s.slotId)).toContain(detail.actorMarks[0]?.slotId);
    });

    it('should have movementPath slotId reference slot in same preset', () => {
      const detail = service.createSceneTemplateWithEntry({
        entry: { category: 'SCENE_TEMPLATE', name: 'MovePath XRef Entry' },
        template: { name: 'MovePath XRef Template', architecture: 'OUTDOOR' },
        blockingPresets: [
          {
            preset: { templateId: 'placeholder', name: 'XRef BP2', sortOrder: 0 },
            participantSlots: [
              {
                presetId: 'placeholder',
                slotId: 'walker-slot',
                label: 'Walker',
                role: 'LEAD',
                sortOrder: 0,
              },
            ],
            movementPaths: [
              {
                presetId: 'placeholder',
                slotId: 'walker-slot',
                orderedPointsJson: '[]',
                direction: 'FORWARD',
                sortOrder: 0,
              },
            ],
          },
        ],
      });
      expect(detail.movementPaths).toHaveLength(1);
      expect(detail.participantSlots.map((s) => s.slotId)).toContain(
        detail.movementPaths[0]?.slotId,
      );
    });
  });

  // ================================================================
  // §13 Stable IDs
  // ================================================================
  describe('§13 Stable IDs', () => {
    it('should preserve template ID on update', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Stable Tmpl ID Test',
      });
      const tmpl = service.createSceneTemplate({ name: 'Stable ID Template', entryId: entry.id });
      const originalId = tmpl.id;
      const updated = service.updateSceneTemplate(originalId, {
        name: 'Updated Stable ID Template',
      });
      expect(updated.id).toBe(originalId);
    });

    it('should preserve entry ID on update', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Stable Entry ID Test',
      });
      const originalEntryId = entry.id;
      const updated = service.updateEntry(originalEntryId, { name: 'Updated Stable Entry ID' });
      expect(updated.id).toBe(originalEntryId);
    });
  });

  // ================================================================
  // §14 Rollback
  // ================================================================
  describe('§14 Rollback', () => {
    it('should not leave orphan entry on failed template creation', () => {
      const nonSceneEntry = service.createEntry({
        entryType: 'FACS_UNIT',
        category: 'FACS_UNIT',
        name: 'Non Scene Entry',
      });
      expect(() =>
        service.createSceneTemplate({ name: 'Orphan Test', entryId: nonSceneEntry.id }),
      ).toThrow();
      const tmpl = service.getSceneTemplateByEntryId(nonSceneEntry.id);
      expect(tmpl).toBeNull();
    });

    it('should create entry and template atomically with createSceneTemplateWithEntry', () => {
      const detail = service.createSceneTemplateWithEntry({
        entry: { category: 'SCENE_TEMPLATE', name: 'Atomic Entry' },
        template: { name: 'Atomic Template', architecture: 'OUTDOOR' },
      });
      expect(detail.template).toBeDefined();
      expect(detail.template.entryId).toBeDefined();
      const entry = service.getEntry(detail.template.entryId ?? '');
      expect(entry).toBeDefined();
      expect(entry.entryType).toBe('SCENE_TEMPLATE');
    });
  });

  // ================================================================
  // §15 Isolation
  // ================================================================
  describe('§15 Isolation', () => {
    it('should have templates in GLOBAL DB only (FK references t_database_entry)', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'FK Test Entry',
      });
      const tmpl = service.createSceneTemplate({ name: 'FK Test Template', entryId: entry.id });
      const row = db
        .prepare('SELECT entry_id FROM t_global_scene_template WHERE id = ?')
        .get(tmpl.id) as { entry_id: string };
      expect(row.entry_id).toBe(entry.id);
      const violations = db.prepare('PRAGMA foreign_key_check').all();
      expect(violations).toHaveLength(0);
    });

    it('should not auto-create from Project (listSceneTemplates returns 0 initially)', () => {
      const templates = service.listSceneTemplates();
      expect(templates).toHaveLength(0);
    });
  });

  // ================================================================
  // §16 Deprecated Fields
  // ================================================================
  describe('§16 Deprecated Fields', () => {
    it('should have 3 deprecated fields: locationHint, timeOfDay, sceneStructureJson', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Deprecated Fields Test',
      });
      const tmpl = service.createSceneTemplate({ name: 'Deprecated Template', entryId: entry.id });
      expect(tmpl).toHaveProperty('locationHint');
      expect(tmpl).toHaveProperty('timeOfDay');
      expect(tmpl).toHaveProperty('sceneStructureJson');
    });

    it('should not dual-write (deprecated fields null when only new fields provided)', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'No Dual Write Test',
      });
      const tmpl = service.createSceneTemplate({
        name: 'No Dual Write Template',
        entryId: entry.id,
        architecture: 'OUTDOOR',
        spatialStructureJson: '{"zones":[]}',
      });
      expect(tmpl.locationHint).toBeNull();
      expect(tmpl.timeOfDay).toBeNull();
      expect(tmpl.sceneStructureJson).toBeNull();
    });

    it('should have NEW canonical field win over deprecated', () => {
      const entry = service.createEntry({
        entryType: 'SCENE_TEMPLATE',
        category: 'SCENE_TEMPLATE',
        name: 'Canonical Win Test',
      });
      const tmpl = service.createSceneTemplate({
        name: 'Canonical Win Template',
        entryId: entry.id,
        architecture: 'INDOOR',
        locationHint: 'OUTDOOR_DEPRECATED',
      });
      expect(tmpl.architecture).toBe('INDOOR');
      expect(tmpl.locationHint).toBe('OUTDOOR_DEPRECATED');
    });
  });

  // ================================================================
  // §17 Error Codes
  // ================================================================
  describe('§17 Error Codes', () => {
    it('should have exactly 4 A25 error codes (E_0900, E_0902, E_0910, E_0920)', () => {
      expect(DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_NOT_FOUND).toBe(
        'HAIRUIBO_DBENTRY_E_0900',
      );
      expect(DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_ENTRY_REQUIRED).toBe(
        'HAIRUIBO_DBENTRY_E_0902',
      );
      expect(DATABASE_ENTRY_ERROR_CODES.TEMPLATE_SPATIAL_ANCHOR_NOT_FOUND).toBe(
        'HAIRUIBO_DBENTRY_E_0910',
      );
      expect(DATABASE_ENTRY_ERROR_CODES.TEMPLATE_BLOCKING_PRESET_NOT_FOUND).toBe(
        'HAIRUIBO_DBENTRY_E_0920',
      );
    });

    it('should have no unused A25 codes (filter E_09 → length 4)', () => {
      const a25Codes = Object.values(DATABASE_ENTRY_ERROR_CODES).filter((code) => {
        const codeStr = code as string;
        return codeStr.includes('_E_09');
      });
      expect(a25Codes).toHaveLength(4);
    });

    it('should use GLOBAL_SCENE_TEMPLATE_NOT_FOUND in getSceneTemplate', () => {
      expect(() => service.getSceneTemplate('nonexistent-id')).toThrow(HairuiboError);
      try {
        service.getSceneTemplate('nonexistent-id');
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_NOT_FOUND,
        );
      }
    });

    it('should use GLOBAL_SCENE_TEMPLATE_ENTRY_REQUIRED in validateSceneTemplateEntry', () => {
      const nonSceneEntry = service.createEntry({
        entryType: 'FACS_UNIT',
        category: 'FACS_UNIT',
        name: 'Wrong Type Entry',
      });
      expect(() =>
        service.createSceneTemplate({ name: 'Bad Entry Ref', entryId: nonSceneEntry.id }),
      ).toThrow(HairuiboError);
      try {
        service.createSceneTemplate({ name: 'Bad Entry Ref', entryId: nonSceneEntry.id });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_ENTRY_REQUIRED,
        );
      }
    });
  });
});
