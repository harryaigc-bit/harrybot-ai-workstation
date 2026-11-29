/**
 * WorldMap Scale Service — M08-B04 Coordinate/Scale
 *
 * Business logic layer for WorldMap scale/calibration operations.
 * Provides:
 * - calibrateScale: compute MapScale from two reference points
 * - updateScale: set/clear a WorldMap's scale (transactional)
 * - getScale: retrieve a WorldMap's current MapScale
 * - clearScale: remove calibration from a WorldMap
 * - convertToMeters / convertFromMeters / convertBetweenUnits: unit conversion
 *
 * All methods require projectId for FK safety, consistent with WorldMapService.
 *
 * BOUNDARY: LOGICAL_2D only. No 3D calibration. No GIS projection.
 */

import type Database from 'better-sqlite3';
import type {
  MapScale,
  MapUnit,
  CalibrationInput,
  CalibrationResult,
} from '@hairuibo/shared-types';
import { validateCalibrationInput, validateMapScale } from '@hairuibo/shared-types';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  calibrateScale as computeCalibration,
  convertToMeters as convertToMetersPure,
  convertFromMeters as convertFromMetersPure,
  convertBetweenUnits as convertBetweenUnitsPure,
} from '@hairuibo/world-map-core';
import { WorldMapRepository, type WorldMapRow } from '../repositories/world-map-repository';

/**
 * WorldMap Scale Service
 *
 * Provides scale/calibration operations for WorldMap entities.
 * Uses WorldMapRepository for data access and world-map-core for pure computation.
 */
export class WorldMapScaleService {
  private readonly repo: WorldMapRepository;

  constructor(db: Database.Database) {
    this.repo = new WorldMapRepository(db);
  }

  // ---- Calibration ----

  /**
   * Calibrate a WorldMap's scale from two reference points.
   *
   * Validates the CalibrationInput, computes the MapScale, and updates
   * the WorldMap's scale_json in a single transaction.
   *
   * @returns CalibrationResult with the computed scale and diagnostic values
   * @throws HairuiboError if WorldMap not found, validation fails, or computation fails
   */
  calibrateScale(
    worldMapId: string,
    projectId: string,
    input: CalibrationInput,
  ): CalibrationResult {
    // Verify WorldMap exists and belongs to project
    const worldMap = this.repo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }

    // Validate CalibrationInput
    const validationResult = validateCalibrationInput(input);
    if (!validationResult.valid) {
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.CALIBRATION_INPUT_INVALID,
        `Invalid CalibrationInput: ${messages}`,
        { errors: validationResult.errors },
      );
    }

    // Compute calibration
    let result: CalibrationResult;
    try {
      result = computeCalibration(input);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Calibration computation failed';
      throw new HairuiboError(WORLD_MAP_ERROR_CODES.CALIBRATION_INPUT_INVALID, message, {
        worldMapId,
        projectId,
      });
    }

    // Update WorldMap scale in a transaction
    this.repo.transaction(() => {
      this.repo.update(worldMapId, { scale: result.scale });
    });

    return result;
  }

  // ---- Scale CRUD ----

  /**
   * Update a WorldMap's scale directly (without calibration).
   * Use this for setting a known scale or clearing calibration (scale = null).
   *
   * @throws HairuiboError if WorldMap not found or scale validation fails
   */
  updateScale(worldMapId: string, projectId: string, scale: MapScale | null): WorldMapRow {
    const worldMap = this.repo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }

    // Validate scale if not null
    if (scale !== null) {
      const validationResult = validateMapScale(scale);
      if (!validationResult.valid) {
        const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_SCALE_INVALID,
          `Invalid MapScale: ${messages}`,
          { errors: validationResult.errors },
        );
      }
    }

    return this.repo.update(worldMapId, { scale });
  }

  /**
   * Get a WorldMap's current scale.
   *
   * @returns The MapScale, or null if the WorldMap is uncalibrated
   * @throws HairuiboError if WorldMap not found
   */
  getScale(worldMapId: string, projectId: string): MapScale | null {
    const worldMap = this.repo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    return worldMap.scale;
  }

  /**
   * Clear a WorldMap's calibration (set scale to null).
   *
   * @throws HairuiboError if WorldMap not found
   */
  clearScale(worldMapId: string, projectId: string): void {
    const worldMap = this.repo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    this.repo.update(worldMapId, { scale: null });
  }

  // ---- Unit Conversion ----

  /**
   * Convert a distance value from a given MapUnit to meters.
   * For CUSTOM units, uses the WorldMap's scale.metersPerUnit.
   *
   * @throws HairuiboError if WorldMap not found or has no scale for CUSTOM unit
   */
  convertToMeters(worldMapId: string, projectId: string, value: number, unit: MapUnit): number {
    const scale = this.getScale(worldMapId, projectId);
    if (unit === 'CUSTOM' && scale === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.UNIT_CONVERSION_INVALID,
        'Cannot convert CUSTOM unit without a calibrated WorldMap scale',
        { worldMapId, unit },
      );
    }
    return convertToMetersPure(value, unit, scale);
  }

  /**
   * Convert a distance value from meters to a given MapUnit.
   * For CUSTOM units, uses the WorldMap's scale.metersPerUnit.
   *
   * @throws HairuiboError if WorldMap not found or has no scale for CUSTOM unit
   */
  convertFromMeters(worldMapId: string, projectId: string, value: number, unit: MapUnit): number {
    const scale = this.getScale(worldMapId, projectId);
    if (unit === 'CUSTOM' && scale === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.UNIT_CONVERSION_INVALID,
        'Cannot convert to CUSTOM unit without a calibrated WorldMap scale',
        { worldMapId, unit },
      );
    }
    return convertFromMetersPure(value, unit, scale);
  }

  /**
   * Convert a distance value from one MapUnit to another.
   * For CUSTOM units, uses the WorldMap's scale.metersPerUnit.
   *
   * @throws HairuiboError if WorldMap not found or has no scale for CUSTOM unit
   */
  convertBetweenUnits(
    worldMapId: string,
    projectId: string,
    value: number,
    fromUnit: MapUnit,
    toUnit: MapUnit,
  ): number {
    const scale = this.getScale(worldMapId, projectId);
    if ((fromUnit === 'CUSTOM' || toUnit === 'CUSTOM') && scale === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.UNIT_CONVERSION_INVALID,
        'Cannot convert CUSTOM unit without a calibrated WorldMap scale',
        { worldMapId, fromUnit, toUnit },
      );
    }
    return convertBetweenUnitsPure(value, fromUnit, toUnit, scale);
  }
}
