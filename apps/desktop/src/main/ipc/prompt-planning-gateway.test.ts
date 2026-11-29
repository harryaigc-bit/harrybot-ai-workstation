import { expect, it, afterEach, vi } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  AIProviderProfileRepository,
  AIModelProfileRepository,
} from '@hairuibo/database';
import type { PromptModelRequest } from '@prompt-skills/h3-prompt-director';
import { createPromptPlanningGateway, normalizeModelText } from './prompt-planning-gateway';

const base = resolve('../../.tmp/m09/planning-gateway-tests');
const resources: { server: Server; client: DatabaseClient; root: string }[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const item of resources.splice(0)) {
    item.server.closeAllConnections();
    await new Promise<void>((done) => item.server.close(() => done()));
    item.client.disconnect();
    if (item.root.startsWith(base + sep)) rmSync(item.root, { recursive: true, force: true });
  }
});
type Behave = (request: IncomingMessage, response: ServerResponse, attempt: number) => void;
async function fixture(
  reply: string,
  status = 200,
  options: {
    behave?: Behave;
    timeoutMs?: number;
    onEvent?: (event: { level: 'info' | 'ok' | 'error'; text: string }) => void;
  } = {},
) {
  let captured: Record<string, unknown> | null = null;
  let attempts = 0;
  const server = createServer((request, response) => {
    attempts += 1;
    if (options.behave) return options.behave(request, response, attempts);
    const buffers: Buffer[] = [];
    request.on('data', (chunk: Buffer) => buffers.push(chunk));
    request.on('end', () => {
      captured = JSON.parse(Buffer.concat(buffers).toString('utf8')) as Record<string, unknown>;
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(reply);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (typeof address !== 'object' || !address) throw new Error('Test server unavailable');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  const client = new DatabaseClient({ scope: DATABASE_SCOPES.APP_REGISTRY, directoryPath: root });
  client.connect();
  expect(
    new MigrationRunner().run(client.getDb(), getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY))
      .errors,
  ).toEqual([]);
  resources.push({ server, root, client });
  const provider = new AIProviderProfileRepository(client.getDb()).create({
    providerType: 'OPENAI_COMPATIBLE',
    name: 'test-local',
    displayName: 'test-local',
    providerMode: 'LOCAL',
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    enabled: true,
  });
  const model = new AIModelProfileRepository(client.getDb()).create({
    providerId: provider.id,
    modelId: 'test-semantic-model',
    displayName: 'test semantic model',
    enabled: true,
    capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
    supportsStructuredOutput: true,
  });
  const controller = new AbortController();
  const gateway = createPromptPlanningGateway({
    provider,
    model,
    credential: null,
    secret: async () => null,
    signal: controller.signal,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.onEvent === undefined ? {} : { onEvent: options.onEvent }),
  });
  const execute = (request: PromptModelRequest) =>
    gateway.executeTask('PROMPT_GENERATION', {
      requestId: randomUUID(),
      projectId: randomUUID(),
      data: { providerProfileId: provider.id, modelProfileId: model.id, request },
    });
  return {
    provider,
    model,
    controller,
    execute,
    captured: () => captured,
    attempts: () => attempts,
  };
}
const prompt: PromptModelRequest = {
  purpose: 'director_plan',
  systemPrompt: 'Core-owned system instructions',
  prompt: 'Core-owned semantic envelope request',
  responseFormat: 'json',
};

it('routes real M02 references through canonical executeTask and local HTTP without guessing unknown limits', async () => {
  const f = await fixture(
    JSON.stringify({ choices: [{ message: { content: '{"semantic":"test-only"}' } }] }),
  );
  const result = await f.execute(prompt);
  expect(result.data['response']).toEqual({ text: '{"semantic":"test-only"}' });
  expect(result.modelProfileId).toBe(f.model.id);
  expect(f.captured()).toEqual({
    model: 'test-semantic-model',
    messages: [
      { role: 'system', content: prompt.systemPrompt },
      { role: 'user', content: prompt.prompt },
    ],
    stream: false,
    response_format: { type: 'json_object' },
  });
  expect(f.captured()).not.toHaveProperty('max_tokens');
});
it('rejects unsupported media before HTTP and never silently drops video or audio', async () => {
  const f = await fixture('{}');
  for (const kind of ['video', 'audio'] as const)
    await expect(
      f.execute({
        ...prompt,
        attachments: [
          { kind, mimeType: kind === 'video' ? 'video/mp4' : 'audio/wav', data: 'dGVzdA==' },
        ],
      }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0006' });
  expect(f.captured()).toBeNull();
});
it.each([
  ['provider body contains credential and SQL', 500, 'HAIRUIBO_PRM_E_0018'],
  ['malformed-json', 200, 'HAIRUIBO_PRM_E_0019'],
  ['{"choices":[]}', 200, 'HAIRUIBO_PRM_E_0019'],
])('sanitizes real HTTP failure: %s', async (reply, status, code) => {
  const f = await fixture(reply, status);
  const failure: unknown = await f.execute(prompt).then(
    () => null,
    (error: unknown) => error,
  );
  expect(failure).toMatchObject({ code });
  // the message is fixed text of ours: nothing the provider said is forwarded
  expect(String((failure as Error).message)).not.toMatch(/credential|SQL|malformed/i);
});
// What a JoyMaaS-style service answers is told apart, so the user is not left with one generic hint.
it.each([
  ['key refused', '{"error":{"code":400,"message":"异常apikey"}}', 400, 'HAIRUIBO_PRM_E_0014'],
  [
    'model not open yet',
    '{"error":{"code":403,"message":"模型服务为预览状态，暂未开放","status":"PERMISSION_DENIED"}}',
    403,
    'HAIRUIBO_PRM_E_0015',
  ],
  [
    'key may not use the model',
    '{"error":{"code":400,"message":"该key不允许访问该模型"}}',
    400,
    'HAIRUIBO_PRM_E_0015',
  ],
  ['unknown address', '{"error":{"message":"参数解析失败"}}', 400, 'HAIRUIBO_PRM_E_0016'],
  ['path not found', 'Not Found', 404, 'HAIRUIBO_PRM_E_0016'],
  ['quota', '{"error":{"message":"余额不足"}}', 402, 'HAIRUIBO_PRM_E_0017'],
  ['rate limit', '{}', 429, 'HAIRUIBO_PRM_E_0017'],
  ['401', '{}', 401, 'HAIRUIBO_PRM_E_0014'],
])('tells the user why the service refused: %s', async (_name, reply, status, code) => {
  const f = await fixture(reply, status);
  await expect(f.execute(prompt)).rejects.toMatchObject({ code });
});
it('accepts a key that was saved but never tested', async () => {
  const f = await fixture(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), 200);
  await expect(f.execute(prompt)).resolves.toBeTruthy();
});
it('rejects unsafe provider endpoints and cancellation through the same transport', async () => {
  const f = await fixture('{}');
  expect(() =>
    createPromptPlanningGateway({
      provider: { ...f.provider, baseUrl: 'http://external.example/v1' },
      model: f.model,
      credential: null,
      signal: f.controller.signal,
      secret: async () => null,
    }),
  ).toThrow();
  expect(() =>
    createPromptPlanningGateway({
      provider: { ...f.provider, baseUrl: 'https://user:secret@example.com/v1' },
      model: f.model,
      credential: null,
      signal: f.controller.signal,
      secret: async () => null,
    }),
  ).toThrow();
  f.controller.abort();
  await expect(f.execute(prompt)).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0011' });
  expect(f.captured()).toBeNull();
});

it('omits an empty system message (some services refuse it) and keeps a real one', async () => {
  const f = await fixture(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
  await f.execute({ ...prompt, systemPrompt: '' });
  expect(f.captured()).toMatchObject({ messages: [{ role: 'user', content: prompt.prompt }] });
  expect((f.captured() as { messages: unknown[] }).messages).toHaveLength(1);
});
it('removes a leading <think> block from a reply and leaves every other reply as written', async () => {
  const think = await fixture(
    JSON.stringify({
      choices: [{ message: { content: '<think>weighing options</think>\n{"a":1}' } }],
    }),
  );
  await expect(think.execute(prompt)).resolves.toMatchObject({
    data: { response: { text: '{"a":1}' } },
  });
  expect(normalizeModelText('plain text')).toBe('plain text');
  expect(normalizeModelText('```json\n{"a":1}\n```')).toBe('```json\n{"a":1}\n```');
  expect(normalizeModelText('<think>never closed')).toBe('<think>never closed');
});

const okReply = JSON.stringify({ choices: [{ message: { content: 'ok' } }] });
const respondOk: Behave = (_request, response) => {
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(okReply);
};
const stepOne: PromptModelRequest = { ...prompt, metadata: { stage: 'semantic_envelope' } };
const streamPart = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

it('collects a streaming HTTP answer completely before returning it to the Director', async () => {
  const events: string[] = [];
  const f = await fixture('', 200, {
    onEvent: (e) => events.push(e.text),
    behave: (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(
        streamPart('{"结果":') +
          streamPart('"完成"}') +
          'data: {"choices":[],"usage":{"completion_tokens":42}}\n\ndata: [DONE]\n\n',
      );
    },
  });
  await expect(f.execute(prompt)).resolves.toMatchObject({
    data: { response: { text: '{"结果":"完成"}' } },
  });
  expect(events.some((t) => t.includes('已开始接收'))).toBe(true);
  expect(events.at(-1)).toContain('42 tokens');
  expect(f.attempts()).toBe(1);
});
it('refuses an incomplete streaming answer without retrying or returning partial JSON', async () => {
  const f = await fixture('', 200, {
    behave: (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(streamPart('partial'));
    },
  });
  await expect(f.execute(prompt)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0019',
    message: expect.stringContaining('SSE_INCOMPLETE'),
  });
  expect(f.attempts()).toBe(1);
});
it('bounds recovery when the response stream keeps disconnecting', async () => {
  const f = await fixture('', 200, {
    behave: (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(streamPart('partial'));
      setTimeout(() => res.destroy(), 20);
    },
  });
  await expect(f.execute(prompt)).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0018' });
  expect(f.attempts()).toBe(2);
});
it('discards a disconnected partial answer and retries only that model call once', async () => {
  const events: { level: string; text: string }[] = [];
  const bodies: string[] = [];
  const f = await fixture('', 200, {
    onEvent: (event) => events.push(event),
    behave: (req, res, attempt) => {
      let body = '';
      req.on('data', (part) => {
        body += String(part);
      });
      req.on('end', () => {
        bodies.push(body);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (attempt === 1) {
          res.write(streamPart('discard this partial answer'));
          setTimeout(() => res.destroy(), 20);
        } else res.end(streamPart('complete') + 'data: [DONE]\n\n');
      });
    },
  });
  await expect(f.execute(prompt)).resolves.toMatchObject({
    data: { response: { text: 'complete' } },
  });
  expect(f.attempts()).toBe(2);
  expect(bodies[0]).toBe(bodies[1]);
  expect(events.filter((e) => e.text.includes('已返回'))).toHaveLength(1);
  expect(events.some((e) => e.text.includes('接收中断') && e.text.includes('丢弃未完成内容'))).toBe(
    true,
  );
});
it('keeps the call deadline active while reading stream data', async () => {
  const f = await fixture('', 200, {
    timeoutMs: 100,
    behave: (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(streamPart('partial'));
    },
  });
  await expect(f.execute(prompt)).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0020' });
  expect(f.attempts()).toBe(1);
});

it('says a slow answer is a timeout: how long, which host, which step — not a network failure', async () => {
  const f = await fixture('', 200, { behave: () => undefined, timeoutMs: 300 });
  const failure: unknown = await f.execute(stepOne).then(
    () => null,
    (error: unknown) => error,
  );
  expect(failure).toMatchObject({ code: 'HAIRUIBO_PRM_E_0020' });
  const message = String((failure as Error).message);
  expect(message).toContain('127.0.0.1');
  expect(message).toContain('第 1 次模型调用');
  expect(message).toContain('理解创作需求');
  expect(message).toContain('没有返回结果');
  expect(message).not.toContain('检查网络');
});

it('retries once when the other side resets the connection before answering', async () => {
  const f = await fixture('', 200, {
    behave: (request, response, attempt) => {
      if (attempt === 1) return void request.socket.destroy();
      respondOk(request, response, attempt);
    },
  });
  await expect(f.execute(prompt)).resolves.toMatchObject({ data: { response: { text: 'ok' } } });
  expect(f.attempts()).toBe(2);
});

it('recovers the third precision call after a reset then a connect timeout without repeating accepted stages', async () => {
  const events: { level: string; text: string }[] = [];
  const f = await fixture('', 200, { onEvent: (event) => events.push(event) });
  const networkError = (code: string) => new TypeError('fetch failed', { cause: { code } });
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(okReply))
    .mockResolvedValueOnce(new Response(okReply))
    .mockRejectedValueOnce(networkError('ECONNRESET'))
    .mockRejectedValueOnce(networkError('UND_ERR_CONNECT_TIMEOUT'))
    .mockResolvedValueOnce(new Response(okReply));
  await f.execute({ ...prompt, metadata: { stage: 'segmentation' } });
  await f.execute(stepOne);
  await expect(f.execute({ ...prompt, purpose: 'precision_plan' })).resolves.toMatchObject({
    data: { response: { text: 'ok' } },
  });
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(fetch.mock.calls.slice(2).map(([, init]) => init?.body)).toEqual([
    fetch.mock.calls[2]?.[1]?.body,
    fetch.mock.calls[2]?.[1]?.body,
    fetch.mock.calls[2]?.[1]?.body,
  ]);
  expect(events.filter((e) => e.text.includes('模型调用 ·'))).toHaveLength(3);
  expect(events.some((e) => e.text.includes('连接超时') && e.text.includes('自动重试 2 次'))).toBe(
    true,
  );
  expect(events.at(-1)?.text).toMatch(/^第 3 次 · 生成提示词方案已返回/);
});

it('bounds pre-connect recovery and reports the actual cause and retry count', async () => {
  const events: { level: string; text: string }[] = [];
  const f = await fixture('', 200, { onEvent: (event) => events.push(event) });
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(
    new TypeError('fetch failed', {
      cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
    }),
  );
  await expect(f.execute(prompt)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0018',
    message: expect.stringContaining('已自动重试 2 次'),
  });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(events.filter((e) => e.text.includes('自动重试') && e.level === 'info')).toHaveLength(2);
  expect(events.map((e) => e.text).join('\n')).not.toContain('连接被对方中断');
});

it('honors cancellation while waiting to reconnect and makes no further request', async () => {
  // the event only arrives while `execute` runs, after `f` exists
  const f = await fixture('', 200, {
    onEvent: (event) => {
      if (event.text.includes('自动重试')) f.controller.abort();
    },
  });
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
    new TypeError('fetch failed', {
      cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
    }),
  );
  await expect(f.execute(prompt)).rejects.toBeDefined();
  expect(f.controller.signal.aborted).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps the overall call deadline active during reconnect backoff', async () => {
  const f = await fixture('', 200, { timeoutMs: 30 });
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
    new TypeError('fetch failed', {
      cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
    }),
  );
  await expect(f.execute(prompt)).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0020' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('uses the desktop-supplied proxy-aware fetch instead of the Node connection pool', async () => {
  const f = await fixture(okReply);
  const nodeFetch = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new Error('unexpected Node transport'));
  const desktopFetch = vi.fn(async () => new Response(okReply));
  const gateway = createPromptPlanningGateway({
    provider: f.provider,
    model: f.model,
    credential: null,
    secret: async () => null,
    signal: f.controller.signal,
    fetchImpl: desktopFetch,
  });
  await expect(
    gateway.executeTask('PROMPT_GENERATION', {
      requestId: randomUUID(),
      projectId: randomUUID(),
      data: { providerProfileId: f.provider.id, modelProfileId: f.model.id, request: prompt },
    }),
  ).resolves.toMatchObject({ data: { response: { text: 'ok' } } });
  expect(desktopFetch).toHaveBeenCalledTimes(1);
  expect(nodeFetch).not.toHaveBeenCalled();
});

