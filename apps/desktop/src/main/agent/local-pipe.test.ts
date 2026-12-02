import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { startLocalAgent, connectLocalAgent } from './local-pipe';
import { createInterface } from 'node:readline';

it.runIf(process.platform === 'win32')(
  'connects to the same Windows profile with alternate path separators and case',
  async () => {
    const profile = `C:\\Hairuibo-${randomUUID()}\\Profile`;
    const token = 'path-alias-test-token';
    const stop = await startLocalAgent(
      profile,
      (matches) =>
        matches(token) ? { id: 'path-test', projectId: randomUUID(), tools: ['agent_context'] } : null,
      async () => ({}),
    );
    try {
      const socket = await connectLocalAgent(profile.replaceAll('\\', '/').toLowerCase(), token);
      socket.destroy();
    } finally {
      await stop();
    }
  },
);
it('authenticates local child then carries SDK JSON-RPC over the private pipe', async () => {
  const profile = `test-${randomUUID()}`;
  const token = 'test-local-token';
  const stop = await startLocalAgent(
    profile,
    (matches) =>
      matches(token) ? { id: 'test', projectId: randomUUID(), tools: ['query_reference_db'] } : null,
    async () => ({}),
  );
  try {
    const socket = await connectLocalAgent(profile, token);
    const lines = createInterface({ input: socket });
    socket.resume();
    const response = new Promise<string>((resolve) => lines.once('line', resolve));
    socket.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'test', version: '1' },
        },
      }) + '\n',
    );
    expect(JSON.parse(await response).result.serverInfo.name).toBe('hairuibo-workstation');
    lines.close();
    socket.destroy();
  } finally {
    await stop();
  }
});
