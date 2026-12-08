import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  SPATIAL_SCHEMA_VERSION,
  sceneToArray,
  sceneFromObjects,
  validateSpatialScene,
  type SpatialKind,
  type SpatialObject,
  type SpatialRepresentation,
} from '@hairuibo/shared-types';
import { nowIso } from './timestamp';
import { generateUuid } from './uuid';
interface ObjectRow {
  id: string;
  project_id: string;
  world_map_id: string;
  parent_id: string | null;
  kind: string;
  name: string;
  pos_x: number;
  pos_y: number;
  pos_z: number;
  rot_yaw: number;
  rot_pitch: number;
  rot_roll: number;
  size_x: number;
  size_y: number;
  size_z: number;
  representation_json: string;
  sort_order: number;
  schema_version: number;
}
function integrity(worldMapId: string, reason: string): HairuiboError {
  return new HairuiboError(
    WORLD_MAP_ERROR_CODES.WORLD_MAP_SPATIAL_INTEGRITY_FAILED,
    '空间对象数据已损坏，无法加载',
    { worldMapId, reason },
  );
}
function rowToObject(row: ObjectRow): SpatialObject {
  let representation: SpatialRepresentation;
  try {
    representation = JSON.parse(row.representation_json) as SpatialRepresentation;
  } catch {
    throw integrity(row.world_map_id, `representation_json of ${row.id} is not JSON`);
  }
  return {
    id: row.id,
    projectId: row.project_id,
    worldMapId: row.world_map_id,
    kind: row.kind as SpatialKind,
    name: row.name,
    parentId: row.parent_id,
    transform: {
      position: { x: row.pos_x, y: row.pos_y, z: row.pos_z },
      rotation: { yaw: row.rot_yaw, pitch: row.rot_pitch, roll: row.rot_roll },
    },
    size: { x: row.size_x, y: row.size_y, z: row.size_z },
    representation,
    sortOrder: row.sort_order,
    schemaVersion: row.schema_version as typeof SPATIAL_SCHEMA_VERSION,
  };
}
export class WorldMapSpatialRepository {
  constructor(private readonly db: Database.Database) {}
  getRevision(projectId: string, worldMapId: string): number {
    const row = this.db
      .prepare(
        'SELECT revision FROM t_world_map_spatial_scene WHERE world_map_id = ? AND project_id = ?',
      )
      .get(worldMapId, projectId) as { revision: number } | undefined;
    return row?.revision ?? 0;
  }
  loadObjects(projectId: string, worldMapId: string): SpatialObject[] {
    const rows = this.db
      .prepare(
        `SELECT id, project_id, world_map_id, parent_id, kind, name, pos_x, pos_y, pos_z, rot_yaw, rot_pitch,
                rot_roll, size_x, size_y, size_z, representation_json, sort_order, schema_version
         FROM t_world_map_spatial_object WHERE world_map_id = ? AND project_id = ?`,
      )
      .all(worldMapId, projectId) as ObjectRow[];
    const objects = rows.map(rowToObject);
    const issues = validateSpatialScene(objects, { projectId, worldMapId });
    const first = issues[0];
    if (first) throw integrity(worldMapId, `${first.code}: ${first.message}`);
    return sceneToArray(sceneFromObjects(objects));
  }
  replaceScene(projectId: string, worldMapId: string, objects: readonly SpatialObject[]): number {
    const run = this.db.transaction((): number => {
      const now = nowIso();
      const keep = new Set(objects.map((o) => o.id));
      const existing = this.db.prepare(
        'SELECT id, project_id, world_map_id, created_at FROM t_world_map_spatial_object WHERE id = ?',
      );
      const created = new Map<string, string>();
      for (const o of objects) {
        const e = existing.get(o.id) as
          { id: string; project_id: string; world_map_id: string; created_at: string } | undefined;
        if (e) {
          if (e.project_id !== projectId || e.world_map_id !== worldMapId)
            throw new HairuiboError(
              WORLD_MAP_ERROR_CODES.WORLD_MAP_SPATIAL_INVALID,
              '对象 ID 已被其他地图使用',
              { id: o.id },
            );
          created.set(o.id, e.created_at);
        }
      }
      const upsert = this.db.prepare(
        `INSERT INTO t_world_map_spatial_object
           (id, project_id, world_map_id, parent_id, kind, name, pos_x, pos_y, pos_z, rot_yaw, rot_pitch, rot_roll,
            size_x, size_y, size_z, representation_json, asset_id, asset_version_id, sort_order, schema_version,
            created_at, updated_at)
         VALUES (@id, @projectId, @worldMapId, @parentId, @kind, @name, @px, @py, @pz, @yaw, @pitch, @roll,
            @sx, @sy, @sz, @rep, @assetId, @assetVersionId, @sortOrder, @schemaVersion, @createdAt, @updatedAt)
         ON CONFLICT(id) DO UPDATE SET
           parent_id = excluded.parent_id, kind = excluded.kind, name = excluded.name,
           pos_x = excluded.pos_x, pos_y = excluded.pos_y, pos_z = excluded.pos_z,
           rot_yaw = excluded.rot_yaw, rot_pitch = excluded.rot_pitch, rot_roll = excluded.rot_roll,
           size_x = excluded.size_x, size_y = excluded.size_y, size_z = excluded.size_z,
           representation_json = excluded.representation_json, asset_id = excluded.asset_id,
           asset_version_id = excluded.asset_version_id, sort_order = excluded.sort_order,
           schema_version = excluded.schema_version, updated_at = excluded.updated_at`,
      );
      for (const o of sceneToArray(sceneFromObjects(objects))) {
        const asset = o.representation.type === 'ASSET_MODEL' ? o.representation : null;
        upsert.run({
          id: o.id,
          projectId,
          worldMapId,
          parentId: o.parentId,
          kind: o.kind,
          name: o.name,
          px: o.transform.position.x,
          py: o.transform.position.y,
          pz: o.transform.position.z,
          yaw: o.transform.rotation.yaw,
          pitch: o.transform.rotation.pitch,
          roll: o.transform.rotation.roll,
          sx: o.size.x,
          sy: o.size.y,
          sz: o.size.z,
          rep: JSON.stringify(o.representation),
          assetId: asset?.assetId ?? null,
          assetVersionId: asset?.assetVersionId ?? null,
          sortOrder: o.sortOrder,
          schemaVersion: o.schemaVersion,
          createdAt: created.get(o.id) ?? now,
          updatedAt: now,
        });
      }
      const current = this.db
        .prepare(
          'SELECT id FROM t_world_map_spatial_object WHERE world_map_id = ? AND project_id = ?',
        )
        .all(worldMapId, projectId) as { id: string }[];
      const del = this.db.prepare('DELETE FROM t_world_map_spatial_object WHERE id = ?');
      for (const { id } of current) if (!keep.has(id)) del.run(id);
      const revision = this.getRevision(projectId, worldMapId) + 1;
      this.db
        .prepare(
          `INSERT INTO t_world_map_spatial_scene (id, project_id, world_map_id, revision, schema_version, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(world_map_id) DO UPDATE SET revision = excluded.revision, updated_at = excluded.updated_at`,
        )
        .run(generateUuid(), projectId, worldMapId, revision, SPATIAL_SCHEMA_VERSION, now);
      return revision;
    });
    return run();
  }
}
