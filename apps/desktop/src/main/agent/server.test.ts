import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { agentHosts, startAgentHttp } from './server';
import { AgentSettings } from './settings';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';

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
});
