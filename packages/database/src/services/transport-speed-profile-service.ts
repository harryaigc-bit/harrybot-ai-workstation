/**
 * Transport Speed Profile Service — M08-B12
 *
 * Project-scoped transport speeds (meters per second).
 *
 * - The Project's explicit speed wins; otherwise the centrally defined
 *   configurable default (world-map-core); CUSTOM has no default and requires
 *   an explicit Project speed (TRANSPORT_SPEED_NOT_SET).
 * - Speeds are validated: finite, > 0, unit = meters per second.
 * - Different Projects keep independent profiles. Nothing here touches the
 *   Global database and nothing here is WorldMap export data.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  TRANSPORT_MODES,
  validateSetTransportSpeedInput,
  type EffectiveTransportSpeed,
  type SetTransportSpeedInput,
  type TransportMode,
  type TransportSpeedProfileEntry,
  type TransportSpeedTable,
} from '@hairuibo/shared-types';
import { resolveTransportSpeed } from '@hairuibo/world-map-core';
import { TransportSpeedProfileRepository } from '../repositories/transport-speed-profile-repository';

export class TransportSpeedProfileService {
  private readonly db: Database.Database;
  private readonly repo: TransportSpeedProfileRepository;

  constructor(db: Database.Database) {
    this.db = db;
    this.repo = new TransportSpeedProfileRepository(db);
  }

  private requireProject(projectId: string): void {
    const row = this.db.prepare('SELECT 1 FROM t_project WHERE id = ?').get(projectId);
    if (row === undefined) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TRANSPORT_PROJECT_NOT_FOUND,
        `Project not found: ${projectId}`,
        { projectId },
      );
    }
  }

  private requireMode(mode: string): void {
    if (!(TRANSPORT_MODES as readonly string[]).includes(mode)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TRANSPORT_MODE_INVALID,
        `Unknown transport mode: ${mode}`,
        { mode },
      );
    }
  }

  /** Set (create or replace) a Project's speed for a transport mode. */
  setSpeed(input: SetTransportSpeedInput): TransportSpeedProfileEntry {
    const validation = validateSetTransportSpeedInput(input);
    if (!validation.valid) {
      const first = validation.errors[0];
      const code =
        first?.field === 'transportMode'
          ? WORLD_MAP_ERROR_CODES.TRANSPORT_MODE_INVALID
          : WORLD_MAP_ERROR_CODES.TRANSPORT_SPEED_INVALID;
      throw new HairuiboError(
        code,
        `Invalid transport speed: ${validation.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}`,
        { errors: validation.errors },
      );
    }
    this.requireProject(input.projectId);
    return this.repo.upsert({
      projectId: input.projectId,
      transportMode: input.transportMode,
      speedMetersPerSecond: input.speedMetersPerSecond,
      label: input.label ?? null,
    });
  }

  /** Remove a Project's override so the mode falls back to the default (CUSTOM becomes unset). */
  resetSpeed(projectId: string, mode: TransportMode): boolean {
    this.requireMode(mode);
    this.requireProject(projectId);
    return this.repo.deleteByProjectAndMode(projectId, mode);
  }

  /** The speed to use for a mode in a Project. Throws TRANSPORT_SPEED_NOT_SET for unset CUSTOM. */
  getEffectiveSpeed(projectId: string, mode: TransportMode): EffectiveTransportSpeed {
    this.requireMode(mode);
    this.requireProject(projectId);
    const entry = this.repo.findByProjectAndMode(projectId, mode);
    const resolved = resolveTransportSpeed(mode, entry?.speedMetersPerSecond ?? null);
    if (resolved === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TRANSPORT_SPEED_NOT_SET,
        `Transport mode ${mode} has no default; set a Project speed first`,
        { projectId, mode },
      );
    }
    return {
      transportMode: mode,
      speedMetersPerSecond: resolved.speedMetersPerSecond,
      source: resolved.source,
      entryId: entry?.id ?? null,
      label: entry?.label ?? null,
    };
  }

  /** Explicit Project entries only (no defaults). */
  listEntries(projectId: string): TransportSpeedProfileEntry[] {
    this.requireProject(projectId);
    return this.repo.findByProjectId(projectId);
  }

  /** Full table for a Project: one row per built-in mode with its effective speed. */
  getSpeedTable(projectId: string): TransportSpeedTable {
    this.requireProject(projectId);
    const entries = TRANSPORT_MODES.map((mode) => {
      const entry = this.repo.findByProjectAndMode(projectId, mode);
      const resolved = resolveTransportSpeed(mode, entry?.speedMetersPerSecond ?? null);
      return {
        transportMode: mode,
        effective:
          resolved === null
            ? null
            : {
                transportMode: mode,
                speedMetersPerSecond: resolved.speedMetersPerSecond,
                source: resolved.source,
                entryId: entry?.id ?? null,
                label: entry?.label ?? null,
              },
      };
    });
    return { projectId, entries };
  }
}