it.each(['ERR_CONNECTION_RESET', 'ERR_EMPTY_RESPONSE'])(
  'classifies Chromium %s and connect-timeout failures and recovers using the same transport',
  async (reset) => {
    const f = await fixture(okReply);
    const desktopFetch = vi
      .fn()
      .mockRejectedValueOnce(new Error(`net::${reset}`))
      .mockRejectedValueOnce(new Error('net::ERR_CONNECTION_TIMED_OUT'))
      .mockResolvedValueOnce(new Response(okReply));
    const gateway = createPromptPlanningGateway({
      provider: f.provider,
      model: f.model,
      credential: null,
      secret: async () => null,
      signal: f.controller.signal,
      fetchImpl: desktopFetch,
    });
    await expect(
      gateway.executeTask('PROMPT_GENERATION', {
        requestId: randomUUID(),
        projectId: randomUUID(),
        data: { providerProfileId: f.provider.id, modelProfileId: f.model.id, request: prompt },
      }),
    ).resolves.toMatchObject({ data: { response: { text: 'ok' } } });
    expect(desktopFetch).toHaveBeenCalledTimes(3);
  },
);

it('after the one retry, a connection that keeps being reset is reported with host, step and cause', async () => {
  const f = await fixture('', 200, { behave: (request) => void request.socket.destroy() });
  const failure: unknown = await f.execute({ ...prompt, metadata: {} }).then(
    () => null,
    (error: unknown) => error,
  );
  expect(failure).toMatchObject({ code: 'HAIRUIBO_PRM_E_0018' });
  const message = String((failure as Error).message);
  expect(message).toContain('127.0.0.1');
  expect(message).toContain('生成提示词方案');
  expect(message).toContain('连接被对方中断');
  expect(message).toContain('已自动重试 1 次');
  expect(f.attempts()).toBe(2);
});

