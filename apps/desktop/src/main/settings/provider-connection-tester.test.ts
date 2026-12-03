import { describe, expect, it, vi } from 'vitest';
import type { ConnectionTestContext } from '@hairuibo/database';
import { testProviderConnection, type FetchLike } from './provider-connection-tester';

const context = (over: Partial<ConnectionTestContext> = {}): ConnectionTestContext => ({
  purpose: 'PROMPT',
  providerId: 'p',
  providerType: 'OPENAI_COMPATIBLE',
  providerMode: 'CLOUD',
  baseUrl: 'https://api.example.com/v1',
  credentialRequired: true,
  secret: 'sk-1',
  modelIds: ['m'],
  testedModelId: 'm',
  ...over,
});

const respond = (status: number, body: unknown): FetchLike =>
  vi.fn(async () => ({
    status,
    ok: status >= 200 && status < 300,
    body: new Response(typeof body === 'string' ? body : JSON.stringify(body)).body,
  }));

it('keeps private HTTPS video connections consistent with saving and requires private mode for LAN addresses', async () => {
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(Response.json({ data: [{ id: 'm' }] }));
  const internal = { baseUrl: 'https://video.internal/v1', providerMode: 'CUSTOM' as const };
  expect((await testProviderConnection(context(internal), { fetchImpl })).status).toBe('URL_INVALID');
  expect(fetchImpl).not.toHaveBeenCalled();
  const video = context({ ...internal, purpose: 'VIDEO', testedModelId: 'm' });
  expect((await testProviderConnection(video, { fetchImpl })).status).toBe('URL_INVALID');
  expect(fetchImpl).not.toHaveBeenCalled();
  expect((await testProviderConnection({ ...video, providerMode: 'PRIVATE' }, { fetchImpl })).status).toBe('CONNECTED');
  expect(fetchImpl).toHaveBeenCalledWith('https://video.internal/v1/models', expect.anything());
});

