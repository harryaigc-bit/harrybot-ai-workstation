/**
 * Project AI Settings Service Tests
 *
 * Tests for runtime resolution of model profile references.
 * Uses sql.js (WASM SQLite) adapter for test compatibility.
 * Mocks better-sqlite3 to avoid ABI mismatch in test environment.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';

// Mock better-sqlite3 to prevent ABI mismatch at import time
vi.mock('better-sqlite3', () => {
  return { default: class {} };
});

import { ProjectRepository } from './project-repository';
import { ProjectAISettingsRepository } from './project-ai-settings-repository';
import type { CreateProjectAISettingsInput } from './project-ai-settings-repository';
import {
  AIProviderProfileRepository,
  AIModelProfileRepository,
  CredentialReferenceRepository,
} from '@hairuibo/database';
import type {
  CreateAIProviderProfileInput,
  CreateAIModelProfileInput,
  CreateCredentialReferenceInput,
} from '@hairuibo/database';
import { ProjectAISettingsService } from './project-ai-settings-service';

// ---- Schema DDL ----

const PROJECT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS t_project (
    id                    TEXT PRIMARY KEY NOT NULL,
    name                  TEXT NOT NULL,
    type                  TEXT NOT NULL,
    description           TEXT,
    aspect_ratio          TEXT,
    resolution_width      INTEGER,
    resolution_height     INTEGER,
    target_duration_sec   INTEGER,
    target_episode_count  INTEGER,
    storage_path          TEXT NOT NULL,
    project_format_version INTEGER NOT NULL DEFAULT 1,
    metadata              TEXT,
    created_at            TEXT NOT NULL,
    updated_at            TEXT NOT NULL,
    last_opened_at        TEXT,
    archived_at           TEXT,
    deleted_at            TEXT
  );

  CREATE TABLE IF NOT EXISTS t_project_ai_settings (
    id                              TEXT PRIMARY KEY NOT NULL,
    project_id                      TEXT NOT NULL UNIQUE,
    default_text_model_profile_id   TEXT,
    default_image_model_profile_id  TEXT,
    default_video_model_profile_id  TEXT,
    default_vision_model_profile_id TEXT,
    default_audio_model_profile_id  TEXT,
    routing_mode                    TEXT NOT NULL DEFAULT 'DEFAULT',
    metadata                        TEXT,
    created_at                      TEXT NOT NULL,
    updated_at                      TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
  );
`;

const REGISTRY_SCHEMA = `
  CREATE TABLE IF NOT EXISTS t_registered_project (
    id                TEXT PRIMARY KEY NOT NULL,
    project_id        TEXT NOT NULL UNIQUE,
    project_path      TEXT NOT NULL,
    last_known_status TEXT NOT NULL DEFAULT 'active',
    last_seen_at      TEXT NOT NULL,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    deleted_at        TEXT
  );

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

  CREATE TABLE IF NOT EXISTS t_credential_reference (
    id              TEXT PRIMARY KEY NOT NULL,
    provider_id     TEXT NOT NULL,
    credential_type TEXT NOT NULL,
    credential_ref  TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'PENDING',
    metadata        TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at      TEXT
  );
`;

// ---- Helpers ----

let projectDb: BetterSqlite3Database;
let registryDb: BetterSqlite3Database;
let service: ProjectAISettingsService;

function createTestProject(db: BetterSqlite3Database, name = 'Test Project') {
  const repo = new ProjectRepository(db as any);
  return repo.create({ name, type: 'MOVIE', storagePath: `/test/${crypto.randomUUID()}` });
}

function createTestAISettings(
  db: BetterSqlite3Database,
  projectId: string,
  overrides: Partial<CreateProjectAISettingsInput> = {},
) {
  const repo = new ProjectAISettingsRepository(db as any);
  return repo.create({ projectId, ...overrides });
}

function createTestProvider(
  db: BetterSqlite3Database,
  opts: Partial<CreateAIProviderProfileInput> = {},
) {
  const repo = new AIProviderProfileRepository(db as any);
  return repo.create({
    providerType: opts.providerType ?? 'OPENAI_COMPATIBLE',
    name: opts.name ?? `provider-${crypto.randomUUID().slice(0, 8)}`,
    displayName: opts.displayName ?? 'Test Provider',
    baseUrl: opts.baseUrl ?? 'https://api.openai.com',
    providerMode: opts.providerMode ?? 'CLOUD',
    enabled: opts.enabled ?? true,
  });
}

function createTestModel(
  db: BetterSqlite3Database,
  opts: Partial<CreateAIModelProfileInput> & { providerId: string },
) {
  const repo = new AIModelProfileRepository(db as any);
  return repo.create({
    providerId: opts.providerId,
    modelId: opts.modelId ?? `model-${crypto.randomUUID().slice(0, 8)}`,
    displayName: opts.displayName ?? 'Test Model',
    enabled: opts.enabled ?? true,
    capabilities: opts.capabilities ?? ['TEXT_GENERATION'],
  });
}

function createTestCredential(
  db: BetterSqlite3Database,
  opts: Partial<CreateCredentialReferenceInput> & { providerId: string },
) {
  const repo = new CredentialReferenceRepository(db as any);
  return repo.create({
    providerId: opts.providerId,
    credentialType: opts.credentialType ?? 'API_KEY',
    credentialRef: opts.credentialRef ?? `cred-ref-${crypto.randomUUID().slice(0, 8)}`,
    status: opts.status ?? 'VERIFIED',
  });
}

// ---- Tests ----

describe('ProjectAISettingsService', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    projectDb = createTestDatabase();
    projectDb.exec(PROJECT_SCHEMA);
    registryDb = createTestDatabase();
    registryDb.exec(REGISTRY_SCHEMA);
    service = new ProjectAISettingsService();
  });

  afterEach(() => {
    try {
      projectDb.close();
    } catch {
      /* best-effort */
    }
    try {
      registryDb.close();
    } catch {
      /* best-effort */
    }
  });

  describe('get', () => {
    it('should return null when project has no AI settings', () => {
      const project = createTestProject(projectDb);
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result).toBeNull();
    });

    it('should return NOT_CONFIGURED for all categories when no models set', () => {
      const project = createTestProject(projectDb);
      createTestAISettings(projectDb, project.id);
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result).not.toBeNull();
      expect(result!.settings.projectId).toBe(project.id);
      expect(result!.resolvedModels).toHaveLength(5);
      expect(result!.allResolved).toBe(true);
      expect(result!.attentionCategories).toHaveLength(0);
      for (const rm of result!.resolvedModels) {
        expect(rm.state).toBe('NOT_CONFIGURED');
      }
    });

    it('should return RESOLVED when model profile exists, provider enabled, and credential verified', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb);
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestCredential(registryDb, { providerId: provider.id });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      const textModel = result!.resolvedModels.find((r) => r.category === 'text');
      expect(textModel?.state).toBe('RESOLVED');
      expect(textModel?.modelName).toBe('Test Model');
      expect(textModel?.providerName).toBe('Test Provider');
    });

    it('should return RESOLVED for LOCAL provider without credential', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb, {
        displayName: 'Ollama Local',
        providerMode: 'LOCAL',
      });
      const model = createTestModel(registryDb, {
        providerId: provider.id,
        displayName: 'Local Model',
      });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result!.resolvedModels.find((r) => r.category === 'text')?.state).toBe('RESOLVED');
    });

    it('should return MISSING when model profile UUID not found', () => {
      const project = createTestProject(projectDb);
      createTestAISettings(projectDb, project.id, {
        defaultTextModelProfileId: 'nonexistent-uuid',
      });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result!.resolvedModels.find((r) => r.category === 'text')?.state).toBe('MISSING');
      expect(result!.attentionCategories).toContain('text');
    });

    it('should return DISABLED when model profile is disabled', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb);
      const model = createTestModel(registryDb, {
        providerId: provider.id,
        displayName: 'Disabled Model',
        enabled: false,
      });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      const textModel = result!.resolvedModels.find((r) => r.category === 'text');
      expect(textModel?.state).toBe('DISABLED');
      expect(textModel?.modelName).toBe('Disabled Model');
    });

    it('should return PROVIDER_UNAVAILABLE when provider is disabled', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb, {
        displayName: 'Disabled Provider',
        enabled: false,
      });
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result!.resolvedModels.find((r) => r.category === 'text')?.state).toBe(
        'PROVIDER_UNAVAILABLE',
      );
    });

    it('should return PROVIDER_UNAVAILABLE when CLOUD provider has no verified credential', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb, {
        displayName: 'No-Cred Provider',
        providerMode: 'CLOUD',
      });
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      const textModel = result!.resolvedModels.find((r) => r.category === 'text');
      expect(textModel?.state).toBe('PROVIDER_UNAVAILABLE');
      expect(textModel?.reason).toContain('No verified credential');
    });

    it('should return PROVIDER_UNAVAILABLE when credential exists but not verified', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb, { displayName: 'Pending-Cred Provider' });
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestCredential(registryDb, { providerId: provider.id, status: 'PENDING' });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result!.resolvedModels.find((r) => r.category === 'text')?.state).toBe(
        'PROVIDER_UNAVAILABLE',
      );
    });

    it('should not block Project Open for MISSING model (non-blocking)', () => {
      const project = createTestProject(projectDb);
      createTestAISettings(projectDb, project.id, {
        defaultTextModelProfileId: 'nonexistent-uuid',
        defaultImageModelProfileId: 'nonexistent-uuid-2',
      });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result).not.toBeNull();
      expect(result!.attentionCategories).toContain('text');
      expect(result!.attentionCategories).toContain('image');
      expect(result!.allResolved).toBe(false);
    });
  });

  describe('update', () => {
    it('should update AI settings routing mode', () => {
      const project = createTestProject(projectDb);
      createTestAISettings(projectDb, project.id);
      const updated = service.update(projectDb as any, project.id, { routingMode: 'DEFAULT' });
      expect(updated.routingMode).toBe('DEFAULT');
    });
  });

  describe('clearModel', () => {
    it('should clear a specific model profile reference', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb);
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestCredential(registryDb, { providerId: provider.id });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const updated = service.clearModel(projectDb as any, project.id, 'text');
      expect(updated.defaultTextModelProfileId).toBeNull();
    });
  });

  describe('validateModelReferences', () => {
    it('should return valid=true when all configured models are RESOLVED', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb);
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestCredential(registryDb, { providerId: provider.id });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.validateModelReferences(
        projectDb as any,
        registryDb as any,
        project.id,
      );
      expect(result.valid).toBe(true);
      expect(result.invalidCategories).toHaveLength(0);
    });

    it('should return valid=false when model is MISSING', () => {
      const project = createTestProject(projectDb);
      createTestAISettings(projectDb, project.id, {
        defaultTextModelProfileId: 'nonexistent-uuid',
      });
      const result = service.validateModelReferences(
        projectDb as any,
        registryDb as any,
        project.id,
      );
      expect(result.valid).toBe(false);
      expect(result.invalidCategories).toContain('text');
    });

    it('should return valid=true when models are NOT_CONFIGURED', () => {
      const project = createTestProject(projectDb);
      createTestAISettings(projectDb, project.id);
      const result = service.validateModelReferences(
        projectDb as any,
        registryDb as any,
        project.id,
      );
      expect(result.valid).toBe(true);
    });

    it('should return valid=false when provider is disabled', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb, { enabled: false });
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.validateModelReferences(
        projectDb as any,
        registryDb as any,
        project.id,
      );
      expect(result.valid).toBe(false);
      expect(result.invalidCategories).toContain('text');
    });
  });

  describe('resolveProjectDefaults', () => {
    it('should return NOT_CONFIGURED for all categories when no AI settings exist', () => {
      const project = createTestProject(projectDb);
      const result = service.resolveProjectDefaults(
        projectDb as any,
        registryDb as any,
        project.id,
      );
      expect(result).toHaveLength(5);
      for (const rm of result) {
        expect(rm.state).toBe('NOT_CONFIGURED');
      }
    });

    it('should resolve each category independently', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb);
      const textModel = createTestModel(registryDb, {
        providerId: provider.id,
        displayName: 'Text Model',
      });
      createTestCredential(registryDb, { providerId: provider.id });
      createTestAISettings(projectDb, project.id, {
        defaultTextModelProfileId: textModel.id,
        defaultImageModelProfileId: 'nonexistent-image-model',
      });
      const result = service.resolveProjectDefaults(
        projectDb as any,
        registryDb as any,
        project.id,
      );
      expect(result.find((r) => r.category === 'text')?.state).toBe('RESOLVED');
      expect(result.find((r) => r.category === 'image')?.state).toBe('MISSING');
    });
  });

  describe('Project A/B isolation', () => {
    it('should resolve models independently for different projects', () => {
      const projectA = createTestProject(projectDb, 'Project A');
      const projectB = createTestProject(projectDb, 'Project B');
      const provider = createTestProvider(registryDb);
      const modelA = createTestModel(registryDb, {
        providerId: provider.id,
        displayName: 'Model A',
      });
      createTestCredential(registryDb, { providerId: provider.id });
      createTestAISettings(projectDb, projectA.id, { defaultTextModelProfileId: modelA.id });
      createTestAISettings(projectDb, projectB.id);
      const resultA = service.get(projectDb as any, registryDb as any, projectA.id);
      const resultB = service.get(projectDb as any, registryDb as any, projectB.id);
      expect(resultA!.resolvedModels.find((r) => r.category === 'text')?.state).toBe('RESOLVED');
      expect(resultB!.resolvedModels.find((r) => r.category === 'text')?.state).toBe(
        'NOT_CONFIGURED',
      );
    });
  });

  describe('Backup/Restore with provider missing', () => {
    it('should still return result when provider is missing (non-blocking)', () => {
      const project = createTestProject(projectDb);
      createTestAISettings(projectDb, project.id, {
        defaultTextModelProfileId: 'missing-provider-model',
        defaultVideoModelProfileId: 'another-missing-model',
      });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result).not.toBeNull();
      expect(result!.attentionCategories).toHaveLength(2);
    });
  });

  describe('Credential resolution edge cases', () => {
    it('should return RESOLVED when CLOUD provider has VERIFIED credential', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb, { providerMode: 'CLOUD' });
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestCredential(registryDb, { providerId: provider.id, status: 'VERIFIED' });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result!.resolvedModels.find((r) => r.category === 'text')?.state).toBe('RESOLVED');
    });

    it('should return PROVIDER_UNAVAILABLE when CLOUD provider has INVALID credential', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb, { providerMode: 'CLOUD' });
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestCredential(registryDb, { providerId: provider.id, status: 'INVALID' });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result!.resolvedModels.find((r) => r.category === 'text')?.state).toBe(
        'PROVIDER_UNAVAILABLE',
      );
    });

    it('should return RESOLVED when PRIVATE provider has VERIFIED credential', () => {
      const project = createTestProject(projectDb);
      const provider = createTestProvider(registryDb, { providerMode: 'PRIVATE' });
      const model = createTestModel(registryDb, { providerId: provider.id });
      createTestCredential(registryDb, { providerId: provider.id, status: 'VERIFIED' });
      createTestAISettings(projectDb, project.id, { defaultTextModelProfileId: model.id });
      const result = service.get(projectDb as any, registryDb as any, project.id);
      expect(result!.resolvedModels.find((r) => r.category === 'text')?.state).toBe('RESOLVED');
    });
  });
});
