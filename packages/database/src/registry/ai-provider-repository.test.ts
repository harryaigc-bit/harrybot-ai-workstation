/**
 * AI Provider Profile Repository Tests
 *
 * M02 AI Provider / Model / Capability Foundation
 * Tests cover: CRUD, provider mode validation, enabled filtering, soft delete
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { AIProviderProfileRepository } from './ai-provider-profile-repository';

/** Create an in-memory database with the AI provider tables */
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
    CREATE INDEX IF NOT EXISTS idx_ai_provider_type ON t_ai_provider_profile(provider_type);
    CREATE INDEX IF NOT EXISTS idx_ai_provider_enabled ON t_ai_provider_profile(enabled);
    CREATE INDEX IF NOT EXISTS idx_ai_provider_deleted ON t_ai_provider_profile(deleted_at);
  `);
  return db;
}

describe('AIProviderProfileRepository', () => {
  let db: BetterSqlite3Database;
  let repo: AIProviderProfileRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new AIProviderProfileRepository(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ---- Schema Test ----

  it('should create and retrieve a provider profile', () => {
    const provider = repo.create({
      providerType: 'OPENAI',
      name: 'openai-main',
      displayName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      providerMode: 'CLOUD',
    });

    expect(provider.id).toBeTruthy();
    expect(provider.providerType).toBe('OPENAI');
    expect(provider.name).toBe('openai-main');
    expect(provider.displayName).toBe('OpenAI');
    expect(provider.baseUrl).toBe('https://api.openai.com/v1');
    expect(provider.providerMode).toBe('CLOUD');
    expect(provider.enabled).toBe(true);
    expect(provider.metadata).toBeNull();
    expect(provider.createdAt).toBeTruthy();
    expect(provider.updatedAt).toBeTruthy();
    expect(provider.deletedAt).toBeNull();

    const found = repo.findById(provider.id);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('openai-main');
  });

  // ---- Provider Mode Validation ----

  it('should accept all valid provider modes', () => {
    const modes = ['CLOUD', 'LOCAL', 'PRIVATE', 'PARTNER', 'CUSTOM'] as const;
    for (const mode of modes) {
      const provider = repo.create({
        providerType: 'TEST',
        name: `test-${mode.toLowerCase()}`,
        displayName: `Test ${mode}`,
        providerMode: mode,
      });
      expect(provider.providerMode).toBe(mode);
    }
  });

  it('should reject invalid provider mode on create', () => {
    expect(() =>
      repo.create({
        providerType: 'TEST',
        name: 'test-invalid',
        displayName: 'Test Invalid',
        providerMode: 'INVALID_MODE' as never,
      }),
    ).toThrow();
  });

  it('should reject invalid provider mode on update', () => {
    const provider = repo.create({
      providerType: 'TEST',
      name: 'test-update-mode',
      displayName: 'Test',
    });
    expect(() =>
      repo.update(provider.id, {
        providerMode: 'INVALID' as never,
      }),
    ).toThrow();
  });

  // ---- Find by Name ----

  it('should find provider by unique name', () => {
    repo.create({
      providerType: 'OPENAI',
      name: 'openai-main',
      displayName: 'OpenAI',
    });

    const found = repo.findByName('openai-main');
    expect(found).not.toBeNull();
    expect(found!.displayName).toBe('OpenAI');
  });

  it('should return null for non-existent name', () => {
    const found = repo.findByName('non-existent');
    expect(found).toBeNull();
  });

  // ---- Find by Provider Type ----

  it('should find providers by type', () => {
    repo.create({ providerType: 'OPENAI', name: 'openai-1', displayName: 'OpenAI 1' });
    repo.create({ providerType: 'OPENAI', name: 'openai-2', displayName: 'OpenAI 2' });
    repo.create({ providerType: 'MINIMAX', name: 'minimax-1', displayName: 'MiniMax 1' });

    const openai = repo.findByProviderType('OPENAI');
    expect(openai).toHaveLength(2);

    const minimax = repo.findByProviderType('MINIMAX');
    expect(minimax).toHaveLength(1);
  });

  // ---- Enabled Filtering ----

  it('should find all enabled providers', () => {
    repo.create({
      providerType: 'OPENAI',
      name: 'openai-enabled',
      displayName: 'OpenAI',
      enabled: true,
    });
    repo.create({
      providerType: 'MINIMAX',
      name: 'minimax-enabled',
      displayName: 'MiniMax',
      enabled: true,
    });
    repo.create({
      providerType: 'LOCAL',
      name: 'local-disabled',
      displayName: 'Local',
      enabled: false,
    });

    const enabled = repo.findAllEnabled();
    expect(enabled).toHaveLength(2);
    expect(enabled.every((p) => p.enabled)).toBe(true);
  });

  // ---- Set Enabled ----

  it('should toggle provider enabled status', () => {
    const provider = repo.create({
      providerType: 'OPENAI',
      name: 'openai-toggle',
      displayName: 'OpenAI',
      enabled: true,
    });

    repo.setEnabled(provider.id, false);
    const found = repo.findById(provider.id);
    expect(found!.enabled).toBe(false);

    repo.setEnabled(provider.id, true);
    const foundAgain = repo.findById(provider.id);
    expect(foundAgain!.enabled).toBe(true);
  });

  // ---- Update ----

  it('should update provider fields', () => {
    const provider = repo.create({
      providerType: 'OPENAI',
      name: 'openai-update',
      displayName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
    });

    const updated = repo.update(provider.id, {
      displayName: 'OpenAI (Updated)',
      baseUrl: 'https://api.openai.com/v2',
      enabled: false,
      metadata: '{"customField": true}',
    });

    expect(updated.displayName).toBe('OpenAI (Updated)');
    expect(updated.baseUrl).toBe('https://api.openai.com/v2');
    expect(updated.enabled).toBe(false);
    expect(updated.metadata).toBe('{"customField": true}');
  });

  // ---- Soft Delete ----

  it('should soft delete and restore provider', () => {
    const provider = repo.create({
      providerType: 'OPENAI',
      name: 'openai-delete',
      displayName: 'OpenAI',
    });

    repo.softDelete(provider.id);
    expect(repo.findById(provider.id)).toBeNull();

    const foundDeleted = repo.findById(provider.id, true);
    expect(foundDeleted).not.toBeNull();
    expect(foundDeleted!.deletedAt).not.toBeNull();

    repo.restore(provider.id);
    const restored = repo.findById(provider.id);
    expect(restored).not.toBeNull();
    expect(restored!.deletedAt).toBeNull();
  });

  // ---- Default Values ----

  it('should default providerMode to CLOUD and enabled to true', () => {
    const provider = repo.create({
      providerType: 'CUSTOM',
      name: 'custom-default',
      displayName: 'Custom Provider',
    });

    expect(provider.providerMode).toBe('CLOUD');
    expect(provider.enabled).toBe(true);
  });

  // ---- Duplicate Name ----

  it('should reject duplicate provider name', () => {
    repo.create({
      providerType: 'OPENAI',
      name: 'openai-dup',
      displayName: 'OpenAI',
    });

    expect(() =>
      repo.create({
        providerType: 'OPENAI',
        name: 'openai-dup',
        displayName: 'OpenAI Duplicate',
      }),
    ).toThrow();
  });

  // ---- Extensible Provider Type ----

  it('should accept extensible provider types (OPENAI_COMPATIBLE, PARTNER, CUSTOM)', () => {
    const types = ['OPENAI_COMPATIBLE', 'PARTNER', 'CUSTOM', 'LOCAL', 'MINIMAX'];
    for (const type of types) {
      const provider = repo.create({
        providerType: type,
        name: `provider-${type.toLowerCase()}`,
        displayName: `Provider ${type}`,
      });
      expect(provider.providerType).toBe(type);
    }
  });

  // ---- Metadata No Secrets ----

  it('should store metadata as JSON string (no secrets validation is application-level)', () => {
    const provider = repo.create({
      providerType: 'OPENAI',
      name: 'openai-meta',
      displayName: 'OpenAI',
      metadata: '{"region": "us-east", "timeout": 30000}',
    });

    expect(provider.metadata).toBe('{"region": "us-east", "timeout": 30000}');
    const parsed: { region: string; timeout: number } = JSON.parse(provider.metadata!);
    expect(parsed.region).toBe('us-east');
    expect(parsed.timeout).toBe(30000);
  });
});
