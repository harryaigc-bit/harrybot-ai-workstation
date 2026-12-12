import { createHash } from 'node:crypto';
import { createSocket, type Socket } from 'node:dgram';
import { createReadStream } from 'node:fs';
import { readFile, writeFile, stat, open, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, request, type Server } from 'node:https';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join, basename } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { generate } from 'selfsigned';
import { z } from 'zod';

const group = '239.255.73.41';
const discoveryPort = 45827;
const domain = 'team.harrybot.local';
const announcement = z.object({
  protocol: z.literal('harrybot-lan-1'),
  id: z.string().uuid(),
  title: z.string().max(255),
  name: z.string().max(50),
  port: z.number().int().min(1024).max(65535),
  cert: z
    .string()
    .max(1600)
    .regex(/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\s*$/),
});
export const peerSchema = announcement.extend({ address: z.string().refine(isIPv4) });
export type Peer = z.infer<typeof peerSchema>;
type Room = Pick<Peer, 'id' | 'title' | 'name'>;
type Handler = (call: {
  token: string;
  input: unknown;
  body: IncomingMessage;
  fileName?: string;
  address: string;
}) => Promise<{ json: unknown } | { path: string }>;
const credentials = z.object({ cert: z.string(), key: z.string() });
type Keys = z.infer<typeof credentials>;

function adapters(): { address: string; netmask: string }[] {
  return Object.values(networkInterfaces()).flatMap((items) =>
    (items ?? []).filter((i) => i.family === 'IPv4' && !i.internal && privateV4(i.address)),
  );
}
function privateV4(ip: string): boolean {
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip) && isIPv4(ip);
}
export function isLocalPeer(ip: string): boolean {
  if (ip === '127.0.0.1') return true;
  if (!privateV4(ip)) return false;
  const parts = ip.split('.').map(Number);
  return adapters().some(({ address, netmask }) => {
    const mask = netmask.split('.').map(Number);
    return address
      .split('.')
      .every((octet, i) => ((Number(octet) ^ Number(parts[i])) & Number(mask[i])) === 0);
  });
}

async function certificate(home: string): Promise<Keys> {
  const path = join(home, 'host-tls.json');
  try {
    return credentials.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const pair = await generate([{ name: 'commonName', value: domain }], {
    keyType: 'ec',
    curve: 'P-256',
    algorithm: 'sha256',
    notBeforeDate: new Date(Date.now() - 86400000),
    notAfterDate: new Date(Date.now() + 315360000000),
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: domain }] }],
  });
  const keys = { cert: pair.cert, key: pair.private };
  await writeFile(path, JSON.stringify(keys), { flag: 'wx', mode: 0o600 });
  return keys;
}

export function memberId(token: string): string {
  const h = createHash('sha256').update(token).digest('hex');
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    '4' + h.slice(13, 16),
    'a' + h.slice(17, 20),
    h.slice(20, 32),
  ].join('-');
}

export class TeamNetwork {
  private socket?: Socket;
  private server?: Server;
  private starting?: Promise<void>;
  private serving?: Promise<void>;
  private timer?: ReturnType<typeof setInterval>;
  private transfers = new Map<ServerResponse, { id: string; actor: string }>();
  private rooms = new Map<string, { room: Room; handle: Handler; active: () => boolean }>();
  private peers = new Map<string, { peer: Peer; seen: number }>();
  private cert = '';
  private port = 0;
  constructor(private readonly loopbackOnly = false) {}

