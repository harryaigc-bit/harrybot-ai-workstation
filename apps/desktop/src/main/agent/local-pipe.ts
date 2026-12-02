import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createConnection, createServer, type Socket } from 'node:net';
import { chmodSync, lstatSync, mkdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { AgentPrincipal } from './settings';
import { createAgentServer, type AgentInvoke } from './server';

export function agentPipePath(profile: string): string {
  const identity = process.platform === 'win32' ? profile.replaceAll('/', '\\') : profile;
  const id = createHash('sha256')
    .update(process.platform === 'win32' ? identity.toLowerCase() : identity)
    .digest('hex')
    .slice(0, 24);
  if (process.platform === 'win32') return `\\\\.\\pipe\\hairuibo-agent-${id}`;
  const uid = process.getuid!();
  const directory = join(tmpdir(), 'hbot-' + uid);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077) !== 0)
    throw new Error('Unsafe local agent directory');
  return join(directory, id + '.sock');
}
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
const nonce = (): string => randomBytes(32).toString('hex');
const validNonce = (value: string): boolean => /^[a-f0-9]{64}$/.test(value);
function proof(key: string, role: 'server' | 'client', first: string, second: string): string {
  return createHmac('sha256', key).update([role, first, second].join(':')).digest('hex');
}
function matchesProof(expected: string, received: string): boolean {
  return validNonce(received) && timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

export async function startLocalAgent(
  profile: string,
  authenticate: (matches: (secret: string) => boolean) => AgentPrincipal | null,
  invoke: AgentInvoke,
): Promise<() => Promise<void>> {
  const sockets = new Set<Socket>();
  const pending = new Set<Socket>();
  const server = createServer((socket) => {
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
      const first = nonce();
      socket.write(first + '\n');
      const [second = '', response = ''] = (await readLine(socket)).split(' ');
      if (!validNonce(second) || !validNonce(response)) throw new Error('Invalid handshake');
      const matches = (key: string): boolean =>
        matchesProof(proof(key, 'client', first, second), response);
      let serverProof = '';
      const principal = authenticate((key) => {
        if (!matches(key)) return false;
        serverProof = proof(key, 'server', first, second);
        return true;
      });
      pending.delete(socket);
      if (!principal || sockets.size - pending.size > 8) throw new Error('Unauthorized');
      const mcp = createAgentServer(principal, async (_p, tool, input, signal) => {
        // Revalidate on every call, including after a token was revoked during this session.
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
    })().catch(() => socket.destroy());
  });
  const socketPath = agentPipePath(profile);
  if (process.platform !== 'win32') await removeStaleSocket(socketPath);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => {
      if (process.platform !== 'win32') {
        try {
          chmodSync(socketPath, 0o600);
        } catch (error) {
          server.close();
          reject(error);
          return;
        }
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
export async function connectLocalAgent(profile: string, token: string): Promise<Socket> {
  const socket = createConnection(agentPipePath(profile));
  let stage = 'CONNECT';
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    stage = 'PROOF';
    const first = await readLine(socket);
    if (!validNonce(first)) throw new Error('Invalid local agent');
    const second = nonce();
    socket.write(second + ' ' + proof(token, 'client', first, second) + '\n');
    if (!matchesProof(proof(token, 'server', first, second), await readLine(socket))) {
      throw new Error('Unauthorized');
    }
    return socket;
  } catch (error) {
    socket.destroy();
    if (stage === 'CONNECT') throw error;
    throw Object.assign(new Error('Local authentication failed'), { code: `AUTH_${stage}` });
  }
}
