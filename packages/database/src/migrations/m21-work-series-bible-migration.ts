import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

export interface SeriesBibleRowIds {
  readonly project_id: string;
  readonly parts_plan_json: string;
  readonly shared_asset_ids_json: string;
  readonly cast_matrix_json?: string;
}

/**
 * Remap project, story, and asset IDs inside a `t_work_series_bible` row during project clone/rekey.
 */
export function remapSeriesBibleRowIds<T extends SeriesBibleRowIds>(
  row: T,
  remapId: (id: string) => string,
): T {
  const remapJsonArray = (raw: string, mapItem: (item: unknown) => unknown): string => {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return raw;
      return JSON.stringify(parsed.map(mapItem));
    } catch {
      return raw;
    }
  };

  const nextPartsPlan = remapJsonArray(row.parts_plan_json, (item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const part = item as Record<string, unknown>;
    const bound = part['boundStoryId'];
    if (typeof bound !== 'string' || !bound) return part;
    return { ...part, boundStoryId: remapId(bound) };
  });

  const nextAssetIds = remapJsonArray(row.shared_asset_ids_json, (item) =>
    typeof item === 'string' && item ? remapId(item) : item,
  );
  const nextCastMatrix = row.cast_matrix_json === undefined ? undefined
    : remapJsonArray(row.cast_matrix_json, (item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
      const entry = item as Record<string, unknown>;
      const key = entry['characterKey'];
      return typeof key === 'string' && key ? { ...entry, characterKey: remapId(key) } : entry;
    });

  return {
    ...row,
    project_id: remapId(row.project_id),
    parts_plan_json: nextPartsPlan,
    shared_asset_ids_json: nextAssetIds,
    ...(nextCastMatrix !== undefined ? { cast_matrix_json: nextCastMatrix } : {}),
  };
}

export const M21_WORK_SERIES_BIBLE_MIGRATION: MigrationDefinition = {
  id: 'm21_work_series_bible',
  scope: DATABASE_SCOPES.PROJECT,
  description:
    'M21: Create t_work_series_bible for ultra-long series master bible and shared assets',
  up: `
    CREATE TABLE IF NOT EXISTS t_work_series_bible (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      platform TEXT NOT NULL CHECK (platform IN ('MOVIE', 'SHORT_DRAMA')),
      series_name TEXT NOT NULL,
      target_parts_count INTEGER NOT NULL DEFAULT 1,
      total_target_minutes INTEGER,
      genre TEXT NOT NULL DEFAULT '',
      tone TEXT NOT NULL DEFAULT '',
      series_premise TEXT NOT NULL DEFAULT '',
      arcs_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(arcs_json)),
      parts_plan_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(parts_plan_json)),
      shared_world_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(shared_world_json)),
      shared_asset_ids_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(shared_asset_ids_json)),
      cast_matrix_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(cast_matrix_json)),
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, platform, series_name)
    );
    CREATE INDEX IF NOT EXISTS idx_work_series_bible_proj_plat
      ON t_work_series_bible(project_id, platform);
  `,
};
