import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DATABASE_SCOPES,
  DatabaseClient,
  DailiesTakeRepository,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { AssetService } from './asset-service';

const NOW = '2026-12-06T00:00:00.000Z';
const TMP_BASE = resolve('../../.tmp/m18/dailies-asset-guard');

describe('[FIX-1] AssetService guard against t_dailies_take ON DELETE RESTRICT', () => {
  let root: string;
  let client: DatabaseClient;

  beforeEach(() => {
    mkdirSync(TMP_BASE, { recursive: true });
    root = mkdtempSync(join(TMP_BASE, 'case-'));
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const db = client.getDb();
    db.pragma('foreign_keys = ON');
    const result = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
    expect(result.errors).toEqual([]);
    db.exec(`
      INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1');
      INSERT INTO t_story (id, project_id, title) VALUES ('w1', 'p1', '片场测试');
      INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state, created_at, updated_at)
        VALUES ('a1', 'p1', 'VIDEO', 'clip1.mp4', 'video/mp4', 'media/clip1.mp4', 123, 'sha1', 'ACTIVE', 'OK', '${NOW}', '${NOW}');
    `);
  });

  afterEach(() => {
    client.disconnect();
    rmSync(root, { recursive: true, force: true });
  });

  it('blocks recycle while referenced by active take, then allows recycle and purge once archived', () => {
    const db = client.getDb();
    const assetService = new AssetService(db);
    const takesRepo = new DailiesTakeRepository(db);

    const take = takesRepo.create({
      projectId: 'p1',
      workId: 'w1',
      divisionId: 'sc1',
      segmentId: 'seg1',
      shotId: 'shot1',
      scope: 'SETUP',
      assetId: 'a1',
      label: 'Take 1',
      sourceKind: 'GENERATED',
      isCircleTake: true,
    });

    const blocked = assetService.recycle('p1', 'a1');
    expect(blocked.recycled).toBe(false);
    expect(blocked.referenceCount).toBe(1);
    expect(blocked.references[0]?.domainType).toBe('DAILIES_TAKE');
    expect(blocked.references[0]?.role).toBe('CIRCLE_TAKE');

    // Archive the take -> recycle & purge now succeed without FK RESTRICT deadlock
    takesRepo.archive('p1', take.id);
    const recycled = assetService.recycle('p1', 'a1');
    expect(recycled.recycled).toBe(true);

    const purged = assetService.purge('p1', 'a1');
    expect(purged.purged).toBe(true);
    expect(takesRepo.findById('p1', take.id)).toBeNull();
  });
});
