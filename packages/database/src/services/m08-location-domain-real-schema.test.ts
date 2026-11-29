/**
 * SceneEnvironmentState + BlockingPreset (all seven child tables) on the REAL migrated
 * Project schema — M08-F03.
 *
 * The dedicated repository/service tests build hand-written schemas. That is fine for
 * business logic, but it cannot prove the public write path satisfies the actual
 * production migrations (the SpatialAnchor canonical/legacy NOT NULL defect hid behind a
 * synthetic DEFAULT). This file builds the schema with the real MigrationRunner and
 * exercises the public SceneEnvironmentStateRepository and BlockingPresetService so the
 * other two Location-domain aggregates are verified against the columns and constraints
 * that really ship.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '../index';
import { SceneEnvironmentStateRepository } from '../repositories/scene-environment-state-repository';
import { BlockingPresetRepository } from '../repositories/blocking-preset-repository';
import { LocationRepository } from '../repositories/location-repository';
import { BlockingPresetService } from './blocking-preset-service';
import type {
  CreateSceneEnvironmentStateInput,
  CreateBlockingPresetInput,
} from '@hairuibo/shared-types';

const BLOCKING_CHILD_TABLES = [
  't_blocking_participant_slot',
  't_blocking_actor_mark',
  't_blocking_movement_path',
  't_blocking_action_axis',
  't_blocking_camera_setup',
  't_blocking_interaction_point',
  't_blocking_impact_point',
] as const;

function createRealMigratedProjectDb(): BetterSqlite3Database {
  const db = createTestDatabase();
  const result = new MigrationRunner().run(
    db as any,
    getMigrationsForScope(DATABASE_SCOPES.PROJECT),
  );
  expect(result.errors).toEqual([]);
  return db;
}

describe('M08 Location-domain aggregates on the real migrated schema (M08-F03)', () => {
  let db: BetterSqlite3Database;
  const projectId = 'proj-real';
  const locationId = 'loc-real';

  beforeAll(async () => {
    await initSqlJsOnce();
    db = createRealMigratedProjectDb();
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', ?)`).run(
      projectId,
      'Real Schema Project',
      '/tmp/real-project',
    );
    db.prepare(
      `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES (?, ?, ?, 'BUILDING', 'INDOOR')`,
    ).run(locationId, projectId, 'Real Location');
  });

  describe('SceneEnvironmentStateRepository', () => {
    it('CREATE with minimal fields satisfies every real NOT NULL column and round-trips', () => {
      const repo = new SceneEnvironmentStateRepository(db as any);
      const input: CreateSceneEnvironmentStateInput = {
        projectId,
        sceneId: 'scene-env-1',
        locationId,
      };
      const created = repo.create(input);
      expect(created.id).toBeTruthy();
      expect(created.name).toBe('Env-scene-env-1'); // legacy NOT NULL name fallback
      expect(created.sceneId).toBe('scene-env-1');
      expect(repo.findBySceneId('scene-env-1', projectId)!.id).toBe(created.id);
      expect(repo.findByLocationId(locationId, projectId).map((s) => s.id)).toContain(created.id);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });

    it('CREATE full / UPDATE / soft-delete work end to end', () => {
      const repo = new SceneEnvironmentStateRepository(db as any);
      const created = repo.create({
        projectId,
        sceneId: 'scene-env-2',
        locationId,
        name: 'Stormy hall',
        timeOfDay: 'NIGHT',
        weather: { condition: 'RAIN', intensity: 0.8, description: 'Heavy rain' },
        season: 'WINTER',
      });
      expect(created.weather).toEqual({
        condition: 'RAIN',
        intensity: 0.8,
        description: 'Heavy rain',
      });

      const updated = repo.update(created.id, { timeOfDay: 'DAWN' });
      expect(updated.timeOfDay).toBe('DAWN');
      expect(repo.findBySceneId('scene-env-2', projectId)!.timeOfDay).toBe('DAWN');

      repo.softDelete(created.id);
      expect(repo.findBySceneId('scene-env-2', projectId)).toBeNull();
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });
  });

  describe('BlockingPresetService (all seven child tables)', () => {
    it('CREATE persists every child table on the real schema with zero FK violations', () => {
      const repo = new BlockingPresetRepository(db as any);
      const locationRepo = new LocationRepository(db as any);
      const service = new BlockingPresetService({ repo, locationRepo });

      const input: CreateBlockingPresetInput = {
        projectId,
        locationId,
        name: 'Full blocking preset',
        participantSlots: [{ slotId: 'lord', label: 'Lord', role: 'LEAD', sortOrder: 0 }],
        actorMarks: [
          {
            id: 'm1',
            presetId: '',
            slotId: 'lord',
            kind: 'START',
            position: { x: 1, y: 0, z: 0 },
            facing: null,
            sortOrder: 0,
          },
        ],
        movementPaths: [
          {
            id: 'p1',
            presetId: '',
            slotId: 'lord',
            orderedPoints: [
              { x: 0, y: 0 },
              { x: 2, y: 0 },
            ],
            sortOrder: 0,
          },
        ],
        actionAxes: [
          { id: 'ax1', presetId: '', start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, sortOrder: 0 },
        ],
        cameraSetups: [
          { id: 'c1', presetId: '', cameraSlot: 'K1', position: null, facing: null, sortOrder: 0 },
        ],
        interactionPoints: [
          { id: 'ip1', presetId: '', position: null, participantSlotIds: ['lord'], sortOrder: 0 },
        ],
        impactPoints: [
          { id: 'imp1', presetId: '', position: null, participantSlotIds: ['lord'], sortOrder: 0 },
        ],
      };

      const created = service.createBlockingPreset(input);
      expect(created.id).toBeTruthy();

      for (const table of BLOCKING_CHILD_TABLES) {
        const count = (
          db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE preset_id = ?`).get(created.id) as {
            c: number;
          }
        ).c;
        expect(count, `${table} should hold exactly one row for the preset`).toBe(1);
      }

      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

      // Read back through the public service and confirm stable-id update on the real schema.
      expect(service.getBlockingPreset(created.id, projectId).name).toBe('Full blocking preset');
      const fetched = service.getBlockingPresetDetail(created.id, projectId);
      const markId = fetched.actorMarks[0]!.id;
      const updated = service.updateBlockingPreset(created.id, projectId, {
        actorMarks: [
          {
            id: markId,
            presetId: created.id,
            slotId: 'lord',
            kind: 'END',
            position: null,
            facing: null,
            sortOrder: 0,
          },
        ],
      });
      expect(updated.id).toBe(created.id);
      expect(updated.actorMarks[0]!.id).toBe(markId);
      expect(updated.actorMarks[0]!.kind).toBe('END');

      service.deleteBlockingPreset(created.id, projectId);
      expect(repo.findByIdAndProject(created.id, projectId)).toBeNull();
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });
  });
});
