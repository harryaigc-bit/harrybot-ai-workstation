import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { nowIso } from '../repositories';
export type SettingValueType = 'string' | 'number' | 'boolean' | 'json';
export interface AppSettingRow {
  readonly key: string;
  readonly value: string;
  readonly valueType: SettingValueType;
  readonly updatedAt: string;
}
export const SETTING_KEYS = {
  AGENT_ENTRY: 'agent_entry',
  GLOBAL_DATABASE_ROOT: 'global_database_root',
  BACKUP_ROOT: 'backup_root',
  DUPLICATE_FILE_POLICY: 'duplicate_file_policy',
  AI_DEFAULT_VIDEO_PROVIDER: 'ai_default_video_provider',
} as const;
export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];
export const DUPLICATE_FILE_POLICIES = {
  ASK_EVERY_TIME: 'ask_every_time',
  REUSE_EXISTING: 'reuse_existing',
  KEEP_INDEPENDENT_COPY: 'keep_independent_copy',
} as const;
export type DuplicateFilePolicy =
  (typeof DUPLICATE_FILE_POLICIES)[keyof typeof DUPLICATE_FILE_POLICIES];
interface SettingDefinition {
  readonly type: SettingValueType;
  readonly validate: (value: string) => boolean;
}
const SETTING_DEFINITIONS: Record<SettingKey, SettingDefinition> = {
  [SETTING_KEYS.AGENT_ENTRY]: {
    type: 'json',
    validate: (value: string) => {
      if (value.length > 32_768) return false;
      try {
        const parsed: unknown = JSON.parse(value);
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
      } catch {
        return false;
      }
    },
  },
  [SETTING_KEYS.AI_DEFAULT_VIDEO_PROVIDER]: {
    type: 'string',
    validate: (value: string) => /^[0-9a-f-]{36}$/i.test(value),
  },
  [SETTING_KEYS.GLOBAL_DATABASE_ROOT]: {
    type: 'string',
    validate: (value: string) => value.length > 0,
  },
  [SETTING_KEYS.BACKUP_ROOT]: {
    type: 'string',
    validate: (value: string) => value.length > 0,
  },
  [SETTING_KEYS.DUPLICATE_FILE_POLICY]: {
    type: 'string',
    validate: (value: string) =>
      Object.values(DUPLICATE_FILE_POLICIES).includes(value as DuplicateFilePolicy),
  },
};
export class AppSettingRepository {
  private readonly db: Database.Database;
  constructor(db: Database.Database) {
    this.db = db;
  }
  get(key: SettingKey): string | null {
    const row = this.db
      .prepare('SELECT key, value, value_type AS valueType, updated_at AS updatedAt FROM t_app_setting WHERE key = ?')
      .get(key) as AppSettingRow | undefined;
    if (row === undefined) {
      return null;
    }
    return row.value;
  }
  getWithMetadata(key: SettingKey): AppSettingRow | null {
    const row = this.db
      .prepare('SELECT key, value, value_type AS valueType, updated_at AS updatedAt FROM t_app_setting WHERE key = ?')
      .get(key) as AppSettingRow | undefined;
    return row ?? null;
  }
  set(key: SettingKey, value: string): void {
    const definition = SETTING_DEFINITIONS[key];
    if (!definition.validate(value)) {
      throw new HairuiboError(
        DB_ERROR_CODES.SETTING_VALUE_INVALID,
        `Invalid value for setting ${key}: ${value}`,
        { key, value },
      );
    }
    const now = nowIso();
    const existing = this.db.prepare('SELECT key FROM t_app_setting WHERE key = ?').get(key);
    if (existing !== undefined) {
      this.db
        .prepare('UPDATE t_app_setting SET value = ?, value_type = ?, updated_at = ? WHERE key = ?')
        .run(value, definition.type, now, key);
    } else {
      this.db
        .prepare(
          'INSERT INTO t_app_setting (key, value, value_type, updated_at) VALUES (?, ?, ?, ?)',
        )
        .run(key, value, definition.type, now);
    }
  }
  delete(key: SettingKey): boolean {
    const result = this.db.prepare('DELETE FROM t_app_setting WHERE key = ?').run(key);
    return result.changes > 0;
  }
  getAll(): AppSettingRow[] {
    return this.db
      .prepare('SELECT key, value, value_type AS valueType, updated_at AS updatedAt FROM t_app_setting ORDER BY key')
      .all() as AppSettingRow[];
  }
  static isValidKey(key: string): key is SettingKey {
    return key in SETTING_DEFINITIONS;
  }
  static getDefinition(key: SettingKey): SettingDefinition {
    return SETTING_DEFINITIONS[key];
  }
}
