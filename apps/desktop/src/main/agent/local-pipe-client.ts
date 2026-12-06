import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createConnection, type Socket } from 'node:net';
import { lstatSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

export function readHandshakeLine(socket: Socket): Promise<string> {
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

export const handshakeNonce = (): string => randomBytes(32).toString('hex');
export const validHandshakeNonce = (value: string): boolean => /^[a-f0-9]{64}$/.test(value);

export function handshakeProof(
  key: string,
  role: 'server' | 'client',
  first: string,
  second: string,
): string {
  return createHmac('sha256', key).update([role, first, second].join(':')).digest('hex');
}

export function matchesHandshakeProof(expected: string, received: string): boolean {
  return (
    validHandshakeNonce(received) &&
    Buffer.byteLength(expected) === Buffer.byteLength(received) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(received))
  );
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
    const first = await readHandshakeLine(socket);
    if (!validHandshakeNonce(first)) throw new Error('Invalid local agent');
    const second = handshakeNonce();
    socket.write(second + ' ' + handshakeProof(token, 'client', first, second) + '\n');
    if (
      !matchesHandshakeProof(
        handshakeProof(token, 'server', first, second),
        await readHandshakeLine(socket),
      )
    ) {
      throw new Error('Unauthorized');
    }
    return socket;
  } catch (error) {
    socket.destroy();
    if (stage === 'CONNECT') throw error;
    throw Object.assign(new Error('Local authentication failed'), { code: `AUTH_${stage}` });
  }
}
