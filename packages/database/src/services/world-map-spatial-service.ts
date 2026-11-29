/**
 * WorldMap Spatial Service — CR-07
 *
 * The authoritative load/save of the live spatial scene (creative objects: obstacles, mountains,
 * rivers, buildings, floors, rooms, furniture) of ONE WorldMap. The Renderer edits a draft; nothing
 * is persisted until it calls `save` explicitly.
 *
 * - Scope: the map must belong to the project (cross-project ids are NOT_FOUND, like every World Map
 *   service); every object must carry that same project and map id.
 * - Save validates the WHOLE scene with the shared contract (ids, kinds, hierarchy, cycles, depth,
 *   ranges, representation) before touching the database, checks the optimistic `expectedRevision`
 *   and replaces the scene in one transaction. A rejected save changes nothing.
 * - The scene is live state. It is not part of any TerrainVersion; no historical scene exists.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  SPATIAL_SCHEMA_VERSION,
  validateSpatialScene,
  type SpatialObject,
  type SpatialSceneSnapshot,
} from '@hairuibo/shared-types';
import { WorldMapSpatialRepository } from '../repositories/world-map-spatial-repository';
import { WorldMapService } from './world-map-service';

export interface SaveSpatialSceneInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly expectedRevision: number;
  readonly objects: readonly SpatialObject[];
}

export class WorldMapSpatialService {
  private readonly maps: WorldMapService;
  private readonly repo: WorldMapSpatialRepository;
  private readonly db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
    this.maps = new WorldMapService(db);
    this.repo = new WorldMapSpatialRepository(db);
  }

  load(projectId: string, worldMapId: string): SpatialSceneSnapshot {
    this.maps.getWorldMap(worldMapId, projectId); // scope check (NOT_FOUND across projects)
    return {
      projectId,
      worldMapId,
      revision: this.repo.getRevision(projectId, worldMapId),
      objects: this.repo.loadObjects(projectId, worldMapId),
    };
  }

  save(input: SaveSpatialSceneInput): SpatialSceneSnapshot {
    const { projectId, worldMapId } = input;
    this.maps.getWorldMap(worldMapId, projectId);
    if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0)
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_SPATIAL_INVALID,
        '请求无效：expectedRevision',
        { field: 'expectedRevision' },
      );
    const issues = validateSpatialScene(input.objects, { projectId, worldMapId });
    const first = issues[0];
    if (first) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_SPATIAL_INVALID,
        `空间对象无效：${first.message}`,
        { code: first.code, id: first.id, issues: issues.slice(0, 10) },
      );
    }
    // soft Asset references of a future model representation must exist in THIS project
    const refCheck = this.db.prepare(
      `SELECT 1 FROM t_asset_version v JOIN t_asset a ON a.id = v.asset_id
       WHERE v.id = ? AND a.id = ? AND a.project_id = ?`,
    );
    for (const o of input.objects) {
      if (o.representation.type !== 'ASSET_MODEL') continue;
      if (
        refCheck.get(o.representation.assetVersionId, o.representation.assetId, projectId) ===
        undefined
      )
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_SPATIAL_INVALID,
          '空间对象引用的资产不属于当前项目',
          { id: o.id, code: 'CROSS_PROJECT' },
        );
    }
    const current = this.repo.getRevision(projectId, worldMapId);
    if (current !== input.expectedRevision)
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_SPATIAL_REVISION_CONFLICT,
        '空间场景已在别处更改，请先重新加载',
        { expected: input.expectedRevision, actual: current },
      );
    // the schema version is a contract value, never taken on trust from the caller
    const objects = input.objects.map((o) => ({ ...o, schemaVersion: SPATIAL_SCHEMA_VERSION }));
    const revision = this.repo.replaceScene(projectId, worldMapId, objects);
    return {
      projectId,
      worldMapId,
      revision,
      objects: this.repo.loadObjects(projectId, worldMapId),
    };
  }
}
