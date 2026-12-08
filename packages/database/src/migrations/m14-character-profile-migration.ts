import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const M14_CHARACTER_PROFILE_MIGRATION: MigrationDefinition = {
  id: 'm14_c01_character_profile',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M14 C-1: extended 角色库 profile fields (one typed row per character state)',
  up: `
    CREATE TABLE t_char_profile (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      state_id TEXT NOT NULL UNIQUE REFERENCES t_character_state(id) ON DELETE CASCADE,
      gender TEXT CHECK (gender IS NULL OR length(gender) <= 100),
      identity TEXT CHECK (identity IS NULL OR length(identity) <= 200),
      height TEXT CHECK (height IS NULL OR length(height) <= 100),
      body_type TEXT CHECK (body_type IS NULL OR length(body_type) <= 100),
      skin_tone TEXT CHECK (skin_tone IS NULL OR length(skin_tone) <= 100),
      hair_style TEXT CHECK (hair_style IS NULL OR length(hair_style) <= 200),
      hair_color TEXT CHECK (hair_color IS NULL OR length(hair_color) <= 100),
      face TEXT CHECK (face IS NULL OR length(face) <= 500),
      features TEXT CHECK (features IS NULL OR length(features) <= 500),
      body_traits TEXT CHECK (body_traits IS NULL OR length(body_traits) <= 500),
      top_wear TEXT CHECK (top_wear IS NULL OR length(top_wear) <= 500),
      bottom_wear TEXT CHECK (bottom_wear IS NULL OR length(bottom_wear) <= 500),
      shoes TEXT CHECK (shoes IS NULL OR length(shoes) <= 500),
      accessories TEXT CHECK (accessories IS NULL OR length(accessories) <= 500),
      props TEXT CHECK (props IS NULL OR length(props) <= 500),
      strengths TEXT CHECK (strengths IS NULL OR length(strengths) <= 500),
      weaknesses TEXT CHECK (weaknesses IS NULL OR length(weaknesses) <= 500),
      fears TEXT CHECK (fears IS NULL OR length(fears) <= 500),
      desires TEXT CHECK (desires IS NULL OR length(desires) <= 500),
      motives TEXT CHECK (motives IS NULL OR length(motives) <= 500),
      speech_pace TEXT CHECK (speech_pace IS NULL OR length(speech_pace) <= 100),
      catchphrase TEXT CHECK (catchphrase IS NULL OR length(catchphrase) <= 200),
      voice_timbre TEXT CHECK (voice_timbre IS NULL OR length(voice_timbre) <= 200),
      emotion_actions TEXT CHECK (emotion_actions IS NULL OR length(emotion_actions) <= 500),
      signature_actions TEXT CHECK (signature_actions IS NULL OR length(signature_actions) <= 500),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX idx_char_profile_project ON t_char_profile(project_id);
  `,
};
