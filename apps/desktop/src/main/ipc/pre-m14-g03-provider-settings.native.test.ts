/**
 * Pre-M14 G-03 — AI provider / model / credential settings against REAL services (native)
 *
 * Real handlers, real APP_REGISTRY database (production migrations), real credential files
 * written through the vault, and a LOCAL mock HTTP server for the connection test (no external
 * network, no paid call). The existing Prompt credential reader is used as the consumer.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SETTINGS_CHANNELS as S, PROJECT_CHANNELS } from '@hairuibo/ipc-contracts';
import { AI_ERROR_CODES } from '@hairuibo/error-codes';
import { CredentialReferenceRepository } from '@hairuibo/database';
import { registerProjectHandlers } from './project-handlers';
import { registerSettingsHandlers } from './settings-handlers';
import { createCredentialVault } from '../settings/credential-vault';
import { electronMock } from './native-harness';
import { getRegistryDatabase } from './project-session-access';
import { readPromptCredential } from './prompt-credential-reader';
import { createPromptModelProfiles } from './prompt-model-profiles';
import {
  call,
  callAs,
  createProject,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

const SECRET = 'sk-live-SUPER-SECRET-VALUE-9f3a';
const realVault = () =>
  createCredentialVault({
    safeStorage: electronMock.safeStorage,
    userDataPath: () => harness.paths['userData']!,
  });

interface ServerState {
  status: number;
  models: string[];
  seenAuth: string[];
  hits: number;
  redirectTo: string | null;
}

function listenOnLoopback(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
    });
  });
}

describe('Pre-M14 G-03 provider settings → real services (native)', () => {
  const base = newBase('g03');
  const state: ServerState = {
    status: 200,
    models: ['gpt-test'],
    seenAuth: [],
    hits: 0,
    redirectTo: null,
  };
  let main: { server: Server; url: string };
  let other: { server: Server; url: string };
  let otherHits = 0;
  let userData: string;
  let parent: string;

  beforeAll(async () => {
    const paths = usePaths(base);
    userData = paths.userData;
    parent = paths.parent;
    other = await listenOnLoopback((_req, res) => {
      otherHits += 1;
      res.statusCode = 200;
      res.end(JSON.stringify({ data: [{ id: 'gpt-test' }] }));
    });
    main = await listenOnLoopback((req, res) => {
      state.hits += 1;
      state.seenAuth.push(String(req.headers['authorization'] ?? ''));
      if (state.redirectTo !== null) {
        res.statusCode = 302;
        res.setHeader('Location', state.redirectTo);
        res.end();
        return;
      }
      res.statusCode = state.status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ data: state.models.map((id) => ({ id })) }));
    });
    registerProjectHandlers();
    registerSettingsHandlers();
  });
  afterAll(async () => {
    await new Promise((r) => main.server.close(r));
    await new Promise((r) => other.server.close(r));
    expectNoLeaks(base);
  });
  beforeEach(() => {
    state.status = 200;
    state.models = ['gpt-test'];
    state.seenAuth = [];
    state.hits = 0;
    state.redirectTo = null;
    otherHits = 0;
    harness.safeStorageAvailable = true;
  });

  const saveLocalPrompt = (modelName = 'gpt-test'): Promise<any> =>
    call(S.PROMPT_API_SAVE, { baseUrl: `${main.url}/v1`, modelName, local: true });

  it('starts empty with secure storage reported', async () => {
    expect(await call(S.PROMPT_API_GET, {})).toEqual({
      config: null,
      secureStorageAvailable: true,
    });
    expect(await call(S.PROVIDER_LIST, {})).toEqual({ records: [] });
    expect(await call(S.SECURE_STORAGE_STATUS, {})).toEqual({ available: true });
  });

  it('local Prompt API: save → test → CONNECTED without a key; editing returns to untested', async () => {
    const saved = await saveLocalPrompt();
    expect(saved).toMatchObject({
      purpose: 'PROMPT',
      providerMode: 'LOCAL',
      credentialRequired: false,
      connection: { status: 'UNTESTED', label: '未测试' },
    });
    expect(state.hits).toBe(0); // saving never calls the network

    const tested = await call(S.PROVIDER_TEST, { providerId: saved.providerId });
    expect(tested).toMatchObject({ status: 'CONNECTED', label: '已连接', reportedModelCount: 1 });
    expect(state.seenAuth).toEqual(['']); // no key → no Authorization header
    expect(state.hits).toBe(1);
    expect((await call(S.PROMPT_API_GET, {})).config.connection.status).toBe('CONNECTED');

    // same values: state kept; a different model name: back to untested
    await saveLocalPrompt();
    expect((await call(S.PROMPT_API_GET, {})).config.connection.status).toBe('CONNECTED');
    await saveLocalPrompt('another');
    expect((await call(S.PROMPT_API_GET, {})).config.connection.status).toBe('UNTESTED');
    // the configured model is not reported by the server → MODEL_UNAVAILABLE (and not "connected")
    const unavailable = await call(S.PROVIDER_TEST, { providerId: saved.providerId });
    expect(unavailable).toMatchObject({ status: 'MODEL_UNAVAILABLE', label: '模型不可用' });
  });

  it('key lifecycle: stored encrypted, never returned, sent only to the configured address, readable by the Prompt consumer', async () => {
    const saved = await saveLocalPrompt();
    const providerId = saved.providerId as string;
    const status = await call(S.CREDENTIAL_SET, { providerId, secret: SECRET });
    expect(status).toEqual({
      providerId,
      configured: true,
      status: 'PENDING',
      updatedAt: expect.any(String),
    });

    // on disk: one encrypted file, no plaintext anywhere under userData
    const credentialsDir = join(userData, 'credentials');
    const files = readdirSync(credentialsDir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f-]{36}\.bin$/);
    for (const file of walk(userData)) {
      if (/\.(db|bin|json|log)(-wal|-shm)?$/.test(file) || file.endsWith('.bin')) {
        expect(readFileSync(file).includes(Buffer.from(SECRET)), file).toBe(false);
      }
    }

    // never in any renderer-visible view
    for (const view of [
      await call(S.PROMPT_API_GET, {}),
      await call(S.PROVIDER_LIST, {}),
      await call(S.CREDENTIAL_STATUS, { providerId }),
    ]) {
      expect(JSON.stringify(view)).not.toContain('SUPER-SECRET');
    }

    // test: the key goes to the configured address as a bearer token, and verifies the credential
    const tested = await call(S.PROVIDER_TEST, { providerId });
    expect(tested.status).toBe('CONNECTED');
    expect(state.seenAuth).toEqual([`Bearer ${SECRET}`]);
    expect(JSON.stringify(tested)).not.toContain('SUPER-SECRET');
    expect(tested.provider.credential.status).toBe('VERIFIED');

    // the existing Prompt consumer reads exactly this credential
    const registry = await getRegistryDatabase();
    const verified = new CredentialReferenceRepository(registry).findVerifiedByProviderId(
      providerId,
    );
    expect(verified).toHaveLength(1);
    expect(await readPromptCredential(verified[0]!)).toBe(SECRET);

    // changing the address or the key un-verifies it
    await call(S.PROMPT_API_SAVE, {
      baseUrl: `${main.url}/v2`,
      modelName: 'gpt-test',
      local: true,
    });
    expect(
      new CredentialReferenceRepository(registry).findVerifiedByProviderId(providerId),
    ).toHaveLength(0);

    // clearing removes the bytes
    expect(await call(S.CREDENTIAL_CLEAR, { providerId })).toMatchObject({
      configured: false,
      status: null,
    });
    expect(readdirSync(credentialsDir)).toEqual([]);
  });

  it('the existing Prompt model selection offers the model once a key is saved — a test is not required — and withdraws it when the key is rejected', async () => {
    let tested: 'CONNECTED' | 'AUTH_INVALID' | 'MODEL_UNAVAILABLE' = 'CONNECTED';
    registerSettingsHandlers({
      isTrustedSender: (sender) => sender === harness.sender,
      getRegistryDb: getRegistryDatabase,
      vault: () => realVault(),
      testConnection: async () => ({ status: tested, reportedModelCount: 1 }),
    });
    try {
      const registry = await getRegistryDatabase();
      const options = async (): Promise<Array<{ label: string; available: boolean }>> =>
        (
          await createPromptModelProfiles(
            registry,
            '11111111-1111-4111-8111-111111111111',
          ).modelOptions()
        ).planning;
      const ours = async () => (await options()).filter((m) => m.label === 'verify-model');

      const cloud = await call(S.PROMPT_API_SAVE, {
        baseUrl: 'https://llm.example.com/v1',
        modelName: 'verify-model',
      });
      expect(await ours()).toEqual([expect.objectContaining({ available: false })]); // no key yet
      await call(S.CREDENTIAL_SET, { providerId: cloud.providerId, secret: SECRET });
      expect(await ours()).toEqual([expect.objectContaining({ available: true })]); // saved is enough
      tested = 'MODEL_UNAVAILABLE'; // the service answered but does not offer the model: the key is fine
      await call(S.PROVIDER_TEST, { providerId: cloud.providerId });
      expect(await ours()).toEqual([expect.objectContaining({ available: true })]);
      tested = 'AUTH_INVALID'; // the service refused the key itself
      await call(S.PROVIDER_TEST, { providerId: cloud.providerId });
      expect(await ours()).toEqual([expect.objectContaining({ available: false })]);
      tested = 'CONNECTED';
      await call(S.PROVIDER_TEST, { providerId: cloud.providerId });
      expect(await ours()).toEqual([expect.objectContaining({ available: true })]);
      await call(S.PROMPT_API_SAVE, {
        baseUrl: 'https://llm.example.com/v2',
        modelName: 'verify-model',
      });
      expect(await ours()).toEqual([expect.objectContaining({ available: true })]); // edited → untested, still usable
      await call(S.PROMPT_API_CLEAR, {});
      expect(await ours()).toEqual([]);
    } finally {
      registerSettingsHandlers();
    }
  });

  it('connection results: bad key, URL, quota, server error, redirect — Chinese labels, no remote text', async () => {
    const saved = await saveLocalPrompt();
    const providerId = saved.providerId as string;
    await call(S.CREDENTIAL_SET, { providerId, secret: SECRET });
    const cases: Array<[number, string, string, string]> = [
      [401, 'AUTH_INVALID', 'API Key 无效', 'INVALID'],
      [403, 'PERMISSION_DENIED', '权限不足', 'INVALID'],
      [404, 'URL_INVALID', 'API 地址错误', 'PENDING'],
      [429, 'QUOTA_EXCEEDED', '余额或配额异常', 'PENDING'],
      [500, 'NETWORK_ERROR', '网络异常', 'PENDING'],
    ];
    for (const [code, status, label, credential] of cases) {
      state.status = code;
      const result = await call(S.PROVIDER_TEST, { providerId });
      expect(result).toMatchObject({ status, label });
      expect(result.provider.credential.status).toBe(credential);
    }
    // a redirect is refused and the key is NOT sent to the redirect target
    state.status = 200;
    state.redirectTo = `${other.url}/steal`;
    const redirected = await call(S.PROVIDER_TEST, { providerId });
    expect(redirected.status).toBe('NETWORK_ERROR');
    expect(otherHits).toBe(0);
    const cloud = await call(S.PROMPT_API_SAVE, {
      baseUrl: 'https://cloud.example.com/v1',
      modelName: 'm',
    });
    await call(S.CREDENTIAL_SET, { providerId: cloud.providerId, secret: SECRET });
    const unavailable = vi.spyOn(electronMock.net, 'fetch').mockRejectedValueOnce(new Error('fixture network error'));
    try {
      expect((await call(S.PROVIDER_TEST, { providerId: cloud.providerId })).status).toBe(
        'NETWORK_ERROR',
      );
    } finally {
      unavailable.mockRestore();
    }
  });

  it('a cloud provider without a key is "未填写 API Key" and no request is sent', async () => {
    const cloud = await call(S.PROMPT_API_SAVE, {
      baseUrl: 'https://cloud.example.com/v1',
      modelName: 'm',
    });
    await call(S.CREDENTIAL_CLEAR, { providerId: cloud.providerId });
    const result = await call(S.PROVIDER_TEST, { providerId: cloud.providerId });
    expect(result).toMatchObject({ status: 'NO_CREDENTIAL', label: '未填写 API Key' });
    expect(state.hits).toBe(0);
  });

  it('refuses unsafe addresses and a key when secure storage is unavailable', async () => {
    for (const baseUrl of [
      'http://api.example.com/v1',
      'https://user:pw@api.example.com/v1',
      'https://api.example.com/v1?key=1',
      'file:///etc/passwd',
    ]) {
      expect(
        await fail(S.PROMPT_API_SAVE, call(S.PROMPT_API_SAVE, { baseUrl, modelName: 'm' })),
      ).toMatchObject({ code: AI_ERROR_CODES.AI_PROVIDER_BASE_URL_INVALID });
    }
    expect(
      await fail(
        S.PROMPT_API_SAVE,
        call(S.PROMPT_API_SAVE, { baseUrl: 'http://10.0.0.8:1/v1', modelName: 'm', local: true }),
      ),
    ).toMatchObject({
      code: AI_ERROR_CODES.AI_PROVIDER_BASE_URL_INVALID,
      message: '本地模型的地址必须指向本机（localhost 或 127.0.0.1）',
    });

    const saved = await saveLocalPrompt();
    await call(S.CREDENTIAL_CLEAR, { providerId: saved.providerId });
    harness.safeStorageAvailable = false;
    expect(await call(S.SECURE_STORAGE_STATUS, {})).toEqual({ available: false });
    const refused = await fail(
      S.CREDENTIAL_SET,
      call(S.CREDENTIAL_SET, { providerId: saved.providerId, secret: SECRET }),
    );
    expect(refused).toEqual({
      code: AI_ERROR_CODES.AI_CREDENTIAL_STORAGE_UNAVAILABLE,
      message: '系统安全存储不可用，无法保存 API Key',
    });
    expect(JSON.stringify(refused)).not.toContain('SUPER-SECRET');
    expect((await call(S.CREDENTIAL_STATUS, { providerId: saved.providerId })).configured).toBe(
      false,
    );
    // an invalid key value is refused without echoing it
    harness.safeStorageAvailable = true;
    const invalidKey = await fail(
      S.CREDENTIAL_SET,
      call(S.CREDENTIAL_SET, { providerId: saved.providerId, secret: 'line1\nSUPER-SECRET-2' }),
    );
    expect(invalidKey.code).toBe(AI_ERROR_CODES.AI_CREDENTIAL_INVALID);
    expect(JSON.stringify(invalidKey)).not.toContain('SECRET');
  });

  it('Video API over IPC: providers, default, enable, models, confirmed delete', async () => {
    const a = await call(S.PROVIDER_SAVE, {
      providerType: 'MINIMAX_H3',
      displayName: '海螺',
      baseUrl: 'https://video.example.com/api',
    });
    const b = await call(S.PROVIDER_SAVE, {
      providerType: 'SEEDANCE',
      displayName: '即梦',
      baseUrl: 'https://seedance.example.com/api',
    });
    expect(a).toMatchObject({ purpose: 'VIDEO', isDefault: true });
    expect(b.isDefault).toBe(false);
    expect((await call(S.PROVIDER_SET_DEFAULT, { providerId: b.providerId })).isDefault).toBe(true);
    expect(
      (await call(S.PROVIDER_SET_ENABLED, { providerId: b.providerId, enabled: false })).enabled,
    ).toBe(false);
    expect(
      (await call(S.PROVIDER_LIST, { purpose: 'VIDEO' })).records.find(
        (p: any) => p.providerId === a.providerId,
      ).isDefault,
    ).toBe(true);

    const model = await call(S.MODEL_SAVE, {
      providerId: a.providerId,
      modelId: 'h3-pro',
      displayName: 'H3 Pro',
      capabilities: ['VIDEO_GENERATION', 'IMAGE_GENERATION'],
    });
    expect(model).toMatchObject({ modelId: 'h3-pro', enabled: true });
    expect(
      await fail(
        S.MODEL_SAVE,
        call(S.MODEL_SAVE, {
          providerId: a.providerId,
          modelId: 'x',
          displayName: 'x',
          capabilities: ['TIME_TRAVEL'],
        }),
      ),
    ).toMatchObject({ code: AI_ERROR_CODES.AI_MODEL_CAPABILITY_INVALID, message: '模型能力无效' });
    expect(
      (
        await call(S.MODEL_SET_DEFAULT, {
          providerId: a.providerId,
          modelProfileId: model.modelProfileId,
        })
      ).defaultModelId,
    ).toBe(model.modelProfileId);
    // video providers have no automatic test protocol: honest answer, never "connected"
    expect(await call(S.PROVIDER_TEST, { providerId: a.providerId })).toMatchObject({
      status: 'UNSUPPORTED_PROTOCOL',
      label: '该类型暂不支持自动连接测试',
    });

    // the language model cannot be edited through the video operations
    const prompt = await saveLocalPrompt();
    expect(
      await fail(
        S.PROVIDER_SAVE,
        call(S.PROVIDER_SAVE, {
          providerId: prompt.providerId,
          providerType: 'OPENAI',
          displayName: 'x',
          baseUrl: null,
        }),
      ),
    ).toMatchObject({ code: AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID });

    // delete is an explicit, confirmed operation
    expect(
      await fail(
        S.PROVIDER_DELETE,
        call(S.PROVIDER_DELETE, { providerId: a.providerId, confirm: false }),
      ),
    ).toMatchObject({
      code: AI_ERROR_CODES.AI_SETTINGS_CONFIRMATION_REQUIRED,
      message: '删除配置需要二次确认',
    });
    expect(await call(S.PROVIDER_DELETE, { providerId: a.providerId, confirm: true })).toEqual({
      removed: true,
    });
    expect(
      await fail(S.MODEL_LIST, call(S.MODEL_LIST, { providerId: a.providerId })),
    ).toMatchObject({ code: AI_ERROR_CODES.AI_PROVIDER_NOT_FOUND, message: '服务商配置不存在' });
    expect(await call(S.PROMPT_API_CLEAR, {})).toEqual({ removed: true });
    expect(await call(S.PROMPT_API_CLEAR, {})).toEqual({ removed: false });
  });

  it('security: trusted sender and exact schemas on every channel', async () => {
    const samples: Record<string, unknown> = {
      [S.PROMPT_API_GET]: {},
      [S.PROMPT_API_SAVE]: { baseUrl: 'https://a.example.com', modelName: 'm' },
      [S.PROMPT_API_CLEAR]: {},
      [S.PROVIDER_LIST]: {},
      [S.PROVIDER_SAVE]: { providerType: 'X1', displayName: 'x', baseUrl: null },
      [S.PROVIDER_SET_ENABLED]: { providerId: 'p', enabled: true },
      [S.PROVIDER_SET_DEFAULT]: { providerId: 'p' },
      [S.PROVIDER_DELETE]: { providerId: 'p', confirm: true },
      [S.PROVIDER_TEST]: { providerId: 'p' },
      [S.MODEL_LIST]: { providerId: 'p' },
      [S.MODEL_SAVE]: {
        providerId: 'p',
        modelId: 'm',
        displayName: 'm',
        capabilities: ['TEXT_GENERATION'],
      },
      [S.MODEL_SET_ENABLED]: { modelProfileId: 'm', enabled: true },
      [S.MODEL_SET_DEFAULT]: { providerId: 'p', modelProfileId: 'm' },
      [S.MODEL_DELETE]: { modelProfileId: 'm' },
      [S.CREDENTIAL_SET]: { providerId: 'p', secret: SECRET },
      [S.CREDENTIAL_CLEAR]: { providerId: 'p' },
      [S.CREDENTIAL_STATUS]: { providerId: 'p' },
      [S.SECURE_STORAGE_STATUS]: {},
    };
    expect(Object.keys(samples).sort()).toEqual(Object.values(S).sort());
    for (const [channel, request] of Object.entries(samples)) {
      const sender = await fail(channel, callAs(harness.untrusted, channel, request));
      expect(sender).toEqual({
        code: AI_ERROR_CODES.AI_SETTINGS_SENDER_INVALID,
        message: '请求来源无效',
      });
      expect(JSON.stringify(sender)).not.toContain('SUPER-SECRET');
      // an extra field is refused before any service runs
      const extra = await fail(
        channel,
        call(channel, { ...(request as object), pathToFile: 'C:\\x' }),
      );
      expect(extra).toMatchObject({
        code: AI_ERROR_CODES.AI_SETTINGS_REQUEST_INVALID,
        message: '请求参数无效：包含不支持的字段',
      });
      // a non-object argument is refused by the boundary
      expect((await fail(channel, call(channel, 'x'))).code).toBe('IPC_REQUEST_INVALID');
    }
    // wrong types never reach the service and never echo a secret
    const wrong = await fail(
      S.CREDENTIAL_SET,
      call(S.CREDENTIAL_SET, { providerId: 'p', secret: { value: SECRET } }),
    );
    expect(wrong.code).toBe(AI_ERROR_CODES.AI_SETTINGS_REQUEST_INVALID);
    expect(JSON.stringify(wrong)).not.toContain('SUPER-SECRET');
    expect((await fail(S.PROVIDER_LIST, call(S.PROVIDER_LIST, { purpose: 'OTHER' }))).code).toBe(
      AI_ERROR_CODES.AI_SETTINGS_REQUEST_INVALID,
    );
  });

  it('secrets stay out of projects: nothing under a project folder contains the key', async () => {
    const saved = await saveLocalPrompt();
    await call(S.CREDENTIAL_SET, { providerId: saved.providerId, secret: SECRET });
    const { root } = await createProject(parent, '密钥隔离', 'SHORT_DRAMA');
    for (const file of walk(root)) {
      expect(readFileSync(file).includes(Buffer.from(SECRET)), file).toBe(false);
    }
    // the key store lives under userData, outside any project
    expect(existsSync(join(userData, 'credentials'))).toBe(true);
    expect(root.startsWith(join(userData, 'credentials'))).toBe(false);
    await call(PROJECT_CHANNELS.CLOSE);
  });
});

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    let info;
    try {
      info = statSync(full);
    } catch {
      continue;
    }
    if (info.isDirectory()) out.push(...walk(full));
    else if (info.size < 50_000_000) out.push(full);
  }
  return out;
}
