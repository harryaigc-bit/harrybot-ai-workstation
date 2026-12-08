import { createConnection, createServer, type Socket } from 'node:net';
import { chmodSync, lstatSync, unlinkSync } from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { AgentPrincipal } from './settings';
import { createAgentServer, type AgentInvoke } from './server';
import { startWindowsUserPipe } from './windows-user-pipe';
import {
  agentPipePath,
  connectLocalAgent,
  handshakeNonce,
  handshakeProof,
  matchesHandshakeProof,
  readHandshakeLine,
  validHandshakeNonce,
} from './local-pipe-client';
export { agentPipePath, connectLocalAgent };
async function removeStaleSocket(path: string): Promise<void> {
  let prior;
  try {
    prior = lstatSync(path, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  if (!prior.isSocket() || prior.uid !== BigInt(process.getuid!()))
    throw new Error('Unsafe local agent socket');
  const code = await new Promise<string>((resolve) => {
    const probe = createConnection(path);
    probe.once('connect', () => {
      probe.destroy();
      resolve('LIVE');
    });
    probe.once('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? 'UNKNOWN'));
    probe.setTimeout(1000, () => {
      probe.destroy();
      resolve('TIMEOUT');
    });
  });
  if (code === 'ENOENT') return;
  if (code !== 'ECONNREFUSED') throw new Error('Local agent socket is already in use');
  const current = lstatSync(path, { bigint: true });
  if (current.isSocket() && current.ino === prior.ino && current.dev === prior.dev)
    unlinkSync(path);
}
export async function startLocalAgent(
  profile: string,
  authenticate: (matches: (secret: string) => boolean) => AgentPrincipal | null,
  invoke: AgentInvoke,
): Promise<() => Promise<void>> {
  const sockets = new Set<Socket>();
  const pending = new Set<Socket>();
  const onConnection = (socket: Socket): void => {
    if (sockets.size >= 12 || pending.size >= 4) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    pending.add(socket);
    socket.on('close', () => {
      sockets.delete(socket);
      pending.delete(socket);
    });
    socket.on('error', () => socket.destroy());
    void (async () => {
      const first = handshakeNonce();
      socket.write(first + '\n');
      const [second = '', response = ''] = (await readHandshakeLine(socket)).split(' ');
      if (!validHandshakeNonce(second) || !validHandshakeNonce(response)) throw new Error('Invalid handshake');
      const matches = (key: string): boolean =>
        matchesHandshakeProof(handshakeProof(key, 'client', first, second), response);
      let serverProof = '';
      const principal = authenticate((key) => {
        if (!matches(key)) return false;
        serverProof = handshakeProof(key, 'server', first, second);
        return true;
      });
      pending.delete(socket);
      if (!principal || sockets.size - pending.size > 8) throw new Error('Unauthorized');
      const mcp = createAgentServer(principal, async (_p, tool, input, signal) => {
        const current = authenticate(matches);
        if (!current || !current.tools.includes(tool as never)) throw new Error('Unauthorized');
        return invoke(current, tool, input, signal);
      });
      const revoked = setInterval(() => {
        if (!authenticate(matches)) socket.destroy();
      }, 1000);
      revoked.unref();
      socket.once('close', () => clearInterval(revoked));
      socket.write(serverProof + '\n');
      const transport = new StdioServerTransport(socket, socket, {
        maxBufferSize: 8 * 1024 * 1024,
      });
      transport.onerror = () => socket.destroy();
      socket.once('close', () => {
        void mcp.close();
      });
      await mcp.connect(transport);
      socket.resume();
    })().catch((error: unknown) => {
      const reason = error instanceof Error ? error.message.replace(/[\r\n]/g, ' ').slice(0, 256) : 'Unknown failure';
      console.warn('[local-agent] Handshake failed:', reason);
      socket.destroy();
    });
  };
  const socketPath = agentPipePath(profile);
  if (process.platform === 'win32') return startWindowsUserPipe(socketPath, onConnection);
  const server = createServer(onConnection);
  await removeStaleSocket(socketPath);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => {
      try {
        chmodSync(socketPath, 0o600);
      } catch (error) {
        server.close();
        reject(error);
        return;
      }
      server.off('error', reject);
      resolve();
    });
  });
  return async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}
