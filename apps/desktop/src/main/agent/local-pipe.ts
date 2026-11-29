import { createHash } from 'node:crypto';
import { createConnection, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { AgentPrincipal } from './settings';
import { createAgentServer, type AgentInvoke } from './server';

export function agentPipePath(profile: string): string {
  const identity = process.platform === 'win32' ? profile.replaceAll('/', '\\') : profile;
  const id = createHash('sha256').update(identity.toLowerCase()).digest('hex').slice(0, 24);
  return process.platform === 'win32'
    ? `\\\\.\\pipe\\hairuibo-agent-${id}`
    : join(tmpdir(), `hairuibo-agent-${id}.sock`);
}
function readLine(socket: Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    let value = '';
    const timer = setTimeout(() => finish(new Error('Local authentication timed out')), 5000);
    const finish = (error?: Error, line?: string): void => {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
      if (error) reject(error);
      else resolve(line!);
    };
    const onError = (): void => finish(new Error('Local transport failed'));
    const onClose = (): void => finish(new Error('Local transport closed'));
    const onData = (chunk: Buffer): void => {
      value += chunk.toString('utf8');
      if (value.length > 16384) {
        finish(new Error('Local handshake too large'));
        socket.destroy();
        return;
      }
      const end = value.indexOf('\n');
      if (end >= 0) {
        socket.pause();
        finish(undefined, value.slice(0, end));
        if (end + 1 < value.length) socket.unshift(Buffer.from(value.slice(end + 1)));
      }
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
    socket.resume();
  });
}
export async function startLocalAgent(
  profile: string,
  authenticate: (token: string) => AgentPrincipal | null,
  invoke: AgentInvoke,
): Promise<() => Promise<void>> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    if (sockets.size >= 8) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    void (async () => {
      const token = await readLine(socket);
      const principal = authenticate(token);
      if (!principal) throw new Error('Unauthorized');
      const mcp = createAgentServer(principal, async (_p, tool, input, signal) => {
        // Revalidate on every call, including after a token was revoked during this session.
        const current = authenticate(token);
        if (!current || !current.tools.includes(tool as never)) throw new Error('Unauthorized');
        return invoke(current, tool, input, signal);
      });
      const revoked = setInterval(() => {
        if (!authenticate(token)) socket.destroy();
      }, 1000);
      revoked.unref();
      socket.once('close', () => clearInterval(revoked));
      socket.write('OK\n');
      const transport = new StdioServerTransport(socket, socket, { maxBufferSize: 256 * 1024 });
      socket.once('close', () => {
        void mcp.close();
      });
      await mcp.connect(transport);
      socket.resume();
    })().catch(() => socket.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(agentPipePath(profile), () => {
      server.off('error', reject);
      resolve();
    });
  });
  return async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}
export async function connectLocalAgent(profile: string, token: string): Promise<Socket> {
  const socket = createConnection(agentPipePath(profile));
  let stage = 'CONNECT';
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    stage = 'PROOF';
    socket.write(`${token}\n`);
    if ((await readLine(socket)) !== 'OK') throw new Error('Unauthorized');
    return socket;
  } catch (error) {
    socket.destroy();
    if (stage === 'CONNECT') throw error;
    throw Object.assign(new Error('Local authentication failed'), { code: `AUTH_${stage}` });
  }
}
