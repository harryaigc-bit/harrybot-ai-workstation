import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * M18 Film Coverage & Dailies Migration
 *
 * Adds:
 * - t_scene_dp_lock: 1:1 scene-level DP Lock (lighting, color/LUT, lens/DOF, aspect ratio, blocking/axis)
 * - t_dailies_take: persistent dailies & take log replacing renderer localStorage, supporting
 *   multi-cam SETUP takes alongside linear SEGMENT / RANGE / SCENE clips.
 */
export const M18_FILM_COVERAGE_DAILIES_MIGRATION: MigrationDefinition = {
  id: 'm18_film_coverage_dailies',
  scope: DATABASE_SCOPES.PROJECT,
  description:
    'M18: Add Scene DP Lock (t_scene_dp_lock) and persistent Dailies Take log (t_dailies_take)',
  up: `
    CREATE TABLE IF NOT EXISTS t_scene_dp_lock (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      scene_id TEXT NOT NULL REFERENCES t_story_scene(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      key_light_direction TEXT,
      contrast_ratio TEXT,
      color_temp_kelvin INTEGER CHECK (color_temp_kelvin IS NULL OR (color_temp_kelvin BETWEEN 1500 AND 15000)),
      lut_preset_id TEXT,
      color_palette_notes TEXT,
      default_focal_mm INTEGER CHECK (default_focal_mm IS NULL OR (default_focal_mm BETWEEN 12 AND 300)),
      dof_style TEXT CHECK (dof_style IS NULL OR dof_style IN ('SHALLOW', 'MEDIUM', 'DEEP')),
      aspect_ratio TEXT DEFAULT '21:9' CHECK (aspect_ratio IS NULL OR aspect_ratio IN ('21:9', '2.39:1', '1.85:1', '16:9', '9:16')),
      blocking_preset_id TEXT REFERENCES t_blocking_preset(id) ON DELETE SET NULL,
      axis_rule_note TEXT,
      spatial_anchor_asset_ids_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(spatial_anchor_asset_ids_json)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, scene_id)
    );
    CREATE INDEX IF NOT EXISTS idx_scene_dp_lock_project
      ON t_scene_dp_lock(project_id, scene_id);

    CREATE TABLE IF NOT EXISTS t_dailies_take (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      work_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      division_id TEXT NOT NULL,
      segment_id TEXT,
      segment_ids_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(segment_ids_json)),
      shot_id TEXT,
      scope TEXT NOT NULL CHECK (scope IN ('SETUP', 'SEGMENT', 'RANGE', 'SCENE')),
      result_id TEXT,
      asset_id TEXT NOT NULL REFERENCES t_asset(id) ON DELETE RESTRICT,
      asset_version_id TEXT REFERENCES t_asset_version(id) ON DELETE SET NULL,
      take_number INTEGER NOT NULL CHECK (take_number >= 1),
      label TEXT NOT NULL,
      source_kind TEXT NOT NULL CHECK (source_kind IN ('GENERATED', 'IMPORTED', 'COMPOSED')),
      model_id TEXT,
      mime_type TEXT NOT NULL DEFAULT 'video/mp4',
      duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
      fps REAL CHECK (fps IS NULL OR fps > 0),
      width INTEGER,
      height INTEGER,
      has_audio INTEGER CHECK (has_audio IS NULL OR has_audio IN (0, 1)),
      is_circle_take INTEGER NOT NULL DEFAULT 0 CHECK (is_circle_take IN (0, 1)),
      rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
      slate_note TEXT NOT NULL DEFAULT '',
      issue_markers_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(issue_markers_json)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      archived_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_dailies_take_division
      ON t_dailies_take(project_id, division_id, archived_at);
    CREATE INDEX IF NOT EXISTS idx_dailies_take_setup
      ON t_dailies_take(project_id, segment_id, shot_id, archived_at);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_dailies_circle_setup
      ON t_dailies_take(project_id, segment_id, shot_id)
      WHERE is_circle_take = 1 AND archived_at IS NULL AND scope = 'SETUP' AND shot_id IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_dailies_circle_segment
      ON t_dailies_take(project_id, segment_id)
      WHERE is_circle_take = 1 AND archived_at IS NULL AND scope = 'SEGMENT' AND shot_id IS NULL AND segment_id IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_dailies_circle_scene
      ON t_dailies_take(project_id, division_id)
      WHERE is_circle_take = 1 AND archived_at IS NULL AND scope = 'SCENE';
  `,
  down: `
    DROP TABLE IF EXISTS t_dailies_take;
    DROP TABLE IF EXISTS t_scene_dp_lock;
  `,
};
