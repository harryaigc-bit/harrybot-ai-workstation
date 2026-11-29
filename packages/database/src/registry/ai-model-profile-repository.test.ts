/**
 * AI Model Profile Repository Tests
 *
 * M02 AI Provider / Model / Capability Foundation
 * Tests cover: CRUD, capability validation, parameter schema, findByCapability, soft delete
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { AIModelProfileRepository } from './ai-model-profile-repository';
import type { AIModelCapability } from '@hairuibo/shared-types';

/** Create an in-memory database with provider and model tables */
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

    CREATE TABLE IF NOT EXISTS t_ai_model_profile (
      id                      TEXT PRIMARY KEY NOT NULL,
      provider_id             TEXT NOT NULL,
      model_id                TEXT NOT NULL,
      display_name            TEXT NOT NULL,
      model_family            TEXT,
      enabled                 INTEGER NOT NULL DEFAULT 1,
      capabilities            TEXT NOT NULL DEFAULT '[]',
      parameter_schema        TEXT,
      limits                  TEXT,
      pricing_metadata        TEXT,
      quality_metadata        TEXT,
      routing_metadata        TEXT,
      context_window          INTEGER,
      max_output_tokens       INTEGER,
      supports_streaming      INTEGER,
      supports_tools          INTEGER,
      supports_structured_output INTEGER,
      created_at              TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at              TEXT,
      FOREIGN KEY (provider_id) REFERENCES t_ai_provider_profile(id) ON DELETE CASCADE,
      UNIQUE (provider_id, model_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ai_model_family ON t_ai_model_profile(model_family);
    CREATE INDEX IF NOT EXISTS idx_ai_model_enabled ON t_ai_model_profile(enabled);
    CREATE INDEX IF NOT EXISTS idx_ai_model_deleted ON t_ai_model_profile(deleted_at);
  `);
  return db;
}

describe('AIModelProfileRepository', () => {
  let db: BetterSqlite3Database;
  let repo: AIModelProfileRepository;
  let providerId: string;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new AIModelProfileRepository(db as any);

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

  it('should create and retrieve a model profile', () => {
    const model = repo.create({
      providerId,
      modelId: 'gpt-4o',
      displayName: 'GPT-4o',
      modelFamily: 'gpt-4',
      capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT', 'STREAMING'],
      contextWindow: 128000,
      maxOutputTokens: 16384,
      supportsStreaming: true,
      supportsTools: true,
      supportsStructuredOutput: true,
    });

    expect(model.id).toBeTruthy();
    expect(model.providerId).toBe(providerId);
    expect(model.modelId).toBe('gpt-4o');
    expect(model.displayName).toBe('GPT-4o');
    expect(model.modelFamily).toBe('gpt-4');
    expect(model.enabled).toBe(true);
    expect(model.contextWindow).toBe(128000);
    expect(model.maxOutputTokens).toBe(16384);
    expect(model.supportsStreaming).toBe(true);
    expect(model.supportsTools).toBe(true);
    expect(model.supportsStructuredOutput).toBe(true);
  });

  // ---- Capability Validation ----

  it('should validate capabilities against AIModelCapability enum', () => {
    const model = repo.create({
      providerId,
      modelId: 'gpt-4o-mini',
      displayName: 'GPT-4o Mini',
      capabilities: ['TEXT_GENERATION', 'TOOL_CALLING'],
    });

    const caps = repo.parseCapabilities(model);
    expect(caps).toContain('TEXT_GENERATION');
    expect(caps).toContain('TOOL_CALLING');
  });

  it('should reject invalid capability on create', () => {
    expect(() =>
      repo.create({
        providerId,
        modelId: 'invalid-model',
        displayName: 'Invalid Model',
        capabilities: [
          'TEXT_GENERATION',
          'INVALID_CAPABILITY',
        ] as unknown as readonly AIModelCapability[],
      }),
    ).toThrow();
  });

  it('should reject invalid capability on update', () => {
    const model = repo.create({
      providerId,
      modelId: 'update-caps',
      displayName: 'Update Caps',
      capabilities: ['TEXT_GENERATION'],
    });

    expect(() =>
      repo.update(model.id, {
        capabilities: ['INVALID_CAP'] as unknown as readonly AIModelCapability[],
      }),
    ).toThrow();
  });

  // ---- Parameter Schema ----

  it('should store and validate parameterSchema as JSON', () => {
    const schema = JSON.stringify([
      {
        key: 'temperature',
        label: 'Temperature',
        type: 'number',
        minimum: 0,
        maximum: 2,
        step: 0.1,
      },
      { key: 'maxTokens', label: 'Max Tokens', type: 'integer', minimum: 1, maximum: 128000 },
    ]);

    const model = repo.create({
      providerId,
      modelId: 'gpt-4o-schema',
      displayName: 'GPT-4o Schema',
      parameterSchema: schema,
    });

    expect(model.parameterSchema).toBe(schema);
    const parsed: { key: string }[] = JSON.parse(model.parameterSchema!);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]!.key).toBe('temperature');
  });

  it('should reject invalid parameterSchema JSON', () => {
    expect(() =>
      repo.create({
        providerId,
        modelId: 'bad-schema',
        displayName: 'Bad Schema',
        parameterSchema: 'not valid json {{{',
      }),
    ).toThrow();
  });

  // ---- Find by Provider ----

  it('should find models by provider ID', () => {
    repo.create({ providerId, modelId: 'gpt-4o', displayName: 'GPT-4o' });
    repo.create({ providerId, modelId: 'gpt-4o-mini', displayName: 'GPT-4o Mini' });

    const models = repo.findByProviderId(providerId);
    expect(models).toHaveLength(2);
  });

  // ---- Find by Provider and Model ID ----

  it('should find model by provider ID and model ID', () => {
    repo.create({ providerId, modelId: 'gpt-4o', displayName: 'GPT-4o' });

    const found = repo.findByProviderAndModelId(providerId, 'gpt-4o');
    expect(found).not.toBeNull();
    expect(found!.modelId).toBe('gpt-4o');
  });

  it('should return null for non-existent provider+model combo', () => {
    const found = repo.findByProviderAndModelId(providerId, 'non-existent');
    expect(found).toBeNull();
  });

  // ---- Find by Capability ----

  it('should find enabled models by capability', () => {
    repo.create({
      providerId,
      modelId: 'gpt-4o',
      displayName: 'GPT-4o',
      capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT', 'STREAMING'],
      enabled: true,
    });

    repo.create({
      providerId,
      modelId: 'dall-e-3',
      displayName: 'DALL-E 3',
      capabilities: ['IMAGE_GENERATION'],
      enabled: true,
    });

    const textModels = repo.findByCapability('TEXT_GENERATION');
    expect(textModels).toHaveLength(1);
    expect(textModels[0]!.modelId).toBe('gpt-4o');

    const imageModels = repo.findByCapability('IMAGE_GENERATION');
    expect(imageModels).toHaveLength(1);
    expect(imageModels[0]!.modelId).toBe('dall-e-3');
  });

  it('should not find disabled models in capability search', () => {
    repo.create({
      providerId,
      modelId: 'disabled-model',
      displayName: 'Disabled Model',
      capabilities: ['TEXT_GENERATION'],
      enabled: false,
    });

    const textModels = repo.findByCapability('TEXT_GENERATION');
    expect(textModels).toHaveLength(0);
  });

  // ---- Find by Model Family ----

  it('should find models by model family', () => {
    repo.create({ providerId, modelId: 'gpt-4o', displayName: 'GPT-4o', modelFamily: 'gpt-4' });
    repo.create({
      providerId,
      modelId: 'gpt-4-turbo',
      displayName: 'GPT-4 Turbo',
      modelFamily: 'gpt-4',
    });
    repo.create({
      providerId,
      modelId: 'gpt-3.5-turbo',
      displayName: 'GPT-3.5 Turbo',
      modelFamily: 'gpt-3.5',
    });

    const gpt4 = repo.findByModelFamily('gpt-4');
    expect(gpt4).toHaveLength(2);
  });

  // ---- Find All Enabled ----

  it('should find all enabled models', () => {
    repo.create({ providerId, modelId: 'enabled-1', displayName: 'Enabled 1', enabled: true });
    repo.create({ providerId, modelId: 'enabled-2', displayName: 'Enabled 2', enabled: true });
    repo.create({ providerId, modelId: 'disabled-1', displayName: 'Disabled 1', enabled: false });

    const enabled = repo.findAllEnabled();
    expect(enabled).toHaveLength(2);
  });

  // ---- Parse Capabilities ----

  it('should parse capabilities JSON to typed array', () => {
    const model = repo.create({
      providerId,
      modelId: 'parse-caps',
      displayName: 'Parse Caps',
      capabilities: ['TEXT_GENERATION', 'VISION_IMAGE', 'STREAMING'],
    });

    const caps = repo.parseCapabilities(model);
    expect(caps).toEqual(['TEXT_GENERATION', 'VISION_IMAGE', 'STREAMING']);
  });

  it('should handle empty capabilities gracefully', () => {
    const model = repo.create({
      providerId,
      modelId: 'no-caps',
      displayName: 'No Caps',
    });

    const caps = repo.parseCapabilities(model);
    expect(caps).toEqual([]);
  });

  // ---- Soft Delete ----

  it('should soft delete and restore model', () => {
    const model = repo.create({
      providerId,
      modelId: 'delete-test',
      displayName: 'Delete Test',
    });

    repo.softDelete(model.id);
    expect(repo.findById(model.id)).toBeNull();
    expect(repo.findByProviderId(providerId)).toHaveLength(0);

    repo.restore(model.id);
    expect(repo.findById(model.id)).not.toBeNull();
  });

  // ---- Set Enabled ----

  it('should toggle model enabled status', () => {
    const model = repo.create({
      providerId,
      modelId: 'toggle-test',
      displayName: 'Toggle Test',
      enabled: true,
    });

    repo.setEnabled(model.id, false);
    expect(repo.findById(model.id)!.enabled).toBe(false);

    repo.setEnabled(model.id, true);
    expect(repo.findById(model.id)!.enabled).toBe(true);
  });

  // ---- Unique Constraint ----

  it('should reject duplicate provider+modelId combo', () => {
    repo.create({
      providerId,
      modelId: 'gpt-4o',
      displayName: 'GPT-4o',
    });

    expect(() =>
      repo.create({
        providerId,
        modelId: 'gpt-4o',
        displayName: 'GPT-4o Duplicate',
      }),
    ).toThrow();
  });

  // ---- Limits and Metadata JSON ----

  it('should store limits, pricing, quality, routing metadata as JSON', () => {
    const model = repo.create({
      providerId,
      modelId: 'meta-model',
      displayName: 'Meta Model',
      limits: '{"maxTokens": 128000, "rateLimits": {"rpm": 500}}',
      pricingMetadata: '{"inputPer1k": 0.005, "outputPer1k": 0.015}',
      qualityMetadata: '{"reasoning": 0.9, "coding": 0.95}',
      routingMetadata: '{"priority": 1, "region": "us-east"}',
    });

    expect(model.limits!).toBeTruthy();
    expect(model.pricingMetadata!).toBeTruthy();
    expect(model.qualityMetadata!).toBeTruthy();
    expect(model.routingMetadata!).toBeTruthy();
  });
});
