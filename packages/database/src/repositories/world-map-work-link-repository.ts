/**
 * World Map ↔ Portfolio work link repository — Pre-M14 World Map integration reservation
 *
 * t_world_map_work_link: a World Map belongs to at most one Portfolio work (a t_story
 * row, see PortfolioWork); a work may own many maps. The map data itself is never
 * copied: the link only points at the one canonical t_world_map row.
 */

import type Database from 'better-sqlite3';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';

export interface WorldMapWorkLinkRow {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly workId: string;
  readonly createdAt: string;
}

export class WorldMapWorkLinkRepository {
  private readonly db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
  }

  findByWorldMap(worldMapId: string, projectId: string): WorldMapWorkLinkRow | null {
    const row = this.db
      .prepare(`SELECT * FROM t_world_map_work_link WHERE world_map_id = ? AND project_id = ?`)
      .get(worldMapId, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  listByWork(workId: string, projectId: string): WorldMapWorkLinkRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM t_world_map_work_link WHERE work_id = ? AND project_id = ? ORDER BY created_at ASC, id ASC`,
      )
      .all(workId, projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  create(projectId: string, worldMapId: string, workId: string): WorldMapWorkLinkRow {
    const id = generateUuid();
    this.db
      .prepare(
        `INSERT INTO t_world_map_work_link (id, project_id, world_map_id, work_id, created_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, projectId, worldMapId, workId, nowIso());
    const created = this.findByWorldMap(worldMapId, projectId);
    if (created === null) throw new Error(`World map work link ${id} was not persisted`);
    return created;
  }

  /** Remove the link of a map. Returns whether a link existed. */
  deleteByWorldMap(worldMapId: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM t_world_map_work_link WHERE world_map_id = ? AND project_id = ?`)
      .run(worldMapId, projectId);
    return result.changes > 0;
  }

  private mapRow(row: Record<string, unknown>): WorldMapWorkLinkRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      worldMapId: row['world_map_id'] as string,
      workId: row['work_id'] as string,
      createdAt: row['created_at'] as string,
    };
  }
}