describe('provider connection tester (G-03)', () => {
  it('GETs <base>/models with a bearer token, never redirects, never POSTs', async () => {
    const fetchImpl = respond(200, { data: [{ id: 'm' }, { id: 'n' }] });
    const result = await testProviderConnection(context(), { fetchImpl });
    expect(result).toEqual({ status: 'CONNECTED', reportedModelCount: 2 });
    const [url, init] = (fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0] as [string, any];
    expect(url).toBe('https://api.example.com/v1/models');
    expect(init).toMatchObject({ method: 'GET', redirect: 'error' });
    expect(init.headers['Authorization']).toBe('Bearer sk-1');
  });

  it('does not send a request without a key (cloud) or for an unsupported / invalid setup', async () => {
    const fetchImpl = respond(200, { data: [] });
    expect(await testProviderConnection(context({ secret: null }), { fetchImpl })).toMatchObject({
      status: 'NO_CREDENTIAL',
    });
    expect(
      await testProviderConnection(context({ providerType: 'MINIMAX_H3' }), { fetchImpl }),
    ).toMatchObject({ status: 'UNSUPPORTED_PROTOCOL' });
    expect(
      await testProviderConnection(context({ baseUrl: 'http://api.example.com' }), { fetchImpl }),
    ).toMatchObject({ status: 'URL_INVALID' });
    expect(await testProviderConnection(context({ baseUrl: null }), { fetchImpl })).toMatchObject({
      status: 'URL_INVALID',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps statuses and never forwards remote text', async () => {
    const statuses: Array<[number, string]> = [
      [401, 'AUTH_INVALID'],
      [403, 'PERMISSION_DENIED'],
      [404, 'URL_INVALID'],
      [402, 'QUOTA_EXCEEDED'],
      [429, 'QUOTA_EXCEEDED'],
      [503, 'NETWORK_ERROR'],
    ];
    for (const [code, status] of statuses) {
      const result = await testProviderConnection(context(), {
        fetchImpl: respond(code, 'REMOTE SECRET TEXT sk-leak'),
      });
      expect(result.status).toBe(status);
      expect(JSON.stringify(result)).not.toContain('REMOTE');
    }
  });

  it('local provider needs no key; a missing model is reported; unreadable bodies are an address error', async () => {
    const local = context({
      providerMode: 'LOCAL',
      baseUrl: 'http://127.0.0.1:1234/v1',
      secret: null,
      credentialRequired: false,
    });
    expect(
      await testProviderConnection(local, { fetchImpl: respond(200, { data: [{ id: 'm' }] }) }),
    ).toEqual({ status: 'CONNECTED', reportedModelCount: 1 });
    expect(
      await testProviderConnection(local, { fetchImpl: respond(200, { data: [{ id: 'other' }] }) }),
    ).toEqual({ status: 'MODEL_UNAVAILABLE', reportedModelCount: 1 });
    expect(
      await testProviderConnection(local, { fetchImpl: respond(200, 'not json') }),
    ).toMatchObject({ status: 'URL_INVALID' });
    // a server that reports no list is probed with chat completions (JoyMaaS cases below)
    expect(await testProviderConnection(local, { fetchImpl: respond(200, {}) })).toMatchObject({
      status: 'URL_INVALID',
    });
  });

  it('bounds the response size and turns every transport failure into one honest category', async () => {
    const huge = 'x'.repeat(1_100_000);
    expect(
      await testProviderConnection(context(), { fetchImpl: respond(200, huge) }),
    ).toMatchObject({ status: 'URL_INVALID' });
    const boom: FetchLike = async () => {
      throw new TypeError('fetch failed: ECONNREFUSED 10.0.0.1:443 sk-leak');
    };
    const result = await testProviderConnection(context(), { fetchImpl: boom });
    expect(result).toEqual({ status: 'NETWORK_ERROR', reportedModelCount: null });
  });
});

/** A service like JoyMaaS: chat completions only, no model list. */
describe('provider connection tester — services without a model list (JoyMaaS)', () => {
  type Call = { url: string; method: string; body: any };
  const joymaas = (
    chat: (body: Record<string, unknown>, headers: Record<string, string>) => [number, unknown],
  ): { fetchImpl: FetchLike; calls: Call[] } => {
    const calls: Call[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (init.method === 'GET') return { status: 404, ok: false, body: new Response('{}').body };
      const [status, body] = chat(JSON.parse(init.body ?? '{}'), init.headers);
      return {
        status,
        ok: status < 300,
        body: new Response(typeof body === 'string' ? body : JSON.stringify(body)).body,
      };
    };
    return { fetchImpl, calls };
  };
  const joy = (over: Partial<ConnectionTestContext> = {}): ConnectionTestContext =>
    context({
      baseUrl: 'https://modelservice.jdcloud.com/v1',
      testedModelId: 'DeepSeek-V4.1-Flash-1017',
      ...over,
    });

  it('falls back to one minimal chat call with the configured model when /models is not offered', async () => {
    const { fetchImpl, calls } = joymaas(() => [200, { choices: [{ message: { content: 'p' } }] }]);
    expect(await testProviderConnection(joy(), { fetchImpl })).toEqual({
      status: 'CONNECTED',
      reportedModelCount: null,
    });
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['GET', 'https://modelservice.jdcloud.com/v1/models'],
      ['POST', 'https://modelservice.jdcloud.com/v1/chat/completions'],
    ]);
    expect(calls[1]?.body).toMatchObject({
      model: 'DeepSeek-V4.1-Flash-1017',
      max_tokens: 1,
      stream: false,
    });
  });

  it('accepts the pasted full call address as the same service', async () => {
    const { fetchImpl, calls } = joymaas(() => [200, { choices: [] }]);
    const result = await testProviderConnection(
      joy({ baseUrl: 'https://modelservice.jdcloud.com/v1/chat/completions' }),
      { fetchImpl },
    );
    expect(result.status).toBe('CONNECTED');
    expect(calls[1]?.url).toBe('https://modelservice.jdcloud.com/v1/chat/completions');
  });

  it('sends the key as a bearer token and never puts it in the body', async () => {
    const { fetchImpl, calls } = joymaas((_body, headers) => {
      expect(headers['Authorization']).toBe('Bearer sk-1');
      return [200, { choices: [] }];
    });
    await testProviderConnection(joy(), { fetchImpl });
    expect(JSON.stringify(calls[1]?.body)).not.toContain('sk-1');
  });

  it.each([
    ['wrong key (HTTP 400 异常apikey)', 400, '{"error":{"message":"异常apikey"}}', 'AUTH_INVALID'],
    ['HTTP 401', 401, '{}', 'AUTH_INVALID'],
    [
      'model not open (HTTP 403 预览状态，暂未开放)',
      403,
      '{"error":{"code":403,"message":"模型服务为预览状态，暂未开放","status":"PERMISSION_DENIED"}}',
      'MODEL_UNAVAILABLE',
    ],
    [
      'key may not use the model',
      400,
      '{"error":{"message":"该key不允许访问该模型"}}',
      'MODEL_UNAVAILABLE',
    ],
    ['unknown path (HTTP 404)', 404, 'Not Found', 'URL_INVALID'],
    [
      'unparseable request (HTTP 400 参数解析失败)',
      400,
      '{"error":{"message":"参数解析失败"}}',
      'URL_INVALID',
    ],
    ['HTTP 403 without a reason', 403, '{}', 'PERMISSION_DENIED'],
    ['balance exhausted', 402, '{}', 'QUOTA_EXCEEDED'],
    ['rate limited', 429, '{}', 'QUOTA_EXCEEDED'],
    ['server error', 502, '<html>bad gateway</html>', 'NETWORK_ERROR'],
  ])('classifies %s as %s', async (_name, status, body, expected) => {
    const { fetchImpl } = joymaas(() => [status, body]);
    const result = await testProviderConnection(joy(), { fetchImpl });
    expect(result.status).toBe(expected);
    expect(JSON.stringify(result)).not.toMatch(/异常|预览|参数|bad gateway/);
  });

  it('does not call a 200 that is not a chat reply "connected"', async () => {
    const { fetchImpl } = joymaas(() => [200, '<html>login</html>']);
    expect((await testProviderConnection(joy(), { fetchImpl })).status).toBe('URL_INVALID');
  });

  it('reports a missing model name instead of probing with nothing', async () => {
    const { fetchImpl, calls } = joymaas(() => [200, { choices: [] }]);
    const result = await testProviderConnection(joy({ testedModelId: null }), { fetchImpl });
    expect(result.status).toBe('MODEL_UNAVAILABLE');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
