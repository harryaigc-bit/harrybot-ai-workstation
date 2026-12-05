import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

export const M16_CREATIVE_CANDIDATES_MIGRATION: MigrationDefinition = {
  id: 'm16_creative_candidates',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'Store reviewed creative candidates against a frozen work revision',
  up: `
    CREATE TABLE IF NOT EXISTS t_creative_exchange_candidate (
      id TEXT PRIMARY KEY NOT NULL,
      story_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      request_id TEXT NOT NULL,
      reply_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      base_revision INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (story_id, request_id, reply_id)
    );
  `,
  down: 'DROP TABLE IF EXISTS t_creative_exchange_candidate;',
};
