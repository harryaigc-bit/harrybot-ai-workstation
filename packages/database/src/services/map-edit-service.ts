/**
 * Map Edit Service — M08-B13
 *
 * Facade over the runtime MapEditSessionRegistry and the command factory for
 * one Project database. Everything it persists goes through the Services
 * (atomic transactions); sessions themselves hold only runtime state.
 *
 * - A session can only be opened for a WorldMap that exists in the Project
 *   (cross-project / unknown map → WORLD_MAP_* error, no session is created).
 * - Undo/redo state is per (Project, WorldMap) and never persisted.
 * - NO Map Version History and NO Route Version History: this service has no
 *   table of its own.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { MapEditPreview, MapEditScope, MapEditSessionState } from '@hairuibo/shared-types';
import {
  MapEditSession,
  MapEditSessionRegistry,
  type MapEditCommand,
} from '@hairuibo/world-map-core';
import { WorldMapRepository } from '../repositories/world-map-repository';
import { MapEditCommandFactory } from './map-edit-commands';

export class MapEditService {
  private readonly db: Database.Database;
  private readonly registry: MapEditSessionRegistry;
  private readonly worldMaps: WorldMapRepository;

  constructor(
    db: Database.Database,
    registry: MapEditSessionRegistry = new MapEditSessionRegistry(),
  ) {
    this.db = db;
    this.registry = registry;
    this.worldMaps = new WorldMapRepository(db);
  }

  private requireMap(scope: MapEditScope): void {
    const map = this.worldMaps.findById(scope.worldMapId);
    if (map === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${scope.worldMapId}`,
        { scope },
      );
    }
    if (map.projectId !== scope.projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
        `WorldMap ${scope.worldMapId} does not belong to project ${scope.projectId}`,
        { scope },
      );
    }
  }

  /** The live session for a scope (created on first use). */
  session(scope: MapEditScope): MapEditSession {
    this.requireMap(scope);
    return this.registry.getOrCreate(scope);
  }

  /** Command builders bound to a scope. */
  commands(scope: MapEditScope): MapEditCommandFactory {
    this.requireMap(scope);
    return new MapEditCommandFactory(this.db, scope);
  }

  state(scope: MapEditScope): MapEditSessionState {
    return this.session(scope).state();
  }

  /**
   * Read-only state: a map WITHOUT a session reports the idle state and does not create
   * one, so merely looking at a map (or releasing it) never leaves a session behind.
   */
  peekState(scope: MapEditScope): MapEditSessionState {
    this.requireMap(scope);
    return (this.registry.get(scope) ?? new MapEditSession(scope)).state();
  }

  commit<T>(scope: MapEditScope, command: MapEditCommand<T>): T {
    return this.session(scope).commit(command);
  }

  /** Undo one step. A map without a session has nothing to undo (and gets no session). */
  undo(scope: MapEditScope): boolean {
    this.requireMap(scope);
    return this.registry.get(scope)?.undo() ?? false;
  }

  /** Redo one step. A map without a session has nothing to redo (and gets no session). */
  redo(scope: MapEditScope): boolean {
    this.requireMap(scope);
    return this.registry.get(scope)?.redo() ?? false;
  }

  beginPreview(scope: MapEditScope, preview: MapEditPreview): void {
    this.session(scope).beginPreview(preview);
  }

  updatePreview(scope: MapEditScope, payload: unknown): void {
    this.session(scope).updatePreview(payload);
  }

  cancelPreview(scope: MapEditScope): void {
    this.session(scope).cancelPreview();
  }

  /** End the session for one map (map switched/closed). */
  reset(scope: MapEditScope): void {
    this.registry.dispose(scope);
  }

  /** End every session of a project (project switched/closed). */
  resetProject(projectId: string): number {
    return this.registry.disposeProject(projectId);
  }
}
