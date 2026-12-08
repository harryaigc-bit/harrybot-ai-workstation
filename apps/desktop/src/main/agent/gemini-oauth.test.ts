import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { createGeminiOAuth } from './gemini-oauth';
import type { GeminiGrant } from './settings';

it('rotates every refresh token and rejects both superseded tokens after persistence', async () => {
  const hash = (token: string) => createHash('sha256').update(token).digest('base64url');
  const clientId = randomUUID();
  let stored: GeminiGrant[] = [{ clientId, accessHash: hash('initial-access'), accessExpires: Date.now() + 60_000,
    refreshHash: hash('initial-refresh'), refreshExpires: Date.now() + 60_000 }];
  const principal = { id: randomUUID(), projectId: randomUUID(), tools: [] };
  let oauth = createGeminiOAuth('https://test.example', principal, { previous: stored, save: (grants) => { stored = grants; } });
  const server = createServer((req, res) => { void oauth.handle(req, res, new URL(req.url!, 'https://test.example')); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address() as { port: number };
  const refresh = async (token: string) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/token`, { method: 'POST',
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: token }) });
    return { status: response.status, body: await response.json() as { refresh_token: string; error?: string } };
  };
  try {
    const first = await refresh('initial-refresh');
    expect(first.status).toBe(200);
    expect(first.body.refresh_token).not.toBe('initial-refresh');
    expect(stored[0]!.refreshHash).toBe(hash(first.body.refresh_token));
    const second = await refresh(first.body.refresh_token);
    expect(second.status).toBe(200);
    expect(second.body.refresh_token).not.toBe(first.body.refresh_token);
    oauth.dispose();
    oauth = createGeminiOAuth('https://test.example', principal, { previous: stored, save: (grants) => { stored = grants; } });
    for (const old of ['initial-refresh', first.body.refresh_token]) {
      expect(await refresh(old)).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
    }
    expect((await refresh(second.body.refresh_token)).status).toBe(200);
  } finally { oauth.dispose(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
});
