/**
 * Credential Reference Repository Tests
 *
 * M02 AI Provider / Model / Capability Foundation
 * Tests cover: CRUD, credential type validation, status management,
 * security constraints, provider configuration check, soft delete
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { CredentialReferenceRepository } from './credential-reference-repository';
import type { AICredentialType, AICredentialStatus } from '@hairuibo/shared-types';

/** Create an in-memory database with provider and credential tables */
function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_ai_provider_profile (
      id              TEXT PRIMARY KEY NOT NULL,
      provider_type   TEXT NOT NULL,
      name            TEXT NOT NULL UNIQUE,
      display_name    TEXT NOT NULL,
      base_url        TEXT,
      provider_mode   TEXT NOT NULL DEFAULT 'CLOUD',
      enabled         INTEGER NOT NULL DEFAULT 1,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT
    );

    CREATE TABLE IF NOT EXISTS t_credential_reference (
      id              TEXT PRIMARY KEY NOT NULL,
      provider_id     TEXT NOT NULL,
      credential_type TEXT NOT NULL,
      credential_ref  TEXT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'PENDING',
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT,
      FOREIGN KEY (provider_id) REFERENCES t_ai_provider_profile(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_credential_provider ON t_credential_reference(provider_id);
    CREATE INDEX IF NOT EXISTS idx_credential_status ON t_credential_reference(status);
    CREATE INDEX IF NOT EXISTS idx_credential_deleted ON t_credential_reference(deleted_at);
  `);
  return db;
}

describe('CredentialReferenceRepository', () => {
  let db: BetterSqlite3Database;
  let repo: CredentialReferenceRepository;
  let providerId: string;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new CredentialReferenceRepository(db as any);

    // Create a test provider
    db.prepare(
      "INSERT INTO t_ai_provider_profile (id, provider_type, name, display_name, provider_mode, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))",
    ).run('test-provider-id', 'OPENAI', 'openai-test', 'OpenAI Test', 'CLOUD');
    providerId = 'test-provider-id';
  });

  afterEach(() => {
    db.close();
  });

  // ---- Schema Test ----

  it('should create and retrieve a credential reference', () => {
    const cred = repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'windows-credential-manager://openai-api-key',
    });

    expect(cred.id).toBeTruthy();
    expect(cred.providerId).toBe(providerId);
    expect(cred.credentialType).toBe('API_KEY');
    expect(cred.credentialRef).toBe('windows-credential-manager://openai-api-key');
    expect(cred.status).toBe('PENDING'); // Default status
    expect(cred.deletedAt).toBeNull();
  });

  // ---- Credential Type Validation ----

  it('should accept all valid credential types', () => {
    const types: AICredentialType[] = ['API_KEY', 'OAUTH_TOKEN', 'CUSTOM'];
    for (const type of types) {
      const cred = repo.create({
        providerId,
        credentialType: type,
        credentialRef: `ref-${type.toLowerCase()}`,
      });
      expect(cred.credentialType).toBe(type);
    }
  });

  it('should reject invalid credential type', () => {
    expect(() =>
      repo.create({
        providerId,
        credentialType: 'INVALID_TYPE' as AICredentialType,
        credentialRef: 'ref',
      }),
    ).toThrow();
  });

  // ---- Credential Status Validation ----

  it('should accept all valid credential statuses', () => {
    const statuses: AICredentialStatus[] = ['PENDING', 'VERIFIED', 'INVALID', 'EXPIRED'];
    for (const status of statuses) {
      const cred = repo.create({
        providerId,
        credentialType: 'API_KEY',
        credentialRef: `ref-${status.toLowerCase()}`,
        status,
      });
      expect(cred.status).toBe(status);
    }
  });

  it('should reject invalid credential status', () => {
    expect(() =>
      repo.create({
        providerId,
        credentialType: 'API_KEY',
        credentialRef: 'ref',
        status: 'INVALID_STATUS' as AICredentialStatus,
      }),
    ).toThrow();
  });

  // ---- Credential Ref Validation ----

  it('should reject empty credential ref', () => {
    expect(() =>
      repo.create({
        providerId,
        credentialType: 'API_KEY',
        credentialRef: '',
      }),
    ).toThrow();
  });

  it('should reject whitespace-only credential ref', () => {
    expect(() =>
      repo.create({
        providerId,
        credentialType: 'API_KEY',
        credentialRef: '   ',
      }),
    ).toThrow();
  });

  // ---- Find by Provider ----

  it('should find credentials by provider ID', () => {
    repo.create({ providerId, credentialType: 'API_KEY', credentialRef: 'ref-1' });
    repo.create({ providerId, credentialType: 'OAUTH_TOKEN', credentialRef: 'ref-2' });

    const creds = repo.findByProviderId(providerId);
    expect(creds).toHaveLength(2);
  });

  // ---- Find by Status ----

  it('should find credentials by status', () => {
    repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-verified',
      status: 'VERIFIED',
    });
    repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-pending',
      status: 'PENDING',
    });

    const verified = repo.findByStatus('VERIFIED');
    expect(verified).toHaveLength(1);
    expect(verified[0]!.credentialRef).toBe('ref-verified');
  });

  // ---- Find Verified by Provider ----

  it('should find verified credentials for a provider', () => {
    repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-verified',
      status: 'VERIFIED',
    });
    repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-pending',
      status: 'PENDING',
    });

    const verified = repo.findVerifiedByProviderId(providerId);
    expect(verified).toHaveLength(1);
  });

  it('finds usable credentials: saved or verified, never rejected or expired, verified first', () => {
    for (const [ref, status] of [
      ['ref-invalid', 'INVALID'],
      ['ref-expired', 'EXPIRED'],
      ['ref-pending', 'PENDING'],
      ['ref-verified', 'VERIFIED'],
    ] as const) {
      repo.create({ providerId, credentialType: 'API_KEY', credentialRef: ref, status });
    }
    expect(repo.findUsableByProviderId(providerId).map((c) => c.credentialRef)).toEqual([
      'ref-verified',
      'ref-pending',
    ]);
  });

  // ---- Provider Configuration Check ----

  it('should check if provider is configured (has verified credentials)', () => {
    expect(repo.isProviderConfigured(providerId)).toBe(false);

    repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-verified',
      status: 'VERIFIED',
    });

    expect(repo.isProviderConfigured(providerId)).toBe(true);
  });

  it('should return false for provider with only pending credentials', () => {
    repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-pending',
      status: 'PENDING',
    });

    expect(repo.isProviderConfigured(providerId)).toBe(false);
  });

  // ---- Update Status ----

  it('should update credential status', () => {
    const cred = repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-status-test',
      status: 'PENDING',
    });

    repo.updateStatus(cred.id, 'VERIFIED');
    const found = repo.findById(cred.id);
    expect(found!.status).toBe('VERIFIED');

    repo.updateStatus(cred.id, 'INVALID');
    const found2 = repo.findById(cred.id);
    expect(found2!.status).toBe('INVALID');
  });

  it('should reject invalid status on update', () => {
    const cred = repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-status-invalid',
    });

    expect(() => repo.updateStatus(cred.id, 'BAD_STATUS' as AICredentialStatus)).toThrow();
  });

  // ---- Soft Delete ----

  it('should soft delete and restore credential', () => {
    const cred = repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'ref-delete-test',
    });

    repo.softDelete(cred.id);
    expect(repo.findById(cred.id)).toBeNull();
    expect(repo.findByProviderId(providerId)).toHaveLength(0);

    repo.restore(cred.id);
    expect(repo.findById(cred.id)).not.toBeNull();
  });

  // ---- Security: No Secret in Database ----

  it('should store only reference handle, not actual secret', () => {
    const cred = repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'windows-credential-manager://hairuibo/openai-api-key',
    });

    // The credentialRef is a handle, NOT the actual API key
    expect(cred.credentialRef).not.toContain('sk-');
    expect(cred.credentialRef).not.toContain('api_key=');
    expect(cred.credentialRef).toContain('windows-credential-manager://');
  });

  // ---- Update Credential Ref ----

  it('should update credential reference', () => {
    const cred = repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'old-ref',
    });

    const updated = repo.update(cred.id, {
      credentialRef: 'new-ref',
      status: 'VERIFIED',
    });

    expect(updated.credentialRef).toBe('new-ref');
    expect(updated.status).toBe('VERIFIED');
  });

  it('should reject empty credential ref on update', () => {
    const cred = repo.create({
      providerId,
      credentialType: 'API_KEY',
      credentialRef: 'valid-ref',
    });

    expect(() => repo.update(cred.id, { credentialRef: '' })).toThrow();
  });
});