it('a server error says the service failed (HTTP status, step), never forwards its text, and is not "check your network"', async () => {
  const f = await fixture('REMOTE SECRET TEXT sk-leak', 502);
  const failure: unknown = await f.execute(stepOne).then(
    () => null,
    (error: unknown) => error,
  );
  expect(failure).toMatchObject({ code: 'HAIRUIBO_PRM_E_0018' });
  const message = String((failure as Error).message);
  expect(message).toContain('HTTP 502');
  expect(message).toContain('自己出错了');
  expect(message).not.toMatch(/REMOTE|sk-leak|检查网络/);
});

it('counts the model calls of one planning run so the step can be named', async () => {
  const f = await fixture('', 200, { behave: () => undefined, timeoutMs: 200 });
  await f.execute(stepOne).catch(() => undefined);
  const second: unknown = await f.execute(prompt).then(
    () => null,
    (error: unknown) => error,
  );
  expect(String((second as Error).message)).toContain('第 2 次模型调用');
});

it('sends the JoyMaaS thinking switch only to JoyMaaS (a reasoning model took 162 s, 65 s without)', async () => {
  const f = await fixture(okReply);
  const sent: Record<string, unknown>[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: unknown, init?: { body?: string }) => {
    sent.push(JSON.parse(init?.body ?? '{}') as Record<string, unknown>);
    return new Response(okReply, { status: 200 });
  }) as typeof fetch;
  try {
    const gateway = createPromptPlanningGateway({
      provider: {
        ...f.provider,
        providerMode: 'CLOUD',
        baseUrl: 'https://modelservice.jdcloud.com/v1',
      },
      model: f.model,
      credential: null,
      secret: async () => 'sk-test',
      signal: f.controller.signal,
    });
    await gateway.executeTask('PROMPT_GENERATION', {
      requestId: randomUUID(),
      projectId: randomUUID(),
      data: { providerProfileId: f.provider.id, modelProfileId: f.model.id, request: prompt },
    });
    const other = createPromptPlanningGateway({
      provider: { ...f.provider, providerMode: 'CLOUD', baseUrl: 'https://api.example.com/v1' },
      model: f.model,
      credential: null,
      secret: async () => 'sk-test',
      signal: f.controller.signal,
    });
    await other.executeTask('PROMPT_GENERATION', {
      requestId: randomUUID(),
      projectId: randomUUID(),
      data: { providerProfileId: f.provider.id, modelProfileId: f.model.id, request: prompt },
    });
  } finally {
    globalThis.fetch = realFetch;
  }
  expect(sent[0]).toMatchObject({ thinking: { type: 'disabled' }, stream: true });
  expect(sent[1]).toMatchObject({ stream: false });
  expect(sent[1]).not.toHaveProperty('thinking');
});

