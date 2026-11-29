/**
 * M02 AI Provider Model Foundation Migration Tests
 *
 * Tests verify the m02_ai_provider_model_foundation migration creates
 * all required tables and indexes correctly.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';

describe('M02 AI Provider Model Foundation Migration', () => {
  let db: BetterSqlite3Database;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
  });

  afterEach(() => {
    db.close();
  });

  it('should have m02_ai_provider_model_foundation migration in APP_REGISTRY scope', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
    const m02 = migrations.find((m) => m.id === 'm02_ai_provider_model_foundation');
    expect(m02).toBeDefined();
    expect(m02!.description).toContain('AIProviderProfile');
    expect(m02!.description).toContain('AIModelProfile');
    expect(m02!.description).toContain('CredentialReference');
  });

  it('should apply migration and create all three AI tables', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
    const result = runner.run(db as any, migrations);

    // Every registry migration is applied (001 + m02 + m03 + later additive ones, e.g. Pre-M14 DEC-03)
    expect(result.applied).toHaveLength(migrations.length);
    expect(result.errors).toHaveLength(0);
    // the three historical registry migrations stay first, in their sealed order
    // (the byte-level ledger is historical-migration-ledger.test.ts)
    expect(result.applied.slice(0, 3).map((m) => m.id)).toEqual([
      '001',
      'm02_ai_provider_model_foundation',
      'm03_registered_project_recent_metadata',
    ]);

    // Verify tables exist
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    expect(tableNames).toContain('t_ai_provider_profile');
    expect(tableNames).toContain('t_ai_model_profile');
    expect(tableNames).toContain('t_credential_reference');
    expect(tableNames).toContain('t_registered_project');
    expect(tableNames).toContain('t_app_setting');
    expect(tableNames).toContain('_migrations');
  });

  it('should create correct indexes for AI tables', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
    runner.run(db as any, migrations);

    const indexes = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name",
      )
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    // Provider indexes
    expect(indexNames).toContain('idx_ai_provider_type');
    expect(indexNames).toContain('idx_ai_provider_enabled');
    expect(indexNames).toContain('idx_ai_provider_deleted');

    // Model indexes
    expect(indexNames).toContain('idx_ai_model_family');
    expect(indexNames).toContain('idx_ai_model_enabled');
    expect(indexNames).toContain('idx_ai_model_deleted');

    // Credential indexes
    expect(indexNames).toContain('idx_credential_provider');
    expect(indexNames).toContain('idx_credential_status');
    expect(indexNames).toContain('idx_credential_deleted');
  });

  it('should create provider profile with correct schema', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
    runner.run(db as any, migrations);

    // Insert and verify a provider
    db.prepare(
      `
      INSERT INTO t_ai_provider_profile (id, provider_type, name, display_name, provider_mode, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
    `,
    ).run('test-id', 'OPENAI', 'test-provider', 'Test Provider', 'CLOUD');

    const row = db
      .prepare('SELECT * FROM t_ai_provider_profile WHERE id = ?')
      .get('test-id') as Record<string, unknown>;
    expect(row['provider_type']).toBe('OPENAI');
    expect(row['name']).toBe('test-provider');
    expect(row['display_name']).toBe('Test Provider');
    expect(row['provider_mode']).toBe('CLOUD');
    expect(row['enabled']).toBe(1);
    expect(row['base_url']).toBeNull();
    expect(row['metadata']).toBeNull();
  });

  it('should create model profile with correct schema and unique constraint', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
    runner.run(db as any, migrations);

    // Insert provider first
    db.prepare(
      `
      INSERT INTO t_ai_provider_profile (id, provider_type, name, display_name, provider_mode, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
    `,
    ).run('provider-1', 'OPENAI', 'openai', 'OpenAI', 'CLOUD');

    // Insert model
    db.prepare(
      `
      INSERT INTO t_ai_model_profile (id, provider_id, model_id, display_name, capabilities, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `,
    ).run('model-1', 'provider-1', 'gpt-4o', 'GPT-4o', '["TEXT_GENERATION"]');

    const row = db
      .prepare('SELECT * FROM t_ai_model_profile WHERE id = ?')
      .get('model-1') as Record<string, unknown>;
    expect(row['provider_id']).toBe('provider-1');
    expect(row['model_id']).toBe('gpt-4o');
    expect(row['capabilities']).toBe('["TEXT_GENERATION"]');

    // Unique constraint on (provider_id, model_id)
    expect(() => {
      db.prepare(
        `
        INSERT INTO t_ai_model_profile (id, provider_id, model_id, display_name, capabilities, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      `,
      ).run('model-2', 'provider-1', 'gpt-4o', 'GPT-4o Dup', '[]');
    }).toThrow();
  });

  it('should create credential reference with correct schema', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
    runner.run(db as any, migrations);

    // Insert provider first
    db.prepare(
      `
      INSERT INTO t_ai_provider_profile (id, provider_type, name, display_name, provider_mode, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
    `,
    ).run('provider-1', 'OPENAI', 'openai', 'OpenAI', 'CLOUD');

    // Insert credential
    db.prepare(
      `
      INSERT INTO t_credential_reference (id, provider_id, credential_type, credential_ref, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `,
    ).run('cred-1', 'provider-1', 'API_KEY', 'os-credential://openai-key', 'PENDING');

    const row = db
      .prepare('SELECT * FROM t_credential_reference WHERE id = ?')
      .get('cred-1') as Record<string, unknown>;
    expect(row['provider_id']).toBe('provider-1');
    expect(row['credential_type']).toBe('API_KEY');
    expect(row['credential_ref']).toBe('os-credential://openai-key');
    expect(row['status']).toBe('PENDING');
  });

  it('should cascade delete models and credentials when provider is deleted', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
    runner.run(db as any, migrations);

    // Insert provider, model, credential
    db.prepare(
      `
      INSERT INTO t_ai_provider_profile (id, provider_type, name, display_name, provider_mode, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
    `,
    ).run('provider-1', 'OPENAI', 'openai', 'OpenAI', 'CLOUD');

    db.prepare(
      `
      INSERT INTO t_ai_model_profile (id, provider_id, model_id, display_name, capabilities, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `,
    ).run('model-1', 'provider-1', 'gpt-4o', 'GPT-4o', '[]');

    db.prepare(
      `
      INSERT INTO t_credential_reference (id, provider_id, credential_type, credential_ref, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `,
    ).run('cred-1', 'provider-1', 'API_KEY', 'ref', 'PENDING');

    // Delete provider
    db.prepare('DELETE FROM t_ai_provider_profile WHERE id = ?').run('provider-1');

    // Models and credentials should be cascade deleted
    const models = db
      .prepare('SELECT * FROM t_ai_model_profile WHERE provider_id = ?')
      .all('provider-1');
    expect(models).toHaveLength(0);

    const creds = db
      .prepare('SELECT * FROM t_credential_reference WHERE provider_id = ?')
      .all('provider-1');
    expect(creds).toHaveLength(0);
  });

  it('should be idempotent (skip already-applied migrations)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);

    // Run once
    const result1 = runner.run(db as any, migrations);
    expect(result1.applied).toHaveLength(migrations.length);

    // Run again
    const result2 = runner.run(db as any, migrations);
    expect(result2.applied).toHaveLength(0);
    expect(result2.skipped).toHaveLength(migrations.length);
  });
});
