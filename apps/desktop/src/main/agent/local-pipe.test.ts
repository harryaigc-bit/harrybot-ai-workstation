import { expect, it, vi } from 'vitest';
import { createConnection } from 'node:net';
import { randomUUID } from 'node:crypto';
vi.mock('./server', () => ({ createAgentServer: vi.fn() }));
import { agentPipePath, startLocalAgent } from './local-pipe';
it('logs a malformed handshake reason and closes the connection', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const profile = `test-${randomUUID()}`;
  const stop = await startLocalAgent(profile, () => null, vi.fn());
  try {
    const socket = createConnection(agentPipePath(profile));
    await new Promise<void>((resolve, reject) => { socket.once('error', reject); socket.once('data', () => socket.write('bad proof\n')); socket.once('close', () => resolve()); });
    expect(warning).toHaveBeenCalledWith('[local-agent] Handshake failed:', 'Invalid handshake');
  } finally { await stop(); warning.mockRestore(); }
});
it('still rejects the fifth pending handshake', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const profile = `test-${randomUUID()}`;
  const stop = await startLocalAgent(profile, () => null, vi.fn());
  const sockets: ReturnType<typeof createConnection>[] = [];
  try {
    for (let i = 0; i < 4; i++) {
      const socket = createConnection(agentPipePath(profile)); sockets.push(socket);
      await new Promise<void>((resolve, reject) => { socket.once('data', () => resolve()); socket.once('error', reject); });
    }
    const fifth = createConnection(agentPipePath(profile)); sockets.push(fifth);
    let received = false; fifth.on('data', () => { received = true; });
    await new Promise<void>((resolve) => { fifth.on('error', () => {}); fifth.once('close', () => resolve()); });
    expect(received).toBe(false);
  } finally { for (const socket of sockets) socket.destroy(); await stop(); warning.mockRestore(); }
});
