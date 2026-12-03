/**
 * Pre-M14 G-03 — AiProviderSettingsService against the REAL APP_REGISTRY schema
 * (production migrations), with an in-memory vault standing in for OS secure storage.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { AI_ERROR_CODES } from '@hairuibo/error-codes';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import { CredentialReferenceRepository } from '../registry/credential-reference-repository';
import {
  AiProviderSettingsService,
  credentialHandleFor,
  validateProviderBaseUrl,
  normalizePromptApiBaseUrl,
  type CredentialVault,
} from './ai-provider-settings-service';

class MemoryVault implements CredentialVault {
  available = true;
  readonly files = new Map<string, string>();
  isAvailable(): boolean {
    return this.available;
  }
  store(secret: string): string {
    const handle = credentialHandleFor(crypto.randomUUID());
    this.files.set(handle, `enc(${Buffer.from(secret).toString('base64')})`);
    return handle;
  }
  read(handle: string): string | null {
    const stored = this.files.get(handle);
    if (stored === undefined) return null;
    return Buffer.from(stored.slice(4, -1), 'base64').toString('utf8');
  }
  remove(handle: string): void {
    this.files.delete(handle);
  }
}

const SECRET = 'sk-test-SECRET-1234567890';

describe('AiProviderSettingsService (G-03)', () => {
  let db: Database.Database;
  let vault: MemoryVault;
  let service: AiProviderSettingsService;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const result = new MigrationRunner().run(
      db,
      getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY),
    );
    expect(result.errors).toEqual([]);
    vault = new MemoryVault();
    service = new AiProviderSettingsService(db, vault);
  });

  it('keeps the prompt key on the same origin and detaches it before switching to Ollama', () => {
    const config = {baseUrl: 'https://api.example.com/v1', modelName: 'example'};
    const provider = service.savePromptApi(config);
    service.setCredential(provider.providerId, SECRET);
    service.savePromptApi({...config, modelName: 'second'});
    expect(service.getTestContext(provider.providerId).secret).toBe(SECRET);
    service.savePromptApi({...config, baseUrl: 'http://localhost:11434/v1', local: true});
    expect(service.getTestContext(provider.providerId).secret).toBeNull();
    expect(vault.files.size).toBe(0);
  });

  it('detaches the video credential on a change of origin', () => {
    const config = { displayName: 'Video', providerType: 'CUSTOM', baseUrl: 'https://one.example/video' };
    const provider = service.saveVideoProvider(config);
    service.setCredential(provider.providerId, SECRET);
    service.saveVideoProvider({...config, providerId: provider.providerId, baseUrl: 'https://two.example/video'});
    expect(service.getTestContext(provider.providerId).secret).toBeNull();
  });

  describe('base URL rules', () => {
    it('accepts https, and http only for a LOCAL loopback provider', () => {
      expect(validateProviderBaseUrl('https://api.example.com/v1/', 'CLOUD')).toBe(
        'https://api.example.com/v1',
      );
      expect(validateProviderBaseUrl('http://127.0.0.1:1234/v1', 'LOCAL')).toBe(
        'http://127.0.0.1:1234/v1',
      );
      expect(validateProviderBaseUrl('http://localhost:11434', 'LOCAL')).toBe(
        'http://localhost:11434',
      );
    });

    it.each([
      ['', 'CLOUD'],
      ['not a url', 'CLOUD'],
      ['https://localhost', 'CLOUD'],
      ['https://192.168.1.5', 'CLOUD'],
      ['https://[::1]', 'CLOUD'],
      ['http://api.example.com/v1', 'CLOUD'],
      ['http://127.0.0.1:1/v1', 'CLOUD'],
      ['http://192.168.1.5:1234/v1', 'LOCAL'],
      ['https://api.example.com.evil.test@127.0.0.1/', 'CLOUD'],
      ['https://user:pass@api.example.com/v1', 'CLOUD'],
      ['https://api.example.com/v1?key=abc', 'CLOUD'],
      ['https://api.example.com/v1#frag', 'CLOUD'],
      ['ftp://api.example.com', 'CLOUD'],
      ['file:///etc/passwd', 'CLOUD'],
      [`https://${'a'.repeat(400)}.com`, 'CLOUD'],
    ] as const)('refuses address #%#', (url, mode) => {
      expect(() => validateProviderBaseUrl(url, mode)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_BASE_URL_INVALID }),
      );
    });
  });

  describe('Prompt API base URL', () => {
    it('allows an intranet endpoint when configured as a private deployment', () => {
      const base = 'https://192.168.1.5/v1';
      expect(normalizePromptApiBaseUrl(base, 'PRIVATE')).toBe(base);
      for (const mode of ['PARTNER', 'CUSTOM'] as const) {
        expect(() => normalizePromptApiBaseUrl(base, mode)).toThrow();
      }
    });

    it.each([
      ['https://modelservice.jdcloud.com/v1', 'https://modelservice.jdcloud.com/v1'],
      ['https://modelservice.jdcloud.com/v1/', 'https://modelservice.jdcloud.com/v1'],
      [
        'https://modelservice.jdcloud.com/v1/chat/completions',
        'https://modelservice.jdcloud.com/v1',
      ],
      [
        'https://modelservice.jdcloud.com/v1/chat/completions/',
        'https://modelservice.jdcloud.com/v1',
      ],
      ['https://modelservice.jdcloud.com/v1/messages', 'https://modelservice.jdcloud.com/v1'],
      ['https://modelservice.jdcloud.com/v1/models', 'https://modelservice.jdcloud.com/v1'],
      ['https://api.example.com', 'https://api.example.com'],
      ['https://api.example.com/custom/v2/chat/completions', 'https://api.example.com/custom/v2'],
    ])('reduces the pasted call address %s to its Base URL', (raw, expected) => {
      expect(normalizePromptApiBaseUrl(raw, 'CLOUD')).toBe(expected);
    });

    it('keeps every safety rule of the base URL validation', () => {
      expect(() =>
        normalizePromptApiBaseUrl('http://api.example.com/v1/chat/completions', 'CLOUD'),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_BASE_URL_INVALID }));
      expect(() =>
        normalizePromptApiBaseUrl('https://api.example.com/v1?key=1', 'CLOUD'),
      ).toThrow();
    });

    it('stores the Base URL when the call address is saved, and keeps one provider for both spellings', () => {
      const first = service.savePromptApi({
        baseUrl: 'https://modelservice.jdcloud.com/v1/chat/completions',
        modelName: 'DeepSeek-V4.1-Flash-1017',
      });
      expect(first.baseUrl).toBe('https://modelservice.jdcloud.com/v1');
      const second = service.savePromptApi({
        baseUrl: 'https://modelservice.jdcloud.com/v1',
        modelName: 'DeepSeek-V4.1-Flash-1017',
      });
      expect(second.providerId).toBe(first.providerId);
      expect(second.baseUrl).toBe('https://modelservice.jdcloud.com/v1');
    });
  });

  describe('Prompt API — one language-model configuration', () => {
    it('starts empty, then saves exactly one provider with one model, untested', () => {
      expect(service.getPromptApi()).toBeNull();
      const saved = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'gpt-x',
      });
      expect(saved).toMatchObject({
        purpose: 'PROMPT',
        providerType: 'OPENAI_COMPATIBLE',
        displayName: '语言模型',
        providerMode: 'CLOUD',
        credentialRequired: true,
        credential: { configured: false, status: null },
        connection: { status: 'UNTESTED', label: '未测试' },
      });
      expect(saved.models.map((m) => m.modelId)).toEqual(['gpt-x']);
      expect(saved.models[0]?.capabilities).toEqual(['TEXT_GENERATION', 'STRUCTURED_OUTPUT']);

      const again = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'gpt-y',
      });
      expect(again.providerId).toBe(saved.providerId);
      expect(again.models.map((m) => m.modelId)).toEqual(['gpt-y']);
      expect(service.listProviders('PROMPT')).toHaveLength(1);
    });

    it('a local model needs no key and must be on this machine', () => {
      const local = service.savePromptApi({
        baseUrl: 'http://127.0.0.1:1234/v1',
        modelName: 'qwen',
        local: true,
        providerType: 'LM_STUDIO',
      });
      expect(local).toMatchObject({ providerMode: 'LOCAL', credentialRequired: false });
      expect(() =>
        service.savePromptApi({ baseUrl: 'http://10.0.0.5:1234/v1', modelName: 'q', local: true }),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_BASE_URL_INVALID }));
      expect(() =>
        service.savePromptApi({
          baseUrl: 'https://x.example.com',
          modelName: 'q',
          providerType: 'CUSTOM' as never,
        }),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_SETTINGS_REQUEST_INVALID }));
    });

    it('refuses to edit the language model through the generic provider/model operations', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      expect(() =>
        service.saveVideoProvider({
          providerId: prompt.providerId,
          providerType: 'OPENAI',
          displayName: 'x',
          baseUrl: null,
        }),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID }));
      expect(() =>
        service.saveModel({
          providerId: prompt.providerId,
          modelId: 'm2',
          displayName: 'm2',
          capabilities: ['TEXT_GENERATION'],
        }),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID }));
      expect(() => service.deleteModel(prompt.models[0]!.modelProfileId)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID }),
      );
    });

    it('clear removes provider, model and key (and the stored bytes)', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      service.setCredential(prompt.providerId, SECRET);
      expect(vault.files.size).toBe(1);
      expect(service.clearPromptApi()).toEqual({ removed: true });
      expect(service.getPromptApi()).toBeNull();
      expect(vault.files.size).toBe(0);
      expect(service.clearPromptApi()).toEqual({ removed: false });
      // a new configuration can be saved again
      expect(
        service.savePromptApi({ baseUrl: 'https://llm.example.com/v1', modelName: 'm' }).purpose,
      ).toBe('PROMPT');
    });
  });

  describe('credentials', () => {
    it('stores only a handle; the secret is never in a view, the database or an error', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      const status = service.setCredential(prompt.providerId, `  ${SECRET}  `);
      expect(status).toMatchObject({ configured: true, status: 'PENDING' });

      const refs = new CredentialReferenceRepository(db).findByProviderId(prompt.providerId);
      expect(refs).toHaveLength(1);
      expect(refs[0]?.credentialRef.startsWith('hairuibo-safe-storage:')).toBe(true);
      expect(refs[0]?.credentialType).toBe('API_KEY');
      expect(vault.read(refs[0]!.credentialRef)).toBe(SECRET);

      // nothing the Renderer can receive contains the key
      expect(JSON.stringify(service.getPromptApi())).not.toContain('SECRET');
      expect(JSON.stringify(service.listProviders())).not.toContain('SECRET');
      expect(JSON.stringify(service.credentialStatus(prompt.providerId))).not.toContain('SECRET');
      // nor does any table in the registry database
      const dump = JSON.stringify(
        (
          db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {
            name: string;
          }[]
        ).map((t) => db.prepare(`SELECT * FROM ${t.name}`).all()),
      );
      expect(dump).not.toContain('SECRET');
    });

    it('replacing a key removes the previous stored bytes; clearing removes them all', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      service.setCredential(prompt.providerId, 'first-key');
      service.setCredential(prompt.providerId, 'second-key');
      expect(vault.files.size).toBe(1);
      expect(
        new CredentialReferenceRepository(db).findByProviderId(prompt.providerId),
      ).toHaveLength(1);
      expect(service.clearCredential(prompt.providerId)).toEqual({
        configured: false,
        status: null,
        updatedAt: null,
      });
      expect(vault.files.size).toBe(0);
    });

    it('fails safely when secure storage is unavailable (no plaintext fallback)', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      vault.available = false;
      expect(() => service.setCredential(prompt.providerId, SECRET)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_CREDENTIAL_STORAGE_UNAVAILABLE }),
      );
      expect(service.credentialStatus(prompt.providerId).configured).toBe(false);
      expect(vault.files.size).toBe(0);
      expect(service.secureStorageAvailable()).toBe(false);
    });

    it.each([[''], ['   '], ['a\nb'], ['a'.repeat(5000)], [42], [null]])(
      'refuses key %j',
      (secret) => {
        const prompt = service.savePromptApi({
          baseUrl: 'https://llm.example.com/v1',
          modelName: 'm',
        });
        expect(() => service.setCredential(prompt.providerId, secret)).toThrow();
        expect(vault.files.size).toBe(0);
      },
    );

    it('keeps the previous usable key if replacing it fails during the database transaction', () => {
      const prompt = service.savePromptApi({baseUrl: 'https://llm.example.com/v1', modelName: 'm'});
      service.setCredential(prompt.providerId, SECRET);
      db.exec("CREATE TRIGGER reject_new_key BEFORE INSERT ON t_credential_reference BEGIN SELECT RAISE(ABORT, 'fixture'); END");
      expect(() => service.setCredential(prompt.providerId, 'new-test-key')).toThrow();
      expect(service.getTestContext(prompt.providerId).secret).toBe(SECRET);
      expect(vault.files.size).toBe(1);
    });

    it('rolls the stored bytes back when the reference cannot be recorded', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      db.exec('DROP TABLE t_credential_reference');
      expect(() => service.setCredential(prompt.providerId, SECRET)).toThrow();
      expect(vault.files.size).toBe(0);
    });
  });

  describe('connection state', () => {
    it('CONNECTED verifies the key; changing address, key or model returns to "not tested"', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      service.setCredential(prompt.providerId, SECRET);
      const credentials = new CredentialReferenceRepository(db);

      const connected = service.recordConnectionResult(prompt.providerId, {
        status: 'CONNECTED',
        reportedModelCount: 3,
      });
      expect(connected.connection).toMatchObject({ status: 'CONNECTED', label: '已连接' });
      expect(connected.credential.status).toBe('VERIFIED');
      // what the Prompt Workspace consumes
      expect(credentials.findVerifiedByProviderId(prompt.providerId)).toHaveLength(1);

      service.savePromptApi({ baseUrl: 'https://llm.example.com/v2', modelName: 'm' });
      expect(service.getPromptApi()?.connection.status).toBe('UNTESTED');
      expect(credentials.findVerifiedByProviderId(prompt.providerId)).toHaveLength(0);

      service.recordConnectionResult(prompt.providerId, {
        status: 'CONNECTED',
        reportedModelCount: 1,
      });
      service.savePromptApi({ baseUrl: 'https://llm.example.com/v2', modelName: 'other-model' });
      expect(service.getPromptApi()?.connection.status).toBe('UNTESTED');

      service.recordConnectionResult(prompt.providerId, {
        status: 'CONNECTED',
        reportedModelCount: 1,
      });
      service.setCredential(prompt.providerId, 'another-key');
      expect(service.getPromptApi()?.connection.status).toBe('UNTESTED');
      expect(service.getPromptApi()?.credential.status).toBe('PENDING');
    });

    it('saving the same values keeps the connection state', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      service.setCredential(prompt.providerId, SECRET);
      service.recordConnectionResult(prompt.providerId, {
        status: 'CONNECTED',
        reportedModelCount: 2,
      });
      service.savePromptApi({ baseUrl: 'https://llm.example.com/v1', modelName: 'm' });
      expect(service.getPromptApi()?.connection.status).toBe('CONNECTED');
    });

    it('a bad key marks the credential INVALID; other failures leave it unverified', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      service.setCredential(prompt.providerId, SECRET);
      expect(
        service.recordConnectionResult(prompt.providerId, {
          status: 'AUTH_INVALID',
          reportedModelCount: null,
        }).credential.status,
      ).toBe('INVALID');
      expect(
        service.recordConnectionResult(prompt.providerId, {
          status: 'NETWORK_ERROR',
          reportedModelCount: null,
        }).credential.status,
      ).toBe('PENDING');
    });

    it('a cloud provider without a key is never "connected"', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      const view = service.recordConnectionResult(prompt.providerId, {
        status: 'CONNECTED',
        reportedModelCount: 1,
      });
      expect(view.connection.status).toBe('NO_CREDENTIAL');
      expect(view.connection.label).toBe('未填写 API Key');
    });

    it('a local model without a key can be connected', () => {
      const local = service.savePromptApi({
        baseUrl: 'http://127.0.0.1:1234/v1',
        modelName: 'qwen',
        local: true,
      });
      expect(
        service.recordConnectionResult(local.providerId, {
          status: 'CONNECTED',
          reportedModelCount: 1,
        }).connection.status,
      ).toBe('CONNECTED');
    });

    it('exposes the secret only to the main-process test context', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      service.setCredential(prompt.providerId, SECRET);
      const context = service.getTestContext(prompt.providerId);
      expect(context).toMatchObject({
        providerType: 'OPENAI_COMPATIBLE',
        baseUrl: 'https://llm.example.com/v1',
        credentialRequired: true,
        secret: SECRET,
        modelIds: ['m'],
        testedModelId: 'm',
      });
    });
  });

  describe('Video API — several providers', () => {
    const video = (name: string, type = 'MINIMAX_H3') => ({
      providerType: type,
      displayName: name,
      baseUrl: 'https://video.example.com/api',
    });

    it('first video provider becomes the default; default follows enable/delete', () => {
      const a = service.saveVideoProvider(video('海螺'));
      const b = service.saveVideoProvider(video('即梦', 'SEEDANCE'));
      expect(a.isDefault).toBe(true);
      expect(b.isDefault).toBe(false);
      expect(service.listProviders('VIDEO').map((p) => p.displayName)).toEqual(['海螺', '即梦']);

      expect(service.setDefaultVideoProvider(b.providerId).isDefault).toBe(true);
      expect(service.getProvider(a.providerId).isDefault).toBe(false);

      // disabling the default moves it to the next enabled provider
      service.setProviderEnabled(b.providerId, false);
      expect(service.getProvider(a.providerId).isDefault).toBe(true);
      expect(() => service.setDefaultVideoProvider(b.providerId)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_DISABLED }),
      );

      // no enabled provider → no default
      service.setProviderEnabled(a.providerId, false);
      expect(service.listProviders('VIDEO').some((p) => p.isDefault)).toBe(false);
      service.setProviderEnabled(a.providerId, true);
      expect(service.getProvider(a.providerId).isDefault).toBe(true);
    });

    it('delete needs explicit confirmation and removes models, key and bytes', () => {
      const a = service.saveVideoProvider(video('海螺'));
      const b = service.saveVideoProvider(video('即梦', 'SEEDANCE'));
      service.saveModel({
        providerId: a.providerId,
        modelId: 'h3',
        displayName: 'H3',
        capabilities: ['VIDEO_GENERATION'],
      });
      service.setCredential(a.providerId, SECRET);
      expect(() => service.deleteProvider(a.providerId, false)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_SETTINGS_CONFIRMATION_REQUIRED }),
      );
      expect(service.listProviders('VIDEO')).toHaveLength(2);
      expect(service.deleteProvider(a.providerId, true)).toEqual({ removed: true });
      expect(vault.files.size).toBe(0);
      expect(service.listProviders('VIDEO').map((p) => p.providerId)).toEqual([b.providerId]);
      expect(service.getProvider(b.providerId).isDefault).toBe(true);
      expect(() => service.getProvider(a.providerId)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_NOT_FOUND }),
      );
      // a deleted provider's name can be configured again
      expect(service.saveVideoProvider(video('海螺')).displayName).toBe('海螺');
    });

    it('models: validated capabilities, restore after delete, default model, enable/disable', () => {
      const a = service.saveVideoProvider(video('海螺'));
      const model = service.saveModel({
        providerId: a.providerId,
        modelId: 'h3',
        displayName: 'H3',
        capabilities: ['VIDEO_GENERATION', 'VIDEO_GENERATION'],
      });
      expect(model.capabilities).toEqual(['VIDEO_GENERATION']);
      expect(() =>
        service.saveModel({
          providerId: a.providerId,
          modelId: 'x',
          displayName: 'x',
          capabilities: ['TIME_TRAVEL' as never],
        }),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_MODEL_CAPABILITY_INVALID }));
      expect(() =>
        service.saveModel({
          providerId: a.providerId,
          modelId: 'x',
          displayName: 'x',
          capabilities: [],
        }),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_SETTINGS_REQUEST_INVALID }));

      const withDefault = service.setDefaultModel(a.providerId, model.modelProfileId);
      expect(withDefault.defaultModelId).toBe(model.modelProfileId);
      service.setModelEnabled(model.modelProfileId, false);
      expect(service.listModels(a.providerId)[0]?.enabled).toBe(false);
      expect(() => service.setDefaultModel(a.providerId, model.modelProfileId)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_MODEL_NOT_FOUND }),
      );

      service.deleteModel(model.modelProfileId);
      expect(service.listModels(a.providerId)).toEqual([]);
      expect(service.getProvider(a.providerId).defaultModelId).toBeNull();
      const restored = service.saveModel({
        providerId: a.providerId,
        modelId: 'h3',
        displayName: 'H3 新',
        capabilities: ['VIDEO_GENERATION', 'IMAGE_GENERATION'],
      });
      expect(restored.modelProfileId).toBe(model.modelProfileId);
      expect(service.listModels(a.providerId)).toHaveLength(1);

      // Editing modelId updates model_id and resets CONNECTED status
      service.setCredential(a.providerId, SECRET);
      expect(
        service.recordConnectionResult(a.providerId, {
          status: 'CONNECTED',
          reportedModelCount: 1,
        }).connection.status,
      ).toBe('CONNECTED');
      const renamed = service.saveModel({
        providerId: a.providerId,
        modelProfileId: restored.modelProfileId,
        modelId: 'h3-pro',
        displayName: 'H3 Pro',
        capabilities: ['VIDEO_GENERATION'],
      });
      expect(renamed.modelId).toBe('h3-pro');
      expect(service.getProvider(a.providerId).connection.status).toBe('UNTESTED');
      expect(() =>
        service.saveModel({
          providerId: a.providerId,
          modelProfileId: 'missing-profile-id',
          modelId: 'h3-x',
          displayName: 'X',
          capabilities: ['VIDEO_GENERATION'],
        }),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_MODEL_NOT_FOUND }));
    });

    it('a model belongs to its provider only', () => {
      const a = service.saveVideoProvider(video('海螺'));
      const b = service.saveVideoProvider(video('即梦', 'SEEDANCE'));
      const model = service.saveModel({
        providerId: a.providerId,
        modelId: 'h3',
        displayName: 'H3',
        capabilities: ['VIDEO_GENERATION'],
      });
      expect(() =>
        service.saveModel({
          providerId: b.providerId,
          modelProfileId: model.modelProfileId,
          modelId: 'h3',
          displayName: 'steal',
          capabilities: ['VIDEO_GENERATION'],
        }),
      ).toThrow(expect.objectContaining({ code: AI_ERROR_CODES.AI_MODEL_NOT_FOUND }));
      expect(() => service.setDefaultModel(b.providerId, model.modelProfileId)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_MODEL_NOT_FOUND }),
      );
    });

    it('Prompt and Video configurations are independent', () => {
      const prompt = service.savePromptApi({
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'm',
      });
      const a = service.saveVideoProvider(video('海螺'));
      expect(service.listProviders('PROMPT').map((p) => p.providerId)).toEqual([prompt.providerId]);
      expect(service.listProviders('VIDEO').map((p) => p.providerId)).toEqual([a.providerId]);
      expect(() => service.setDefaultVideoProvider(prompt.providerId)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID }),
      );
      service.deleteProvider(a.providerId, true);
      expect(service.getPromptApi()).not.toBeNull();
    });

    it('unknown provider and model ids answer a typed not-found', () => {
      expect(() => service.getProvider('missing')).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_NOT_FOUND }),
      );
      expect(() => service.setModelEnabled('missing', true)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_MODEL_NOT_FOUND }),
      );
      expect(() => service.setCredential('missing', SECRET)).toThrow(
        expect.objectContaining({ code: AI_ERROR_CODES.AI_PROVIDER_NOT_FOUND }),
      );
    });
  });
});
