import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity, nowIso } from '../repositories';
import {
  AI_PROVIDER_MODES,
  type AIProviderMode,
  type AIProviderType,
} from '@hairuibo/shared-types';
import { HairuiboError, AI_ERROR_CODES } from '@hairuibo/error-codes';
export interface AIProviderProfile extends BaseEntity {
  readonly providerType: AIProviderType;
  readonly name: string;
  readonly displayName: string;
  readonly baseUrl: string | null;
  readonly providerMode: AIProviderMode;
  readonly enabled: boolean;
  readonly metadata: string | null;
}
export interface CreateAIProviderProfileInput {
  readonly providerType: AIProviderType;
  readonly name: string;
  readonly displayName: string;
  readonly baseUrl?: string;
  readonly providerMode?: AIProviderMode;
  readonly enabled?: boolean;
  readonly metadata?: string;
}
export interface UpdateAIProviderProfileInput {
  readonly providerType?: AIProviderType;
  readonly displayName?: string;
  readonly baseUrl?: string | null;
  readonly providerMode?: AIProviderMode;
  readonly enabled?: boolean;
  readonly metadata?: string | null;
}
const VALID_PROVIDER_MODES = new Set<string>(AI_PROVIDER_MODES);
export class AIProviderProfileRepository extends RepositoryBase<
  AIProviderProfile,
  CreateAIProviderProfileInput,
  UpdateAIProviderProfileInput
> {
  protected readonly tableName = 't_ai_provider_profile';
  constructor(db: Database.Database) {
    super(db);
  }
  protected mapRow(row: Record<string, unknown>): AIProviderProfile {
    return {
      id: row['id'] as string,
      providerType: row['provider_type'] as AIProviderType,
      name: row['name'] as string,
      displayName: row['display_name'] as string,
      baseUrl: (row['base_url'] as string | null) ?? null,
      providerMode: row['provider_mode'] as AIProviderMode,
      enabled: Boolean(row['enabled']),
      metadata: (row['metadata'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }
  protected mapCreateInput(
    input: CreateAIProviderProfileInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    if (input.providerMode !== undefined && !VALID_PROVIDER_MODES.has(input.providerMode)) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_PROVIDER_MODE_INVALID,
        `Invalid provider mode: ${input.providerMode}`,
        { providerMode: input.providerMode },
      );
    }
    return {
      id,
      provider_type: input.providerType,
      name: input.name,
      display_name: input.displayName,
      base_url: input.baseUrl ?? null,
      provider_mode: input.providerMode ?? 'CLOUD',
      enabled: input.enabled !== false ? 1 : 0,
      metadata: input.metadata ?? null,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
  }
  protected mapUpdateInput(
    input: UpdateAIProviderProfileInput,
    now: string,
  ): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.providerType !== undefined) {
      values['provider_type'] = input.providerType;
    }
    if (input.displayName !== undefined) {
      values['display_name'] = input.displayName;
    }
    if (input.baseUrl !== undefined) {
      values['base_url'] = input.baseUrl;
    }
    if (input.providerMode !== undefined) {
      if (!VALID_PROVIDER_MODES.has(input.providerMode)) {
        throw new HairuiboError(
          AI_ERROR_CODES.AI_PROVIDER_MODE_INVALID,
          `Invalid provider mode: ${input.providerMode}`,
          { providerMode: input.providerMode },
        );
      }
      values['provider_mode'] = input.providerMode;
    }
    if (input.enabled !== undefined) {
      values['enabled'] = input.enabled ? 1 : 0;
    }
    if (input.metadata !== undefined) {
      values['metadata'] = input.metadata;
    }
    return values;
  }
  findByName(name: string, includeDeleted = false): AIProviderProfile | null {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE name = ?`
      : `SELECT * FROM ${this.tableName} WHERE name = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(name) as Record<string, unknown> | undefined;
    if (row === undefined) {
      return null;
    }
    return this.mapRow(row);
  }
  findByProviderType(providerType: string, includeDeleted = false): AIProviderProfile[] {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE provider_type = ? ORDER BY created_at DESC`
      : `SELECT * FROM ${this.tableName} WHERE provider_type = ? AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(providerType) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findAllEnabled(): AIProviderProfile[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE enabled = 1 AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all() as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  setEnabled(id: string, enabled: boolean): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET enabled = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    this.db.prepare(sql).run(enabled ? 1 : 0, now, id);
  }
}