  listen(): Promise<void> {
    this.starting ??= this.openDiscovery().catch((error) => {
      this.starting = undefined;
      throw error;
    });
    return this.starting;
  }
  private async openDiscovery(): Promise<void> {
    const socket = createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => {});
    socket.on('message', (bytes, source) => {
      if (
        bytes.length > 3000 ||
        !isLocalPeer(source.address) ||
        (this.loopbackOnly && source.address !== '127.0.0.1')
      )
        return;
      try {
        const info = announcement.parse(JSON.parse(bytes.toString()));
        if (this.rooms.has(info.id)) return;
        if (this.peers.size < 100 || this.peers.has(info.id))
          this.peers.set(info.id, { peer: { ...info, address: source.address }, seen: Date.now() });
      } catch {
        /* Ignore packets from other software. */
      }
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('error', reject);
      socket.bind(this.loopbackOnly ? 45828 : discoveryPort, '0.0.0.0', () => {
        socket.off('error', reject);
        resolve();
      });
    });
    this.socket = socket;
    socket.setMulticastTTL(1);
    socket.setMulticastLoopback(true);
    socket.setBroadcast(true);
    for (const address of this.interfaces()) {
      try {
        socket.addMembership(group, address);
      } catch {
        /* Broadcast can still be available. */
      }
    }
    this.timer = setInterval(() => this.announce(), 2000);
    this.timer.unref();
    socket.unref();
  }

  private interfaces(): string[] {
    return this.loopbackOnly ? ['127.0.0.1'] : adapters().map((i) => i.address);
  }
  private announce(): void {
    const socket = this.socket;
    if (!socket) return;
    for (const [id, item] of this.rooms) {
      if (!item.active()) {
        this.hide(id);
        continue;
      }
      const packet = Buffer.from(
        JSON.stringify({
          ...item.room,
          protocol: 'harrybot-lan-1',
          cert: this.cert,
          port: this.port,
        }),
      );
      for (const address of this.interfaces()) {
        try {
          socket.setMulticastInterface(address);
          socket.send(packet, this.loopbackOnly ? 45828 : discoveryPort, group, () => {});
        } catch {
          /* Adapter disconnected. */
        }
      }
      if (!this.loopbackOnly) {
        for (const { address, netmask } of adapters()) {
          const mask = netmask.split('.').map(Number);
          const broadcast = address
            .split('.')
            .map((part, i) => Number(part) | (255 ^ Number(mask[i])))
            .join('.');
          if (broadcast !== address) socket.send(packet, discoveryPort, broadcast, () => {});
        }
      }
    }
  }
  list(): Room[] {
    for (const [id, entry] of this.peers) if (Date.now() - entry.seen > 9000) this.peers.delete(id);
    return [...this.peers.values()].map(({ peer: { id, title, name } }) => ({ id, title, name }));
  }
  resolve(id: string, saved?: Peer): Peer {
    this.list();
    const found = this.peers.get(id)?.peer;
    if (found && (!saved || saved.cert === found.cert)) return found;
    if (saved && saved.id === id) return saved;
    throw new Error('未发现该影片，请确认主创在线并使用同一局域网。');
  }

  async share(
    home: string,
    room: Room,
    handle: Handler,
    active: () => boolean = () => true,
  ): Promise<void> {
    await this.listen();
    this.serving ??= this.serve(home).catch((error) => {
      this.serving = undefined;
      throw error;
    });
    await this.serving;
    if (!active()) {
      if (!this.rooms.size) this.hide(room.id);
      return;
    }
    this.rooms.set(room.id, { room, handle, active });
    this.announce();
  }
  private async serve(home: string): Promise<void> {
    const keys = await certificate(home);
    const server = createServer(
      { ...keys, maxHeaderSize: 212992, requestTimeout: 3600000, headersTimeout: 12000 },
      (req, res) => {
        void this.respond(req, res).catch((error) => {
          if (res.destroyed || res.headersSent) {
            res.destroy();
            return;
          }
          res.statusCode = 400;
          const message =
            error instanceof Error && /^[\u4e00-\u9fff]/.test(error.message)
              ? error.message.slice(0, 180)
              : '团队请求未完成，请检查连接或权限。';
          res.end(JSON.stringify({ error: message }));
        });
      },
    );
    server.maxConnections = 48;
    server.setTimeout(120000);
    server.on('connection', (socket) => {
      if (!isLocalPeer((socket as import('node:net').Socket).remoteAddress ?? '')) socket.destroy();
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, this.loopbackOnly ? '127.0.0.1' : '0.0.0.0', () => {
        server.off('error', reject);
        resolve();
      });
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('无法启动团队连接。');
    this.server = server;
    this.port = address.port;
    this.cert = keys.cert;
    server.unref();
  }
  private async respond(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const address = req.socket.remoteAddress ?? '';
    const id = (req.url ?? '').slice(1);
    const item = this.rooms.get(id);
    if (
      !item ||
      !item.active() ||
      req.method !== 'POST' ||
      req.headers.origin ||
      !isLocalPeer(address)
    )
      throw new Error('该影片未开启协作。');
    const token = z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(req.headers['x-team-token']);
    this.transfers.set(res, { id, actor: memberId(token) });
    res.once('close', () => this.transfers.delete(res));
    const raw = z.string().parse(req.headers['x-team-operation']);
    const input: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString());
    const name = req.headers['x-team-file'];
    const fileName =
      typeof name === 'string' ? Buffer.from(name, 'base64url').toString() : undefined;
    const result = await item.handle({ token, input, body: req, fileName, address });
    if (res.destroyed || !item.active()) {
      res.destroy();
      return;
    }
    res.setHeader('cache-control', 'no-store');
    if ('path' in result) {
      res.setHeader('content-type', 'application/octet-stream');
      res.setHeader('content-length', (await stat(result.path)).size);
      await pipeline(createReadStream(result.path), res);
    } else {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(result.json));
    }
  }
  cancel(id: string, actor?: string): void {
    for (const [response, request] of this.transfers) {
      if (request.id === id && (actor === undefined || request.actor === actor)) response.destroy();
    }
  }
  hide(id: string): void {
    this.cancel(id);
    this.rooms.delete(id);
    if (!this.rooms.size) {
      this.server?.close();
      this.server = undefined;
      this.serving = undefined;
    }
  }
  close(): void {
    clearInterval(this.timer);
    for (const response of this.transfers.keys()) response.destroy();
    this.transfers.clear();
    this.rooms.clear();
    this.socket?.close();
    this.server?.closeAllConnections();
    this.server?.close();
    this.socket = undefined;
    this.server = undefined;
    this.serving = undefined;
    this.starting = undefined;
  }
}

