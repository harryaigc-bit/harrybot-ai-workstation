import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { TeamNetwork, contact, memberId, isLocalPeer } from './team-lan';

it('discovers a host, authenticates its certificate and keeps unpublished teams unavailable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-lan-'));
  const host = new TeamNetwork(true);
  const client = new TeamNetwork(true);
  const id = randomUUID();
  try {
    await client.listen();
    await host.share(root, { id, title: '夏日', name: '导演' }, async ({ token }) => ({
      json: { ok: token === 'a'.repeat(64) },
    }));
    await vi.waitFor(() => expect(client.list().some((r) => r.id === id)).toBe(true), {
      timeout: 6000,
    });
    const peer = client.resolve(id);
    expect(await contact(peer, 'a'.repeat(64), { kind: 'read' })).toEqual({ ok: true });
    await expect(
      contact({ ...peer, cert: 'bad' }, 'a'.repeat(64), { kind: 'read' }),
    ).rejects.toThrow();
    // Revoking one participant must interrupt their outstanding response only.
    let started = false;
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await host.share(root, { id, title: '夏日', name: '导演' }, async ({ token }) => {
      if (token === 'a'.repeat(64)) {
        started = true;
        await gate;
      }
      return { json: { ok: true } };
    });
    const loading = contact(peer, 'a'.repeat(64), { kind: 'read' });
    const rejected = expect(loading).rejects.toThrow();
    try {
      await vi.waitFor(() => expect(started).toBe(true));
      host.cancel(id, memberId('a'.repeat(64)));
      await rejected;
      expect(await contact(peer, 'b'.repeat(64), { kind: 'read' })).toEqual({ ok: true });
    } finally {
      release();
    }
    host.hide(id);
    await expect(contact(peer, 'a'.repeat(64), { kind: 'read' })).rejects.toThrow();
    expect(isLocalPeer('8.8.8.8')).toBe(false);
  } finally {
    host.close();
    client.close();
    await rm(root, { recursive: true, force: true });
  }
});
