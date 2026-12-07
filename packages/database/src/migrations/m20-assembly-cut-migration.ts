import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * M20 Assembly Cut Migration
 *
 * Adds:
 * - t_assembly_cut: 4-track rough-cut timelines (V1 / V2 / A1 / A2) with [FIX-5] native aspect canvas
 * - t_assembly_clip: timeline clips with J/L-cut audio unlink, transitions, LUT/DI preset metadata
 */
export const M20_ASSEMBLY_CUT_MIGRATION: MigrationDefinition = {
  id: 'm20_assembly_cut',
  scope: DATABASE_SCOPES.PROJECT,
  description:
    'M20: Add four-track rough-cut timelines (t_assembly_cut) and clips (t_assembly_clip)',
  up: `
    CREATE TABLE IF NOT EXISTS t_assembly_cut (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      work_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      division_id TEXT,
      name TEXT NOT NULL,
      fps REAL NOT NULL DEFAULT 24 CHECK (fps IN (24, 23.976, 25, 30)),
      aspect_ratio TEXT NOT NULL DEFAULT '21:9' CHECK (aspect_ratio IN ('21:9', '2.39:1', '1.85:1', '16:9', '9:16')),
      width INTEGER NOT NULL DEFAULT 1920 CHECK (width BETWEEN 320 AND 7680),
      height INTEGER NOT NULL DEFAULT 822 CHECK (height BETWEEN 320 AND 4320),
      di_preset_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(di_preset_json)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      archived_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_assembly_cut_project_work
      ON t_assembly_cut(project_id, work_id, archived_at);

    CREATE TABLE IF NOT EXISTS t_assembly_clip (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      cut_id TEXT NOT NULL REFERENCES t_assembly_cut(id) ON DELETE CASCADE,
      track_id TEXT NOT NULL CHECK (track_id IN ('V1', 'V2', 'A1', 'A2')),
      clip_order INTEGER NOT NULL DEFAULT 0,
      source_take_id TEXT REFERENCES t_dailies_take(id) ON DELETE SET NULL,
      asset_id TEXT NOT NULL REFERENCES t_asset(id) ON DELETE RESTRICT,
      asset_version_id TEXT REFERENCES t_asset_version(id) ON DELETE SET NULL,
      division_id TEXT,
      segment_id TEXT,
      shot_id TEXT,
      label TEXT NOT NULL DEFAULT '',
      timeline_start_ms INTEGER NOT NULL DEFAULT 0 CHECK (timeline_start_ms >= 0),
      source_in_ms INTEGER NOT NULL DEFAULT 0 CHECK (source_in_ms >= 0),
      source_out_ms INTEGER NOT NULL CHECK (source_out_ms > source_in_ms),
      audio_in_ms INTEGER,
      audio_out_ms INTEGER,
      audio_unlinked INTEGER NOT NULL DEFAULT 0 CHECK (audio_unlinked IN (0, 1)),
      muted INTEGER NOT NULL DEFAULT 0 CHECK (muted IN (0, 1)),
      volume_db REAL NOT NULL DEFAULT 0,
      fade_in_ms INTEGER NOT NULL DEFAULT 0 CHECK (fade_in_ms >= 0),
      fade_out_ms INTEGER NOT NULL DEFAULT 0 CHECK (fade_out_ms >= 0),
      transition_in TEXT NOT NULL DEFAULT 'cut' CHECK (transition_in IN ('cut', 'fade', 'black')),
      transition_ms INTEGER NOT NULL DEFAULT 0 CHECK (transition_ms >= 0),
      has_audio INTEGER NOT NULL DEFAULT 0 CHECK (has_audio IN (0, 1)),
      metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assembly_clip_cut_track
      ON t_assembly_clip(cut_id, track_id, timeline_start_ms);

    CREATE INDEX IF NOT EXISTS idx_assembly_clip_asset
      ON t_assembly_clip(project_id, asset_id);
  `,
  down: `
    DROP INDEX IF EXISTS idx_assembly_clip_asset;
    DROP INDEX IF EXISTS idx_assembly_clip_cut_track;
    DROP TABLE IF EXISTS t_assembly_clip;
    DROP INDEX IF EXISTS idx_assembly_cut_project_work;
    DROP TABLE IF EXISTS t_assembly_cut;
  `,
};
