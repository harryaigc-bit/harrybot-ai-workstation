/**
 * CR-04 B14 — a GENUINE 1.0.0 package file.
 *
 * `test-fixtures/legacy-map-package-1.0.0.json` was written by the original (pre-1.1.0) exporter
 * logic from a seeded project (the logic of commit e4da673, with only the version constant pinned to
 * the literal it had). It proves legacy compatibility against real old output, not against a
 * rendering of it, and must never be regenerated: its SHA-256 is pinned below.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MAP_PACKAGE_LEGACY_SCHEMA_VERSION,
  isMapPackageV11,
  type MapPackage,
} from '@hairuibo/shared-types';
import { parseMapPackage } from '@hairuibo/world-map-core';
import { WorldMapExportService } from './world-map-export-service';
import { WorldMapImportService } from './world-map-import-service';
import {
  createMigratedProjectDb,
  foreignKeyViolations,
  initSqlJsOnce,
  insertProject,
} from '../test-helpers/world-map-fixtures';

const FIXTURE = join(__dirname, '..', 'test-fixtures', 'legacy-map-package-1.0.0.json');
const FIXTURE_SHA256 = '96aa3bd6ef2877b4d677b9925fab71a3fb006ebf5d2361318dd511bc7f6af199';

describe('genuine legacy 1.0.0 package (written by the pre-1.1.0 exporter)', () => {
  let text: string;
  beforeAll(async () => {
    await initSqlJsOnce();
    text = readFileSync(FIXTURE, 'utf8');
  });

  it('is the pinned file, never regenerated', () => {
    expect(createHash('sha256').update(text).digest('hex')).toBe(FIXTURE_SHA256);
  });

  it('parses as the legacy layout: no 1.1.0 section, no live placement', () => {
    const parsed = parseMapPackage(JSON.parse(text));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const pkg: MapPackage = parsed.package;
    expect(pkg.manifest.schemaVersion).toBe(MAP_PACKAGE_LEGACY_SCHEMA_VERSION);
    expect(isMapPackageV11(pkg)).toBe(false);
    for (const section of ['spatialObjects', 'terrainVersions', 'workLinks', 'assetDependencies'])
      expect(Object.keys(pkg.content)).not.toContain(section);
    expect(Object.keys(pkg.content.terrains[0] as object)).not.toContain('placement_json');
  });

  it('imports with its integrity verified, into a fresh project, and says what it does not carry', () => {
    const db = createMigratedProjectDb();
    insertProject(db, 'dest');
    const importer = new WorldMapImportService(db as any);
    const plan = importer.stage('dest', text);
    expect(plan.source.schemaVersion).toBe('1.0.0');
    expect(plan.counts).toMatchObject({
      places: 2,
      routes: 1,
      waypoints: 3,
      terrains: 1,
      spatialAreas: 2,
    });
    expect(plan.addedCounts).toEqual({
      terrainVersions: 0,
      terrainVersionSources: 0,
      terrainVersionRecipes: 0,
      terrainVersionPlacements: 0,
      spatialObjects: 0,
      workLinks: 0,
      assetDependencies: 0,
      assetBytes: 0,
    });
    expect(plan.notCarriedByVersion).toEqual(
      expect.arrayContaining([
        'spatialObjects',
        'terrainVersions',
        'terrainVersionRecipes',
        'workLinks',
        'assetDependencies',
      ]),
    );
    expect(plan.dependencies).toEqual([]);
    expect(plan.selfContained).toBeNull();
    expect(plan.workLink).toBeNull();
    // the legacy rules still apply: assets and locations absent from the target are dropped with warnings
    expect(plan.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['ASSET_NOT_AVAILABLE', 'LOCATION_NOT_AVAILABLE']),
    );
    const result = importer.commit({
      projectId: 'dest',
      stagingId: plan.stagingId,
      decision: { action: 'IMPORT' },
    });
    expect(result.status).toBe('IMPORTED');
    expect(result.counts).toMatchObject({ places: 2, routes: 1, waypoints: 3 });
    expect(result.addedCounts).toMatchObject({ spatialObjects: 0, terrainVersions: 0 });
    expect(result.workLink).toEqual({ outcome: 'NOT_APPLICABLE', workId: null });
    expect(foreignKeyViolations(db)).toBe(0);

    // nothing was invented: the copy has no scene, no history, no work link, identity placement
    const count = (table: string): number =>
      (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as any).c;
    expect(count('t_world_map_spatial_object')).toBe(0);
    expect(count('t_terrain_version')).toBe(0);
    expect(count('t_world_map_work_link')).toBe(0);
    expect(
      (db.prepare('SELECT placement_json FROM t_terrain').get() as any).placement_json,
    ).toBeNull();
  });

  it('re-exporting what a legacy import produced yields 1.1.0 (the format moves forward, never back)', () => {
    const db = createMigratedProjectDb();
    insertProject(db, 'dest');
    const importer = new WorldMapImportService(db as any);
    const plan = importer.stage('dest', text);
    const result = importer.commit({
      projectId: 'dest',
      stagingId: plan.stagingId,
      decision: { action: 'IMPORT' },
    });
    const again = new WorldMapExportService(db as any).exportMap(result.worldMapId!, 'dest');
    expect(again.manifest.schemaVersion).toBe('1.1.0');
    expect(again.content.spatialObjects).toEqual([]);
    expect(again.content.terrainVersions).toEqual([]);
    expect(again.content.workLinks).toEqual([]);
  });
});
