import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity, nowIso } from '../repositories';
import {
  AI_CREDENTIAL_TYPES,
  AI_CREDENTIAL_STATUSES,
  type AICredentialType,
  type AICredentialStatus,
} from '@hairuibo/shared-types';
import { HairuiboError, AI_ERROR_CODES } from '@hairuibo/error-codes';
export interface CredentialReference extends BaseEntity {
  readonly providerId: string;
  readonly credentialType: AICredentialType;
  readonly credentialRef: string;
  readonly status: AICredentialStatus;
}
export interface CreateCredentialReferenceInput {
  readonly providerId: string;
  readonly credentialType: AICredentialType;
  readonly credentialRef: string;
  readonly status?: AICredentialStatus;
}
export interface UpdateCredentialReferenceInput {
  readonly credentialRef?: string;
  readonly status?: AICredentialStatus;
}
const VALID_CREDENTIAL_TYPES = new Set<string>(AI_CREDENTIAL_TYPES);
const VALID_CREDENTIAL_STATUSES = new Set<string>(AI_CREDENTIAL_STATUSES);
export class CredentialReferenceRepository extends RepositoryBase<
  CredentialReference,
  CreateCredentialReferenceInput,
  UpdateCredentialReferenceInput
> {
  protected readonly tableName = 't_credential_reference';
  constructor(db: Database.Database) {
    super(db);
  }
  protected mapRow(row: Record<string, unknown>): CredentialReference {
    return {
      id: row['id'] as string,
      providerId: row['provider_id'] as string,
      credentialType: row['credential_type'] as AICredentialType,
      credentialRef: row['credential_ref'] as string,
      status: row['status'] as AICredentialStatus,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }
  protected mapCreateInput(
    input: CreateCredentialReferenceInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    if (!VALID_CREDENTIAL_TYPES.has(input.credentialType)) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_CREDENTIAL_REF_INVALID,
        `Invalid credential type: ${input.credentialType}`,
        { credentialType: input.credentialType },
      );
    }
    if (input.credentialRef.trim().length === 0) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_CREDENTIAL_REF_INVALID,
        'credentialRef must not be empty',
        { providerId: input.providerId },
      );
    }
    const status = input.status ?? 'PENDING';
    if (!VALID_CREDENTIAL_STATUSES.has(status)) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_CREDENTIAL_STATUS_INVALID,
        `Invalid credential status: ${status}`,
        { status },
      );
    }
    return {
      id,
      provider_id: input.providerId,
      credential_type: input.credentialType,
      credential_ref: input.credentialRef,
      status,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
  }
  protected mapUpdateInput(
    input: UpdateCredentialReferenceInput,
    now: string,
  ): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.credentialRef !== undefined) {
      if (input.credentialRef.trim().length === 0) {
        throw new HairuiboError(
          AI_ERROR_CODES.AI_CREDENTIAL_REF_INVALID,
          'credentialRef must not be empty',
          {},
        );
      }
      values['credential_ref'] = input.credentialRef;
    }
    if (input.status !== undefined) {
      if (!VALID_CREDENTIAL_STATUSES.has(input.status)) {
        throw new HairuiboError(
          AI_ERROR_CODES.AI_CREDENTIAL_STATUS_INVALID,
          `Invalid credential status: ${input.status}`,
          { status: input.status },
        );
      }
      values['status'] = input.status;
    }
    return values;
  }
  findByProviderId(providerId: string, includeDeleted = false): CredentialReference[] {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE provider_id = ? ORDER BY created_at DESC`
      : `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(providerId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByStatus(status: AICredentialStatus, includeDeleted = false): CredentialReference[] {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE status = ? ORDER BY created_at DESC`
      : `SELECT * FROM ${this.tableName} WHERE status = ? AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(status) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findVerifiedByProviderId(providerId: string): CredentialReference[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND status = 'VERIFIED' AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(providerId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findUsableByProviderId(providerId: string): CredentialReference[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND status IN ('VERIFIED','PENDING') AND deleted_at IS NULL ORDER BY (status = 'VERIFIED') DESC, created_at DESC`;
    const rows = this.db.prepare(sql).all(providerId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  hasVerifiedCredential(providerId: string): boolean {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE provider_id = ? AND status = 'VERIFIED' AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(providerId) as { count: number };
    return row.count > 0;
  }
  updateStatus(id: string, status: AICredentialStatus): void {
    if (!VALID_CREDENTIAL_STATUSES.has(status)) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_CREDENTIAL_STATUS_INVALID,
        `Invalid credential status: ${status}`,
        { status },
      );
    }
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET status = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    this.db.prepare(sql).run(status, now, id);
  }
  isProviderConfigured(providerId: string): boolean {
    return this.hasVerifiedCredential(providerId);
  }
}