it('reports each model call to the call log: sent, returned with seconds and tokens, retried, failed', async () => {
  const events: { level: string; text: string }[] = [];
  const f = await fixture(
    JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: { completion_tokens: 42 } }),
    200,
    { onEvent: (event) => events.push(event) },
  );
  await f.execute(stepOne);
  expect(events[0]).toMatchObject({ level: 'info' });
  expect(events[0]?.text).toMatch(
    /^第 1 次模型调用 · 理解创作需求：已发送（\d+ KB），等待 test-semantic-model 返回…$/,
  );
  expect(events[1]).toMatchObject({ level: 'ok' });
  expect(events[1]?.text).toMatch(/^第 1 次 · 理解创作需求已返回（用时 \d+ 秒，输出 42 tokens）$/);

  events.length = 0;
  const retrying = await fixture('', 200, {
    onEvent: (event) => events.push(event),
    behave: (request, response, attempt) => {
      if (attempt === 1) return void request.socket.destroy();
      respondOk(request, response, attempt);
    },
  });
  await retrying.execute(prompt);
  expect(events.map((event) => event.text).some((text) => text.includes('自动重试 1 次'))).toBe(
    true,
  );

  events.length = 0;
  const failing = await fixture('{}', 400, { onEvent: (event) => events.push(event) });
  await failing.execute(prompt).catch(() => undefined);
  expect(events.at(-1)).toMatchObject({ level: 'error' });
  expect(events.at(-1)?.text).toMatch(/^第 1 次 · 未成功（用时 \d+ 秒）：服务没有接受这次请求$/);
});

it('puts nothing the remote side said, and no key, into the call log', async () => {
  const events: { level: string; text: string }[] = [];
  const f = await fixture('REMOTE SECRET TEXT sk-leak', 502, {
    onEvent: (event) => events.push(event),
  });
  await f.execute(prompt).catch(() => undefined);
  expect(JSON.stringify(events)).not.toMatch(/REMOTE|sk-leak/);
});
