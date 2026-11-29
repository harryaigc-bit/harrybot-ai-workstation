/**
 * Generation Provenance Service Tests
 *
 * M04 Asset Engine — Tests for GenerationProvenanceService.
 * Covers: get (with and without provenance).
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import { GenerationProvenanceService } from './generation-provenance-service';

describe('GenerationProvenanceService', () => {
  let db: BetterSqlite3Database;
  let service: GenerationProvenanceService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createAssetTables(db);
    service = new GenerationProvenanceService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  function createTestAsset(overrides: Record<string, unknown> = {}): string {
    const id = `asset-${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO t_asset (
        id, project_id, type, name, description, mime_type, storage_path,
        size_bytes, hash_sha256, width, height, duration_ms, metadata,
        lifecycle_state, health_state, current_version_id, previous_version_id,
        recycled_at, purge_after, deleted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      overrides['project_id'] ?? 'proj-1',
      overrides['type'] ?? 'image',
      overrides['name'] ?? 'test.png',
      null,
      'image/png',
      '/assets/test.png',
      1024,
      'hash-prov',
      null,
      null,
      null,
      null,
      'ACTIVE',
      'UNKNOWN',
      null,
      null,
      null,
      null,
      null,
      now,
      now,
    );
    return id;
  }

  function createTestProvenance(assetId: string, overrides: Record<string, unknown> = {}): string {
    const id = `prov-${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO t_generation_provenance (
        id, asset_id, project_id, provider_id, model_profile_id, generation_task_id,
        generation_type, prompt, negative_prompt, seed, parameters,
        source_project_id, source_story_id, source_scene_id, source_character_id,
        source_shot_id, source_asset_ids, provider_request_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      assetId,
      overrides['project_id'] ?? 'proj-1',
      overrides['provider_id'] ?? null,
      overrides['model_profile_id'] ?? null,
      overrides['generation_task_id'] ?? null,
      overrides['generation_type'] ?? 'text2img',
      overrides['prompt'] ?? 'a beautiful sunset',
      overrides['negative_prompt'] ?? null,
      overrides['seed'] ?? 42,
      overrides['parameters'] ?? '{"steps": 30}',
      overrides['source_project_id'] ?? null,
      overrides['source_story_id'] ?? null,
      overrides['source_scene_id'] ?? null,
      overrides['source_character_id'] ?? null,
      overrides['source_shot_id'] ?? null,
      overrides['source_asset_ids'] ?? null,
      overrides['provider_request_id'] ?? null,
      now,
    );
    return id;
  }

  // ---- get() ----

  describe('get()', () => {
    it('should return provenance for an asset with provenance', () => {
      const assetId = createTestAsset();
      createTestProvenance(assetId);

      const result = service.get('proj-1', assetId);

      expect(result).not.toBeNull();
      expect(result!.assetId).toBe(assetId);
      expect(result!.generationType).toBe('text2img');
      expect(result!.prompt).toBe('a beautiful sunset');
      expect(result!.seed).toBe(42);
      expect(result!.parameters).toEqual({ steps: 30 });
    });

    it('should return null for asset without provenance', () => {
      const assetId = createTestAsset();
      const result = service.get('proj-1', assetId);
      expect(result).toBeNull();
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.get('proj-1', 'non-existent')).toThrow();
    });

    it('should parse sourceAssetIds from JSON', () => {
      const assetId = createTestAsset();
      createTestProvenance(assetId, { source_asset_ids: '["asset-a", "asset-b"]' });

      const result = service.get('proj-1', assetId);
      expect(result!.sourceAssetIds).toEqual(['asset-a', 'asset-b']);
    });
  });
});
