import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { agentHosts, startAgentHttp } from './server';
import { AgentSettings } from './settings';
import { createGeminiOAuth } from './gemini-oauth';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { getEventListeners } from 'node:events';
import { GEMINI_CREATIVE_TOOLS } from '../../shared/agent';

export function testSettings() {
  let stored: string | null = null;
  const secrets = new Map<string, string>();
  const settings = new AgentSettings(
    {
      read: () => stored,
      write: (v) => {
        stored = v;
      },
    },
    {
      isAvailable: () => true,
      store: (v) => {
        const id = `hairuibo-safe-storage:${randomUUID()}`;
        secrets.set(id, v);
        return id;
      },
      read: (id) => secrets.get(id) ?? null,
      remove: (id) => {
        secrets.delete(id);
      },
    },
  );
  return { settings, stored: () => stored };
}
describe('Agent MCP HTTP boundary', () => {
  it('offers a macOS Tailscale tunnel and filters unrelated VPN addresses', () => {
    const interfaces = {
      utun3: [{ family: 'IPv4', address: '100.65.0.3' }],
      utun5: [{ family: 'IPv4', address: '100.65.0.5' }, { family: 'IPv6', address: 'fd7a:115c:a1e0::5' }],
    } as const;
    expect(agentHosts(interfaces, 'darwin')).toEqual(['127.0.0.1', '100.65.0.5']);
    expect(agentHosts(interfaces, 'linux')).toEqual(['127.0.0.1']);
  });
  const cleanup: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const close of cleanup.splice(0).reverse()) await close();
  });
  it('releases the shutdown listeners when stateless MCP requests finish', async () => {
    const { settings } = testSettings();
    const token = settings.issue('reader', ['query_reference_db'], randomUUID());
    const server = await startAgentHttp({
      host: '127.0.0.1', port: 0, authenticate: (value) => settings.authenticate(value),
      invoke: async () => ({}),
    });
    cleanup.push(server.close);
    const added = vi.spyOn(AbortSignal.prototype, 'addEventListener');
    const removed = vi.spyOn(AbortSignal.prototype, 'removeEventListener');
    try {
      for (const id of [1, 2, 3]) {
        const response = await fetch(server.address, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list' }),
        });
        expect(response.status).toBe(200);
        expect(await response.json()).toHaveProperty('result.tools');
      }
      const listenerCounts = new Map<AbortSignal, number>();
      for (const signal of removed.mock.contexts as AbortSignal[]) {
        listenerCounts.set(signal, (listenerCounts.get(signal) ?? 0) + 1);
      }
      const shutdown = [...listenerCounts].find(([signal, count]) =>
        count === 3 && added.mock.contexts.includes(signal))?.[0];
      expect(shutdown).toBeDefined();
      expect(getEventListeners(shutdown!, 'abort')).toHaveLength(0);
    } finally {
      added.mockRestore();
      removed.mockRestore();
    }
  });
  it('SDK client cancellation aborts the original running invocation', async () => {
    const { settings } = testSettings();
    const token = settings.issue('reader', ['query_reference_db'], randomUUID());
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let aborted = false;
    const server = await startAgentHttp({
      host: '127.0.0.1',
      port: 0,
      authenticate: (t) => settings.authenticate(t),
      invoke: async (_owner, _tool, _input, signal) => {
        started();
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 500);
          signal.addEventListener(
            'abort',
            () => {
              aborted = true;
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
        return {};
      },
    });
    cleanup.push(server.close);
    const client = new Client({ name: 'cancel-test', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(server.address), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    cleanup.push(() => client.close());
    const controller = new AbortController();
    const pending = client.callTool(
      { name: 'query_reference_db', arguments: { query: 'test' } },
      undefined,
      { signal: controller.signal },
    );
    const rejected = expect(pending).rejects.toThrow();
    await ready;
    controller.abort();
    await rejected;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(aborted).toBe(true);
  });
  it('SDK connects, sees only permitted tools, rejects forbidden calls and revocation', async () => {
    const { settings, stored } = testSettings();
    const token = settings.issue('reader', ['query_reference_db'], randomUUID());
    const server = await startAgentHttp({
      host: '127.0.0.1',
      port: 0,
      authenticate: (t) => settings.authenticate(t),
      invoke: async (_principal, name, args) => ({ name, args, hits: [1] }),
    });
    cleanup.push(server.close);
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(server.address), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    cleanup.push(() => client.close());
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['query_reference_db']);
    expect(
      (await client.callTool({ name: 'query_reference_db', arguments: { query: '微笑' } })).isError,
    ).not.toBe(true);
    expect((await client.callTool({ name: 'generate_three_view', arguments: {} })).isError).toBe(
      true,
    );
    expect(stored()).not.toContain(token);
    settings.revoke(settings.view().clients[0]!.id);
    expect(
      (
        await fetch(server.address, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        })
      ).status,
    ).toBe(401);
  });
  it('advertises inline Gemini input schemas and enforces the same constraints on tool calls', async () => {
    const token = 'g'.repeat(43);
    const principal = { id: randomUUID(), projectId: randomUUID(), tools: [...GEMINI_CREATIVE_TOOLS] };
    const invoke = vi.fn(async () => ({}));
    const server = await startAgentHttp({
      host: '127.0.0.1',
      port: 0,
      gemini: createGeminiOAuth('https://gemini-schema.example.org', principal),
      authenticate: (value) => value === token ? principal : null,
      invoke,
    });
    cleanup.push(server.close);
    const client = new Client({ name: 'gemini-schema-test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(server.address), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }));
    cleanup.push(() => client.close());

    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual([...GEMINI_CREATIVE_TOOLS]);
    expect(tools.find(({ name }) => name === 'gemini_creative_run')?.annotations).toMatchObject({
      readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false,
    });
    expect(tools.find(({ name }) => name === 'query_reference_db')?.annotations).toMatchObject({
      readOnlyHint: true, idempotentHint: true, openWorldHint: false,
    });
    const { inputSchema } = tools.find(({ name }) => name === 'gemini_creative_run')!;
    const shortTextList = { type: 'array', items: { type: 'string', maxLength: 4_000 }, maxItems: 512 };
    const upsert = { type: 'string', const: 'upsert' };
    const ledgerMap = {
      type: 'object',
      additionalProperties: { type: 'string', minLength: 1, maxLength: 220 },
      propertyNames: { minLength: 1, maxLength: 100 },
    };
    const outlineScene = 'patches.properties.outlinePatch.anyOf.0.properties.scenes.items.properties';
    const screenplay = 'patches.properties.screenplayPatches.anyOf.0';
    expect(inputSchema).toMatchObject({
      type: 'object',
      required: ['action'],
      properties: { action: { type: 'string', enum: ['list', 'start', 'next', 'submit', 'continue'] } },
    });
    expect(inputSchema.properties).toHaveProperty(`${outlineScene}.beats`, shortTextList);
    expect(inputSchema.properties).toHaveProperty(`${outlineScene}.op`, upsert);
    expect(inputSchema.properties).toHaveProperty(`${screenplay}.maxItems`, 1);
    expect(inputSchema.properties).toHaveProperty(`${screenplay}.items.properties.castList`, shortTextList);
    expect(inputSchema.properties).toHaveProperty(`${screenplay}.items.properties.op`, upsert);
    for (const field of ['epistemicState', 'propHolders', 'wardrobeAndInjury']) {
      expect(inputSchema.properties).toHaveProperty(`ledger.properties.${field}`, ledgerMap);
    }
    expect(/"\$ref"\s*:/.test(JSON.stringify(tools))).toBe(false);

    const scene = { op: 'upsert', sceneId: randomUUID(), slugline: '客厅', castList: [], rawFormattedText: '室内。' };
    const invalid = await client.callTool({
      name: 'gemini_creative_run',
      arguments: { action: 'submit', patches: { screenplayPatches: [scene, scene] } },
    });
    expect(invalid.isError).toBe(true);
    expect(invoke).not.toHaveBeenCalled();
    const valid = await client.callTool({
      name: 'gemini_creative_run',
      arguments: { action: 'submit', patches: { screenplayPatches: [scene] } },
    });
    expect(valid.isError).not.toBe(true);
    expect(invoke).toHaveBeenCalledOnce();
  });
  it('lets Gemini chats reuse a request ID without rejecting or cancelling the other chat', async () => {
    const { settings } = testSettings();
    const token = settings.issue('gemini-fixture', ['query_reference_db'], randomUUID());
    const principal = settings.authenticate(token)!;
    const started = new Map<string, () => void>();
    const waiting = (query: string) => new Promise<void>((resolve) => started.set(query, resolve));
    const firstStarted = waiting('first');
    const secondStarted = waiting('second');
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    let firstAborted!: () => void;
    const firstDisconnect = new Promise<void>((resolve) => { firstAborted = resolve; });
    const aborted: string[] = [];
    const server = await startAgentHttp({
      host: '127.0.0.1',
      port: 0,
      gemini: createGeminiOAuth('https://gemini-transport.example.org', principal),
      authenticate: (value) => settings.authenticate(value),
      invoke: async (_principal, _tool, input, signal) => {
        const query = String(input['query']);
        const disconnected = new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => {
            aborted.push(query);
            if (query === 'first') firstAborted();
            resolve();
          }, { once: true });
        });
        started.get(query)?.();
        await Promise.race([done, disconnected]);
        return { query };
      },
    });
    cleanup.push(server.close);
    const post = (body: unknown, signal?: AbortSignal): Promise<Response> => fetch(server.address, {
      method: 'POST', signal,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify(body),
    });
    const call = (query: string, signal?: AbortSignal) => post({
      jsonrpc: '2.0', id: 7, method: 'tools/call',
      params: { name: 'query_reference_db', arguments: { query } },
    }, signal);
    const firstController = new AbortController();
    try {
      const first = call('first', firstController.signal).catch(() => null);
      await firstStarted;
      const second = call('second');
      await Promise.race([secondStarted, second.then((response) => {
        throw new Error('The second chat did not reach the tool. HTTP ' + response.status);
      })]);
      const notification = await post({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 } });
      expect(notification.status).toBe(202);
      expect(aborted).toEqual([]);
      firstController.abort();
      expect(await first).toBeNull();
      await firstDisconnect;
      expect(aborted).toEqual(['first']);
      finish();
      const response = await second;
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: 7, result: { content: [{ type: 'text', text: '{"query":"second"}' }] },
      });
    } finally {
      finish();
      firstController.abort();
    }
  });
  it('accepts owner cancellation at 16 active calls but never cancels another token request', async () => {
    const { settings } = testSettings();
    const token = settings.issue('owner', ['query_reference_db'], randomUUID());
    const stranger = settings.issue('other', ['query_reference_db'], randomUUID());
    let count = 0;
    let cancelled = 0;
    let ready!: () => void;
    const full = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const server = await startAgentHttp({
      host: '127.0.0.1',
      port: 0,
      authenticate: (t) => settings.authenticate(t),
      invoke: async (_owner, _name, _input, signal) => {
        if (++count === 16) ready();
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, 2000);
          signal.addEventListener(
            'abort',
            () => {
              cancelled++;
              clearTimeout(timeout);
              resolve();
            },
            { once: true },
          );
        });
        return {};
      },
    });
    cleanup.push(server.close);
    const post = (auth: string, body: unknown): Promise<Response> =>
      fetch(server.address, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(body),
      });
    const pending = Array.from({ length: 16 }, (_, id) =>
      post(token, {
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: 'query_reference_db', arguments: { query: 'test' } },
      }),
    );
    await full;
    const notice = { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 0 } };
    expect((await post(stranger, notice)).status).toBe(202);
    expect(cancelled).toBe(0);
    expect((await post(token, notice)).status).toBe(202);
    expect(cancelled).toBe(1);
    await server.close();
    await Promise.allSettled(pending);
  });
  it('rejects missing auth, hostile Origin, invalid Host and unsupported methods', async () => {
    const { settings } = testSettings();
    const token = settings.issue('reader', ['query_reference_db'], randomUUID());
    const server = await startAgentHttp({
      host: '127.0.0.1',
      port: 0,
      authenticate: (t) => settings.authenticate(t),
      invoke: async () => ({}),
    });
    cleanup.push(server.close);
    expect((await fetch(server.address, { method: 'POST' })).status).toBe(401);
    expect(
      (
        await fetch(server.address, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, Origin: 'https://evil.example' },
        })
      ).status,
    ).toBe(403);
    const hostileHost = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(
        server.address,
        { method: 'POST', headers: { Authorization: `Bearer ${token}`, Host: 'evil.example' } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end();
    });
    expect(hostileHost).toBe(403);
    expect(
      (
        await fetch(server.address, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        })
      ).status,
    ).toBe(405);
  });
  it('rejects JSON-RPC array batches and accepts localhost Host and lowercase bearer auth', async () => {
    const { settings } = testSettings();
    const token = settings.issue('reader', ['query_reference_db'], randomUUID());
    const server = await startAgentHttp({
      host: '127.0.0.1',
      port: 0,
      authenticate: (t) => settings.authenticate(t),
      invoke: async () => ({ ok: true }),
    });
    cleanup.push(server.close);
    const localUrl = new URL(server.address);
    localUrl.hostname = 'localhost';
    const batchRes = await fetch(localUrl, {
      method: 'POST',
      headers: {
        Authorization: `bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }]),
    });
    expect(batchRes.status).toBe(400);
    const singleRes = await fetch(localUrl, {
      method: 'POST',
      headers: {
        Authorization: `bearer ${token}`,
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    expect(singleRes.status).toBe(200);
  });
});
