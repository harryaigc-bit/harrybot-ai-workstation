/**
 * M08-B04 Coordinate/Scale — WorldMapScaleService & Repository Tests
 *
 * Tests cover:
 * - Repository: scale_json mapping in create/read/update
 * - Service: calibrateScale, updateScale, getScale, clearScale
 * - Service: unit conversion (convertToMeters, convertFromMeters, convertBetweenUnits)
 * - Calibration: valid inputs, edge cases, error cases
 * - Backward compatibility: WorldMap without scale (null default)
 * - world-map-core: calibrateScale pure function, unit conversion pure functions
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { WorldMapRepository } from '../repositories/world-map-repository';
import { WorldMapScaleService } from '../services/world-map-scale-service';
import { WorldMapService } from '../services/world-map-service';
import type { CreateWorldMapInput, MapScale, CalibrationInput } from '@hairuibo/shared-types';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  calibrateScale,
  logicalDistance2D,
  convertToMeters,
  convertFromMeters,
  convertBetweenUnits,
  createMapScaleFromUnit,
} from '@hairuibo/world-map-core';

// ---- Test Database Setup ----

/** Create an in-memory database with B04 schema (includes scale_json) */
function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS t_world_map (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      coord_system TEXT NOT NULL DEFAULT 'LOGICAL_2D',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      extent_json TEXT,
      scale_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_region (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      world_map_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'DISTRICT',
      extent_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );
  `);
  return db;
}

// ---- Helpers ----

const PROJECT_ID = 'proj-b04';
const PROJECT_ID_2 = 'proj-b04-2';

function insertProject(db: BetterSqlite3Database, id: string, name: string): void {
  db.prepare('INSERT INTO t_project (id, name) VALUES (?, ?)').run(id, name);
}

function createWorldMapInput(
  projectId: string,
  overrides: Record<string, unknown> = {},
): CreateWorldMapInput {
  return {
    projectId,
    name: 'Test WorldMap B04',
    ...overrides,
  };
}

// ---- Tests ----

describe('M08-B04: WorldMapRepository scale_json mapping', () => {
  let db: BetterSqlite3Database;
  let repo: WorldMapRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    insertProject(db, PROJECT_ID, 'Test Project B04');
    repo = new WorldMapRepository(db as any);
  });

  afterEach(() => {
    db.close();
  });

  it('should create WorldMap with scale_json', () => {
    const scale: MapScale = { metersPerUnit: 1.0, unit: 'METER', label: '1 m = 1 unit' };
    const input = createWorldMapInput(PROJECT_ID, { scale });
    const result = repo.create(input);
    expect(result.scale).toEqual(scale);
  });

  it('should create WorldMap without scale (null default)', () => {
    const input = createWorldMapInput(PROJECT_ID);
    const result = repo.create(input);
    expect(result.scale).toBeNull();
  });

  it('should read WorldMap with scale_json', () => {
    const scale: MapScale = { metersPerUnit: 1000.0, unit: 'KILOMETER', label: '1 km = 1 unit' };
    const created = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
    const found = repo.findByIdAndProject(created.id, PROJECT_ID);
    expect(found).not.toBeNull();
    expect(found!.scale).toEqual(scale);
  });

  it('should update WorldMap scale', () => {
    const created = repo.create(createWorldMapInput(PROJECT_ID));
    expect(created.scale).toBeNull();

    const newScale: MapScale = { metersPerUnit: 0.3048, unit: 'FOOT', label: '1 ft = 1 unit' };
    const updated = repo.update(created.id, { scale: newScale });
    expect(updated.scale).toEqual(newScale);
  });

  it('should clear WorldMap scale (set to null)', () => {
    const scale: MapScale = { metersPerUnit: 1.0, unit: 'METER', label: null };
    const created = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
    expect(created.scale).not.toBeNull();

    const updated = repo.update(created.id, { scale: null });
    expect(updated.scale).toBeNull();
  });

  it('should preserve scale when updating other fields', () => {
    const scale: MapScale = { metersPerUnit: 0.9144, unit: 'YARD', label: '1 yd = 1 unit' };
    const created = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
    const updated = repo.update(created.id, { name: 'Updated Name' });
    expect(updated.scale).toEqual(scale);
    expect(updated.name).toBe('Updated Name');
  });

  it('should handle CUSTOM unit scale', () => {
    const scale: MapScale = { metersPerUnit: 2.5, unit: 'CUSTOM', label: 'Custom unit' };
    const created = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
    expect(created.scale).toEqual(scale);
    expect(created.scale!.metersPerUnit).toBe(2.5);
    expect(created.scale!.unit).toBe('CUSTOM');
  });
});

describe('M08-B04: WorldMapScaleService', () => {
  let db: BetterSqlite3Database;
  let scaleService: WorldMapScaleService;
  let repo: WorldMapRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    insertProject(db, PROJECT_ID, 'Test Project B04');
    insertProject(db, PROJECT_ID_2, 'Test Project B04-2');
    scaleService = new WorldMapScaleService(db as any);
    repo = new WorldMapRepository(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ---- calibrateScale ----

  describe('calibrateScale', () => {
    it('should calibrate scale from two reference points', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(wm.scale).toBeNull();

      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 100,
        unit: 'METER',
      };

      const result = scaleService.calibrateScale(wm.id, PROJECT_ID, input);
      expect(result.scale.metersPerUnit).toBeCloseTo(1.0, 10);
      expect(result.scale.unit).toBe('METER');
      expect(result.logicalDistance).toBe(100);
      expect(result.actualDistanceMeters).toBe(100);
    });

    it('should calibrate with KILOMETER unit', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));

      // 100 logical units = 1 km actual distance → metersPerUnit = 1000/100 = 10
      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 1,
        unit: 'KILOMETER',
      };

      const result = scaleService.calibrateScale(wm.id, PROJECT_ID, input);
      expect(result.scale.metersPerUnit).toBeCloseTo(10.0, 10);
      expect(result.scale.unit).toBe('KILOMETER');
      expect(result.actualDistanceMeters).toBe(1000);
    });

    it('should calibrate with FOOT unit', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));

      // 100 logical units = 328.084 feet actual → metersPerUnit = (328.084 * 0.3048) / 100
      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 328.084,
        unit: 'FOOT',
      };

      const result = scaleService.calibrateScale(wm.id, PROJECT_ID, input);
      expect(result.scale.metersPerUnit).toBeCloseTo(1.0, 2); // ~1 meter per logical unit
      expect(result.scale.unit).toBe('FOOT');
    });

    it('should calibrate with diagonal distance', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));

      // Diagonal: sqrt(3² + 4²) = 5 logical units = 5 meters
      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 3, y: 4 },
        actualDistance: 5,
        unit: 'METER',
      };

      const result = scaleService.calibrateScale(wm.id, PROJECT_ID, input);
      expect(result.scale.metersPerUnit).toBeCloseTo(1.0, 10);
      expect(result.logicalDistance).toBeCloseTo(5.0, 10);
    });

    it('should persist calibrated scale in WorldMap', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));

      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 50, y: 0 },
        actualDistance: 100,
        unit: 'METER',
      };

      scaleService.calibrateScale(wm.id, PROJECT_ID, input);

      const found = repo.findByIdAndProject(wm.id, PROJECT_ID);
      expect(found!.scale).not.toBeNull();
      expect(found!.scale!.metersPerUnit).toBeCloseTo(2.0, 10);
    });

    it('should throw WORLD_MAP_NOT_FOUND for non-existent WorldMap', () => {
      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 100,
        unit: 'METER',
      };

      expect(() => scaleService.calibrateScale('nonexistent', PROJECT_ID, input)).toThrow(
        HairuiboError,
      );
      try {
        scaleService.calibrateScale('nonexistent', PROJECT_ID, input);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND);
      }
    });

    it('should throw CALIBRATION_INPUT_INVALID for same point', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));

      const input: CalibrationInput = {
        pointA: { x: 5, y: 5 },
        pointB: { x: 5, y: 5 },
        actualDistance: 100,
        unit: 'METER',
      };

      expect(() => scaleService.calibrateScale(wm.id, PROJECT_ID, input)).toThrow(HairuiboError);
      try {
        scaleService.calibrateScale(wm.id, PROJECT_ID, input);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.CALIBRATION_INPUT_INVALID);
      }
    });

    it('should throw CALIBRATION_INPUT_INVALID for negative actualDistance', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));

      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: -10,
        unit: 'METER',
      };

      expect(() => scaleService.calibrateScale(wm.id, PROJECT_ID, input)).toThrow(HairuiboError);
    });

    it('should throw CALIBRATION_INPUT_INVALID for zero actualDistance', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));

      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 0,
        unit: 'METER',
      };

      expect(() => scaleService.calibrateScale(wm.id, PROJECT_ID, input)).toThrow(HairuiboError);
    });

    it('should reject CUSTOM unit calibration', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));

      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 100,
        unit: 'CUSTOM',
      };

      expect(() => scaleService.calibrateScale(wm.id, PROJECT_ID, input)).toThrow(HairuiboError);
      try {
        scaleService.calibrateScale(wm.id, PROJECT_ID, input);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.CALIBRATION_INPUT_INVALID);
      }
    });
  });

  // ---- updateScale ----

  describe('updateScale', () => {
    it('should set scale directly', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      const scale: MapScale = { metersPerUnit: 2.0, unit: 'METER', label: '2m per unit' };
      const updated = scaleService.updateScale(wm.id, PROJECT_ID, scale);
      expect(updated.scale).toEqual(scale);
    });

    it('should clear scale (set to null)', () => {
      const scale: MapScale = { metersPerUnit: 1.0, unit: 'METER', label: null };
      const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
      const updated = scaleService.updateScale(wm.id, PROJECT_ID, null);
      expect(updated.scale).toBeNull();
    });

    it('should throw WORLD_MAP_SCALE_INVALID for invalid scale', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      const invalidScale = { metersPerUnit: -1, unit: 'METER', label: null } as MapScale;

      expect(() => scaleService.updateScale(wm.id, PROJECT_ID, invalidScale)).toThrow(
        HairuiboError,
      );
      try {
        scaleService.updateScale(wm.id, PROJECT_ID, invalidScale);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_SCALE_INVALID);
      }
    });

    it('should throw WORLD_MAP_NOT_FOUND for non-existent WorldMap', () => {
      const scale: MapScale = { metersPerUnit: 1.0, unit: 'METER', label: null };
      expect(() => scaleService.updateScale('nonexistent', PROJECT_ID, scale)).toThrow(
        HairuiboError,
      );
    });
  });

  // ---- getScale ----

  describe('getScale', () => {
    it('should return null for uncalibrated WorldMap', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(scaleService.getScale(wm.id, PROJECT_ID)).toBeNull();
    });

    it('should return the scale for calibrated WorldMap', () => {
      const scale: MapScale = { metersPerUnit: 1000.0, unit: 'KILOMETER', label: '1 km = 1 unit' };
      const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
      expect(scaleService.getScale(wm.id, PROJECT_ID)).toEqual(scale);
    });

    it('should throw WORLD_MAP_NOT_FOUND for non-existent WorldMap', () => {
      expect(() => scaleService.getScale('nonexistent', PROJECT_ID)).toThrow(HairuiboError);
    });
  });

  // ---- clearScale ----

  describe('clearScale', () => {
    it('should remove calibration from WorldMap', () => {
      const scale: MapScale = { metersPerUnit: 1.0, unit: 'METER', label: null };
      const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
      expect(wm.scale).not.toBeNull();

      scaleService.clearScale(wm.id, PROJECT_ID);
      expect(scaleService.getScale(wm.id, PROJECT_ID)).toBeNull();
    });

    it('should be idempotent (clearing already-uncalibrated map)', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(wm.scale).toBeNull();

      // Should not throw
      scaleService.clearScale(wm.id, PROJECT_ID);
      expect(scaleService.getScale(wm.id, PROJECT_ID)).toBeNull();
    });
  });

  // ---- Unit Conversion ----

  describe('convertToMeters', () => {
    it('should convert METER to meters (identity)', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(scaleService.convertToMeters(wm.id, PROJECT_ID, 5, 'METER')).toBe(5);
    });

    it('should convert KILOMETER to meters', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(scaleService.convertToMeters(wm.id, PROJECT_ID, 2, 'KILOMETER')).toBe(2000);
    });

    it('should convert FOOT to meters', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(scaleService.convertToMeters(wm.id, PROJECT_ID, 1, 'FOOT')).toBeCloseTo(0.3048, 10);
    });

    it('should convert CUSTOM unit using WorldMap scale', () => {
      const scale: MapScale = { metersPerUnit: 2.5, unit: 'CUSTOM', label: null };
      const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
      expect(scaleService.convertToMeters(wm.id, PROJECT_ID, 4, 'CUSTOM')).toBe(10);
    });

    it('should throw UNIT_CONVERSION_INVALID for CUSTOM without scale', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(() => scaleService.convertToMeters(wm.id, PROJECT_ID, 5, 'CUSTOM')).toThrow(
        HairuiboError,
      );
      try {
        scaleService.convertToMeters(wm.id, PROJECT_ID, 5, 'CUSTOM');
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.UNIT_CONVERSION_INVALID);
      }
    });
  });

  describe('convertFromMeters', () => {
    it('should convert meters to KILOMETER', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(scaleService.convertFromMeters(wm.id, PROJECT_ID, 2000, 'KILOMETER')).toBe(2);
    });

    it('should convert meters to CUSTOM unit using WorldMap scale', () => {
      const scale: MapScale = { metersPerUnit: 2.5, unit: 'CUSTOM', label: null };
      const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
      expect(scaleService.convertFromMeters(wm.id, PROJECT_ID, 10, 'CUSTOM')).toBe(4);
    });
  });

  describe('convertBetweenUnits', () => {
    it('should convert KILOMETER to METER', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(scaleService.convertBetweenUnits(wm.id, PROJECT_ID, 1, 'KILOMETER', 'METER')).toBe(
        1000,
      );
    });

    it('should convert METER to FOOT', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      const result = scaleService.convertBetweenUnits(wm.id, PROJECT_ID, 1, 'METER', 'FOOT');
      expect(result).toBeCloseTo(1 / 0.3048, 6);
    });

    it('should convert CUSTOM to METER using WorldMap scale', () => {
      const scale: MapScale = { metersPerUnit: 2.5, unit: 'CUSTOM', label: null };
      const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale }));
      expect(scaleService.convertBetweenUnits(wm.id, PROJECT_ID, 4, 'CUSTOM', 'METER')).toBe(10);
    });
  });

  // ---- Cross-project guard ----

  describe('cross-project guard', () => {
    it('should deny calibrateScale from wrong project', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      const input: CalibrationInput = {
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 100,
        unit: 'METER',
      };

      expect(() => scaleService.calibrateScale(wm.id, PROJECT_ID_2, input)).toThrow(HairuiboError);
    });

    it('should deny getScale from wrong project', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(() => scaleService.getScale(wm.id, PROJECT_ID_2)).toThrow(HairuiboError);
    });
  });
});

describe('M08-B04: world-map-core pure functions', () => {
  // ---- logicalDistance2D ----

  describe('logicalDistance2D', () => {
    it('should compute horizontal distance', () => {
      expect(logicalDistance2D({ x: 0, y: 0 }, { x: 3, y: 0 })).toBe(3);
    });

    it('should compute vertical distance', () => {
      expect(logicalDistance2D({ x: 0, y: 0 }, { x: 0, y: 4 })).toBe(4);
    });

    it('should compute diagonal distance (3-4-5 triangle)', () => {
      expect(logicalDistance2D({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    });

    it('should return 0 for same point', () => {
      expect(logicalDistance2D({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
    });

    it('should ignore z coordinate', () => {
      expect(logicalDistance2D({ x: 0, y: 0, z: 100 }, { x: 3, y: 4, z: 200 })).toBe(5);
    });
  });

  // ---- calibrateScale (pure) ----

  describe('calibrateScale (pure)', () => {
    it('should compute metersPerUnit = 1 for 1:1 METER calibration', () => {
      const result = calibrateScale({
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 100,
        unit: 'METER',
      });
      expect(result.scale.metersPerUnit).toBeCloseTo(1.0, 10);
      expect(result.logicalDistance).toBe(100);
      expect(result.actualDistanceMeters).toBe(100);
    });

    it('should compute correct metersPerUnit for KILOMETER', () => {
      const result = calibrateScale({
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 1,
        unit: 'KILOMETER',
      });
      expect(result.scale.metersPerUnit).toBeCloseTo(10.0, 10);
      expect(result.actualDistanceMeters).toBe(1000);
    });

    it('should throw for same point', () => {
      expect(() =>
        calibrateScale({
          pointA: { x: 5, y: 5 },
          pointB: { x: 5, y: 5 },
          actualDistance: 100,
          unit: 'METER',
        }),
      ).toThrow(/same point/);
    });

    it('should throw for negative actualDistance', () => {
      expect(() =>
        calibrateScale({
          pointA: { x: 0, y: 0 },
          pointB: { x: 100, y: 0 },
          actualDistance: -10,
          unit: 'METER',
        }),
      ).toThrow(/positive/);
    });

    it('should throw for zero actualDistance', () => {
      expect(() =>
        calibrateScale({
          pointA: { x: 0, y: 0 },
          pointB: { x: 100, y: 0 },
          actualDistance: 0,
          unit: 'METER',
        }),
      ).toThrow(/positive/);
    });

    it('should use label from input', () => {
      const result = calibrateScale({
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 100,
        unit: 'METER',
        label: 'Test calibration',
      });
      expect(result.scale.label).toBe('Test calibration');
    });

    it('should set label to null when not provided', () => {
      const result = calibrateScale({
        pointA: { x: 0, y: 0 },
        pointB: { x: 100, y: 0 },
        actualDistance: 100,
        unit: 'METER',
      });
      expect(result.scale.label).toBeNull();
    });

    it('should reject CUSTOM unit calibration', () => {
      expect(() =>
        calibrateScale({
          pointA: { x: 0, y: 0 },
          pointB: { x: 100, y: 0 },
          actualDistance: 100,
          unit: 'CUSTOM',
        }),
      ).toThrow(/CUSTOM unit cannot be calibrated/);
    });
  });

  // ---- Unit conversion (pure) ----

  describe('convertToMeters (pure)', () => {
    it('should convert METER (identity)', () => {
      expect(convertToMeters(5, 'METER')).toBe(5);
    });

    it('should convert KILOMETER', () => {
      expect(convertToMeters(2, 'KILOMETER')).toBe(2000);
    });

    it('should convert FOOT', () => {
      expect(convertToMeters(1, 'FOOT')).toBeCloseTo(0.3048, 10);
    });

    it('should convert YARD', () => {
      expect(convertToMeters(1, 'YARD')).toBeCloseTo(0.9144, 10);
    });

    it('should convert MILE', () => {
      expect(convertToMeters(1, 'MILE')).toBeCloseTo(1609.344, 10);
    });

    it('should convert CUSTOM using scale', () => {
      const scale: MapScale = { metersPerUnit: 2.5, unit: 'CUSTOM', label: null };
      expect(convertToMeters(4, 'CUSTOM', scale)).toBe(10);
    });

    it('should reject CUSTOM without explicit scale', () => {
      expect(() => convertToMeters(5, 'CUSTOM')).toThrow(/explicit scale/);
    });
  });

  describe('convertFromMeters (pure)', () => {
    it('should convert meters to KILOMETER', () => {
      expect(convertFromMeters(2000, 'KILOMETER')).toBe(2);
    });

    it('should convert meters to FOOT', () => {
      expect(convertFromMeters(0.3048, 'FOOT')).toBeCloseTo(1, 10);
    });

    it('should convert meters to CUSTOM using scale', () => {
      const scale: MapScale = { metersPerUnit: 2.5, unit: 'CUSTOM', label: null };
      expect(convertFromMeters(10, 'CUSTOM', scale)).toBe(4);
    });

    it('should reject CUSTOM without explicit scale', () => {
      expect(() => convertFromMeters(5, 'CUSTOM')).toThrow(/explicit scale/);
    });
  });

  describe('convertBetweenUnits (pure)', () => {
    it('should convert KILOMETER to METER', () => {
      expect(convertBetweenUnits(1, 'KILOMETER', 'METER')).toBe(1000);
    });

    it('should convert MILE to KILOMETER', () => {
      const result = convertBetweenUnits(1, 'MILE', 'KILOMETER');
      expect(result).toBeCloseTo(1.609344, 5);
    });

    it('should be identity for same unit', () => {
      expect(convertBetweenUnits(42, 'METER', 'METER')).toBe(42);
    });

    it('should convert CUSTOM to METER using scale', () => {
      const scale: MapScale = { metersPerUnit: 2.5, unit: 'CUSTOM', label: null };
      expect(convertBetweenUnits(4, 'CUSTOM', 'METER', scale)).toBe(10);
    });

    it('should reject CUSTOM without explicit scale', () => {
      expect(() => convertBetweenUnits(5, 'CUSTOM', 'METER')).toThrow(/explicit scale/);
      expect(() => convertBetweenUnits(5, 'METER', 'CUSTOM')).toThrow(/explicit scale/);
    });
  });
});

describe('M08-B04: WorldMapService backward compatibility', () => {
  let db: BetterSqlite3Database;
  let worldMapService: WorldMapService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    insertProject(db, PROJECT_ID, 'Test Project B04');
    worldMapService = new WorldMapService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  it('should create WorldMap without scale (backward compatible)', () => {
    const wm = worldMapService.createWorldMap(createWorldMapInput(PROJECT_ID));
    expect(wm.scale).toBeNull();
  });

  it('should create WorldMap with scale', () => {
    const scale: MapScale = { metersPerUnit: 1.0, unit: 'METER', label: '1:1' };
    const wm = worldMapService.createWorldMap(createWorldMapInput(PROJECT_ID, { scale }));
    expect(wm.scale).toEqual(scale);
  });

  it('should update WorldMap with scale via WorldMapService', () => {
    const wm = worldMapService.createWorldMap(createWorldMapInput(PROJECT_ID));
    const scale: MapScale = { metersPerUnit: 1000.0, unit: 'KILOMETER', label: null };
    const updated = worldMapService.updateWorldMap(wm.id, PROJECT_ID, { scale });
    expect(updated.scale).toEqual(scale);
  });
});

// ---- Transaction/Rollback Audit ----

describe('M08-B04: Transaction/Rollback', () => {
  let db: BetterSqlite3Database;
  let scaleService: WorldMapScaleService;
  let repo: WorldMapRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    insertProject(db, PROJECT_ID, 'Test Project B04');
    scaleService = new WorldMapScaleService(db as any);
    repo = new WorldMapRepository(db as any);
  });

  afterEach(() => {
    db.close();
  });

  it('calibrateScale: successful commit persists scale', () => {
    const wm = repo.create(createWorldMapInput(PROJECT_ID));
    expect(wm.scale).toBeNull();

    const input: CalibrationInput = {
      pointA: { x: 0, y: 0 },
      pointB: { x: 100, y: 0 },
      actualDistance: 100,
      unit: 'METER',
    };

    const result = scaleService.calibrateScale(wm.id, PROJECT_ID, input);
    expect(result.scale.metersPerUnit).toBeCloseTo(1.0, 10);

    // Verify scale is persisted after successful commit
    const found = repo.findByIdAndProject(wm.id, PROJECT_ID);
    expect(found!.scale).not.toBeNull();
    expect(found!.scale!.metersPerUnit).toBeCloseTo(1.0, 10);
  });

  it('calibrateScale: failed update rollback retains old scale', () => {
    // Set up a WorldMap with an existing scale
    const oldScale: MapScale = { metersPerUnit: 5.0, unit: 'METER', label: 'old scale' };
    const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale: oldScale }));
    expect(repo.findByIdAndProject(wm.id, PROJECT_ID)!.scale).toEqual(oldScale);

    // Simulate a failed multi-step operation: calibrate succeeds but a subsequent
    // operation fails — the transaction should roll back the scale update.
    // We test this by using repo.transaction directly with a throw after update.
    const input: CalibrationInput = {
      pointA: { x: 0, y: 0 },
      pointB: { x: 50, y: 0 },
      actualDistance: 100,
      unit: 'METER',
    };

    // Compute what the new scale would be
    const newScaleResult = calibrateScale(input);
    expect(newScaleResult.scale.metersPerUnit).toBeCloseTo(2.0, 10);

    // Attempt a transaction that updates scale then throws
    expect(() => {
      repo.transaction(() => {
        repo.update(wm.id, { scale: newScaleResult.scale });
        // Simulate a subsequent failure
        throw new Error('Simulated failure after scale update');
      });
    }).toThrow('Simulated failure after scale update');

    // Old scale should be retained after rollback
    const found = repo.findByIdAndProject(wm.id, PROJECT_ID);
    expect(found!.scale).toEqual(oldScale);
  });

  it('calibrateScale: old scale retained after validation failure', () => {
    const oldScale: MapScale = { metersPerUnit: 3.0, unit: 'KILOMETER', label: 'existing' };
    const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale: oldScale }));

    // Attempt calibration with invalid input (same point)
    const input: CalibrationInput = {
      pointA: { x: 5, y: 5 },
      pointB: { x: 5, y: 5 },
      actualDistance: 100,
      unit: 'METER',
    };

    expect(() => scaleService.calibrateScale(wm.id, PROJECT_ID, input)).toThrow(HairuiboError);

    // Old scale should be retained — no update was attempted
    const found = repo.findByIdAndProject(wm.id, PROJECT_ID);
    expect(found!.scale).toEqual(oldScale);
  });

  it('updateScale: single-statement atomic update persists correctly', () => {
    const wm = repo.create(createWorldMapInput(PROJECT_ID));
    expect(wm.scale).toBeNull();

    const scale: MapScale = { metersPerUnit: 2.0, unit: 'METER', label: 'direct update' };
    const updated = scaleService.updateScale(wm.id, PROJECT_ID, scale);
    expect(updated.scale).toEqual(scale);

    // Verify persistence
    const found = repo.findByIdAndProject(wm.id, PROJECT_ID);
    expect(found!.scale).toEqual(scale);
  });

  it('clearScale: sets scale to null (uncalibrated state)', () => {
    const scale: MapScale = { metersPerUnit: 1.0, unit: 'METER', label: 'will be cleared' };
    const wm = repo.create(createWorldMapInput(PROJECT_ID, { scale }));

    scaleService.clearScale(wm.id, PROJECT_ID);

    const found = repo.findByIdAndProject(wm.id, PROJECT_ID);
    expect(found!.scale).toBeNull();

    // Verify SQL-level: scale_json column should be NULL, not JSON "null"
    const row = db.prepare('SELECT scale_json FROM t_world_map WHERE id = ?').get(wm.id) as {
      scale_json: string | null;
    };
    expect(row.scale_json).toBeNull();
  });
});

describe('M08-B04: createMapScaleFromUnit (pure)', () => {
  it('should reject CUSTOM unit — no built-in conversion factor', () => {
    expect(() => createMapScaleFromUnit('CUSTOM')).toThrow(
      /CUSTOM has no built-in conversion factor/,
    );
  });

  it('should create METER scale with metersPerUnit=1.0', () => {
    const scale = createMapScaleFromUnit('METER');
    expect(scale.metersPerUnit).toBe(1.0);
    expect(scale.unit).toBe('METER');
    expect(scale.label).toBeNull();
  });

  it('should create KILOMETER scale with metersPerUnit=1000.0', () => {
    const scale = createMapScaleFromUnit('KILOMETER');
    expect(scale.metersPerUnit).toBe(1000.0);
    expect(scale.unit).toBe('KILOMETER');
  });

  it('should create FOOT scale with correct metersPerUnit', () => {
    const scale = createMapScaleFromUnit('FOOT');
    expect(scale.metersPerUnit).toBeCloseTo(0.3048, 10);
    expect(scale.unit).toBe('FOOT');
  });

  it('should create YARD scale with correct metersPerUnit', () => {
    const scale = createMapScaleFromUnit('YARD');
    expect(scale.metersPerUnit).toBeCloseTo(0.9144, 10);
    expect(scale.unit).toBe('YARD');
  });

  it('should create MILE scale with correct metersPerUnit', () => {
    const scale = createMapScaleFromUnit('MILE');
    expect(scale.metersPerUnit).toBeCloseTo(1609.344, 10);
    expect(scale.unit).toBe('MILE');
  });

  it('should accept optional label', () => {
    const scale = createMapScaleFromUnit('METER', '1:1 scale');
    expect(scale.label).toBe('1:1 scale');
  });
});
