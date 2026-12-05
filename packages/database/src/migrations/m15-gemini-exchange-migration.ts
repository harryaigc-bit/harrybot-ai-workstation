import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

export const M15_GEMINI_EXCHANGE_MIGRATION: MigrationDefinition = {
  id: 'm15_gemini_exchange',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'Store Gemini exchange receipts and submitted script copies',
  up: `
    CREATE TABLE IF NOT EXISTS t_gemini_exchange_reply (
      story_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      request_id TEXT NOT NULL,
      reply_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      applied_items_json TEXT NOT NULL,
      applied_sections_json TEXT NOT NULL,
      scene_mapping_json TEXT NOT NULL,
      submission_markdown TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (story_id, request_id, reply_id)
    );
  `,
  down: 'DROP TABLE IF EXISTS t_gemini_exchange_reply;',
};
