/**
 * Credential Reference Repository
 *
 * Manages credential references in the AppRegistry database.
 *
 * CRITICAL SECURITY CONSTRAINTS:
 * - This repository stores ONLY a reference handle (credentialRef)
 * - The actual secret (API key, token) is NEVER stored in SQLite
 * - credentialRef is a handle to the OS secure storage (Windows Credential Manager, etc.)
 * - Renderer can only see: configured = true/false
 * - Renderer MUST NOT have access to read full API keys
 * - Logs MUST NOT contain API keys
 * - metadata in AIProviderProfile MUST NOT contain secrets
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity, nowIso } from '../repositories';
import {
  AI_CREDENTIAL_TYPES,
  AI_CREDENTIAL_STATUSES,
  type AICredentialType,
  type AICredentialStatus,
} from '@hairuibo/shared-types';
import { HairuiboError, AI_ERROR_CODES } from '@hairuibo/error-codes';

/** Credential Reference entity */
export interface CredentialReference extends BaseEntity {
  readonly providerId: string;
  readonly credentialType: AICredentialType;
  readonly credentialRef: string; // Handle to secret in OS secure storage
  readonly status: AICredentialStatus;
}

/** Input for creating a credential reference */
export interface CreateCredentialReferenceInput {
  readonly providerId: string;
  readonly credentialType: AICredentialType;
  readonly credentialRef: string; // Must be a valid OS secure storage handle
  readonly status?: AICredentialStatus;
}

/** Input for updating a credential reference */
export interface UpdateCredentialReferenceInput {
  readonly credentialRef?: string;
  readonly status?: AICredentialStatus;
}

/** Valid credential types set for validation */
const VALID_CREDENTIAL_TYPES = new Set<string>(AI_CREDENTIAL_TYPES);

/** Valid credential statuses set for validation */
const VALID_CREDENTIAL_STATUSES = new Set<string>(AI_CREDENTIAL_STATUSES);

/** Credential Reference Repository */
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
    // Validate credentialType
    if (!VALID_CREDENTIAL_TYPES.has(input.credentialType)) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_CREDENTIAL_REF_INVALID,
        `Invalid credential type: ${input.credentialType}`,
        { credentialType: input.credentialType },
      );
    }

    // Validate credentialRef is not empty
    if (input.credentialRef.trim().length === 0) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_CREDENTIAL_REF_INVALID,
        'credentialRef must not be empty',
        { providerId: input.providerId },
      );
    }

    // Validate status if provided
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

  /** Find all credentials for a provider */
  findByProviderId(providerId: string, includeDeleted = false): CredentialReference[] {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE provider_id = ? ORDER BY created_at DESC`
      : `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(providerId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find credentials by status */
  findByStatus(status: AICredentialStatus, includeDeleted = false): CredentialReference[] {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE status = ? ORDER BY created_at DESC`
      : `SELECT * FROM ${this.tableName} WHERE status = ? AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(status) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find verified credentials for a provider */
  findVerifiedByProviderId(providerId: string): CredentialReference[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND status = 'VERIFIED' AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(providerId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /**
   * Credentials a provider may be used with: saved (PENDING) or verified, never rejected (INVALID)
   * or EXPIRED. A connection test is a check the user may run, not a precondition for using a key.
   */
  findUsableByProviderId(providerId: string): CredentialReference[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND status IN ('VERIFIED','PENDING') AND deleted_at IS NULL ORDER BY (status = 'VERIFIED') DESC, created_at DESC`;
    const rows = this.db.prepare(sql).all(providerId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Check if a provider has any verified credentials */
  hasVerifiedCredential(providerId: string): boolean {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE provider_id = ? AND status = 'VERIFIED' AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(providerId) as { count: number };
    return row.count > 0;
  }

  /** Update credential status */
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

  /**
   * Get credential configuration status for a provider.
   * Renderer-safe: returns only whether credentials are configured, not the actual refs.
   */
  isProviderConfigured(providerId: string): boolean {
    return this.hasVerifiedCredential(providerId);
  }
}