export async function contact(
  peer: Peer,
  token: string,
  input: unknown,
  source?: string,
  download?: { dest: string; sha256: string; size: number },
): Promise<unknown> {
  peerSchema.parse(peer);
  if (!isLocalPeer(peer.address)) throw new Error('团队主机不在当前局域网内。');
  const size = source ? (await stat(source)).size : 0;
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const req = request(
      {
        host: peer.address,
        port: peer.port,
        method: 'POST',
        path: '/' + peer.id,
        ca: peer.cert,
        servername: domain,
        agent: false,
        rejectUnauthorized: true,
        headers: {
          'x-team-token': token,
          'x-team-operation': Buffer.from(JSON.stringify(input)).toString('base64url'),
          'content-length': size,
          ...(source ? { 'x-team-file': Buffer.from(basename(source)).toString('base64url') } : {}),
        },
      },
      resolve,
    );
    req.once('error', reject);
    req.setTimeout(source || download ? 120000 : 15000, () =>
      req.destroy(new Error('团队主机连接超时。')),
    );
    if (source) void pipeline(createReadStream(source), req).catch(reject);
    else req.end();
  });
  if (response.statusCode === 200 && download) {
    if (
      response.headers['content-type'] !== 'application/octet-stream' ||
      Number(response.headers['content-length']) !== download.size
    ) {
      response.destroy();
      throw new Error('文件已更改，请刷新。');
    }
    const file = await open(download.dest, 'wx').catch((e) => {
      response.destroy();
      throw e;
    });
    try {
      const hash = createHash('sha256');
      response.on('data', (chunk) => hash.update(chunk as Buffer));
      await pipeline(response, file.createWriteStream());
      if (hash.digest('hex') !== download.sha256) throw new Error('下载校验失败，请重试。');
      return {};
    } catch (error) {
      await file.close().catch(() => {});
      await rm(download.dest, { force: true });
      throw error;
    }
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const part of response) {
    const chunk = part as Buffer;
    bytes += chunk.length;
    if (bytes > 64 * 1024 * 1024) throw new Error('影片数据过大。');
    chunks.push(chunk);
  }
  const result: unknown = JSON.parse(Buffer.concat(chunks).toString());
  if (response.statusCode !== 200)
    throw new Error(z.object({ error: z.string() }).parse(result).error);
  return result;
}
