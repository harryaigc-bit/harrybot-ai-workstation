import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { startLocalAgent, connectLocalAgent, agentPipePath } from './local-pipe';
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

it.runIf(process.platform !== 'win32')(
  'restarts after a child is force-killed with its stale Unix socket left behind',
  async () => {
    const profile = `crash-${randomUUID()}`;
    const socketPath = agentPipePath(profile);
    const child = spawn(
      process.execPath,
      [
        '-e',
        "require('node:net').createServer().listen(process.argv[1], () => console.log('READY'))",
        socketPath,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const output = createInterface({ input: child.stdout! });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Child socket did not start')), 5000);
        output.once('line', (line) => {
          clearTimeout(timer);
          if (line === 'READY') resolve();
          else reject(new Error(`Unexpected child output: ${line}`));
        });
        child.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`Socket child exited before ready: ${code}`));
        });
      });
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
      child.kill('SIGKILL');
      await exited;
      expect(existsSync(socketPath)).toBe(true);

      const stop = await startLocalAgent(
        profile,
        () => null,
        async () => ({}),
      );
      try {
        expect(existsSync(socketPath)).toBe(true);
      } finally {
        await stop();
      }
      expect(existsSync(socketPath)).toBe(false);
    } finally {
      output.close();
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  },
);

it.runIf(process.platform !== 'win32')(
  'does not unlink another live local Agent socket when a duplicate start is attempted',
  async () => {
    const profile = `active-${randomUUID()}`;
    const token = 'active-agent-token';
    const stop = await startLocalAgent(
      profile,
      (matches) =>
        matches(token)
          ? { id: 'active', projectId: randomUUID(), tools: ['agent_context'] }
          : null,
      async () => ({}),
    );
    try {
      await expect(
        startLocalAgent(
          profile,
          () => null,
          async () => ({}),
        ),
      ).rejects.toThrow();
      const socket = await connectLocalAgent(profile, token);
      socket.destroy();
    } finally {
      await stop();
    }
  },
);
