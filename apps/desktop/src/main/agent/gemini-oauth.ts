import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { GEMINI_ACCESS_TOKEN_LIMIT, GEMINI_GRANT_LIMIT, GEMINI_REDIRECT_LIMIT, type AgentPrincipal, type GeminiGrant } from './settings';
const scope = 'harrybot:creative';
const secret = (size = 32) => randomBytes(size).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('base64url');
const validProof = /^[A-Za-z0-9_-]{43}$/u;
const validVerifier = /^[A-Za-z0-9._~-]{43,128}$/u;
const resourceMetadata = '/.well-known/oauth-protected-resource/mcp';
const googleCallbacks = new Set([
  'oauth-redirect.googleusercontent.com',
  'oauth-redirect-sandbox.googleusercontent.com',
  'oauth-redirect-test.googleusercontent.com',
]);
function googleRedirect(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && googleCallbacks.has(url.hostname) && !url.username && !url.password &&
      !url.port && !url.hash && /^\/[ra]\/[^/]/u.test(url.pathname);
  } catch {
    return false;
  }
}
export function geminiHttpsOrigin(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      (url.pathname !== '/' && url.pathname !== '/mcp') ||
      !/\.(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/iu.test(url.hostname))
    throw new Error('请输入 HTTPS 域名或以 /mcp 结尾的地址。');
  return url.origin;
}
function json(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));
}
async function readBody(req: IncomingMessage, contentType: string): Promise<string> {
  if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== contentType)
    throw new Error('content type');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 16 * 1024) throw new Error('body limit');
    chunks.push(chunk);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}
interface Timed { expires: number }
interface Pending extends Timed { clientId: string; redirect: string; redirects?: string[]; challenge: string; state: string }
interface Approval extends Pending { approved?: boolean; callback?: string; callbackExpires?: number }
interface AuthorizationCode extends Pending { approvalId: string }
function put<T extends Timed>(items: Map<string, T>, key: string, item: T): boolean {
  for (const [id, value] of items) if (value.expires <= Date.now()) items.delete(id);
  if (items.size >= 64) return false;
  items.set(key, item);
  return true;
}
function get<T extends Timed>(items: Map<string, T>, key: string): T | undefined {
  const item = items.get(key);
  if (item && item.expires > Date.now()) return item;
  items.delete(key);
  return undefined;
}
export function createGeminiOAuth(origin: string, principal: AgentPrincipal, storage?: {
  previous?: GeminiGrant[];
  save(grants: GeminiGrant[]): void;
  onChanged?(): void;
  onApprovalRequested?(): void;
}) {
  const resource = origin + '/mcp';
  const clients = new Map<string, { redirects: string[]; expires: number }>();
  const pending = new Map<string, Approval>();
  const codes = new Map<string, AuthorizationCode>();
  let grants = storage?.previous ?? [];
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  const registeredRedirects = (clientId: string) => get(clients, clientId)?.redirects ??
    grants.find((grant) => grant.clientId === clientId && grant.refreshExpires > Date.now())?.redirects;
  function scheduleExpiry(): void {
    if (expiryTimer) {
      clearTimeout(expiryTimer);
      expiryTimer = undefined;
    }
    const now = Date.now();
    let earliest = Number.POSITIVE_INFINITY;
    for (const [id, item] of pending) {
      if (item.expires <= now) pending.delete(id);
      else if (item.expires < earliest) earliest = item.expires;
    }
    if (!Number.isFinite(earliest)) return;
    expiryTimer = setTimeout(() => {
      expiryTimer = undefined;
      const before = pending.size;
      for (const [id, item] of pending) {
        if (item.expires <= Date.now()) pending.delete(id);
      }
      if (pending.size !== before) storage?.onChanged?.();
      scheduleExpiry();
    }, Math.max(250, Math.min(earliest - now + 50, 60_000)));
    expiryTimer.unref();
  }
  function dispose(): void {
    if (expiryTimer) {
      clearTimeout(expiryTimer);
      expiryTimer = undefined;
    }
  }
  function authorizationStatus() {
    return {
      linked: grants.some((grant) => grant.refreshExpires > Date.now()),
      waitingForToken: [...pending.values()].some((item) => item.approved && item.expires > Date.now()),
      approvals: [...pending.entries()].filter(([, item]) => !item.approved && item.expires > Date.now())
        .map(([id, item]) => ({ id, expiresAt: item.expires })),
    };
  }
  function approve(id: string): boolean {
    const item = get(pending, id);
    if (!item || item.approved || !(item.redirects ?? registeredRedirects(item.clientId))) return false;
    item.approved = true;
    scheduleExpiry();
    return true;
  }
  function approvalPage(res: ServerResponse, id: string): void {
    const url = '/authorize/continue?id=' + id;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
    }).end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="2;url=${url}">
<title>哈睿波特 AI 工作站 · 连接 Gemini</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f2f4f7;color:#222b39;font:16px/1.65 system-ui,sans-serif}
main{box-sizing:border-box;width:min(30rem,calc(100% - 2rem));padding:2rem;background:white;border:1px solid #d8dee8;border-radius:1rem}
h1{font-size:1.25rem;margin:0}code{display:block;margin:1rem 0;padding:.6rem;background:#edf4ff;border-radius:.5rem;color:#173c80;text-align:center;font:bold 2rem monospace;letter-spacing:.18em}
a{display:inline-block;padding:.5rem .9rem;background:#173c80;color:white;border-radius:.45rem;text-decoration:none}
</style>
<main><h1>哈睿波特 AI 工作站 · 连接 Gemini</h1><p>请核对工作站授权弹窗中的编号。</p>
<code>${id.slice(-6)}</code><p>在工作站点击「确认允许连接」，保持此标签页打开即可自动返回 Gemini。</p>
<a href="${url}">已确认，继续</a></main></html>`);
  }
  function authenticate(token: string): AgentPrincipal | null {
    const candidate = Buffer.from(hash(token));
    const now = Date.now();
    const matches = (expected: string, expires: number) =>
      expires > now && timingSafeEqual(candidate, Buffer.from(expected));
    return grants.some((grant) => grant.refreshExpires > now && (
      matches(grant.accessHash, grant.accessExpires) ||
      grant.earlierAccess?.some((access) => matches(access.hash, access.expires))
    )) ? principal : null;
  }
  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname;
    if (path === '/mcp') return false;
    const query = url.searchParams;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method === 'GET' && [resourceMetadata, '/.well-known/oauth-protected-resource'].includes(path)) {
      json(res, 200, { resource, authorization_servers: [origin], scopes_supported: [scope], bearer_methods_supported: ['header'] });
      return true;
    }
    if (req.method === 'GET' && path === '/.well-known/oauth-authorization-server') {
      json(res, 200, {
        issuer: origin, authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/token',
        registration_endpoint: origin + '/register', scopes_supported: [scope],
        response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      });
      return true;
    }
    try {
      if (req.method === 'POST' && path === '/register') {
        const request = JSON.parse(await readBody(req, 'application/json')) as Record<string, unknown>;
        const redirects: unknown = request?.['redirect_uris'];
        if (!Array.isArray(redirects) || redirects.length < 1 || redirects.length > GEMINI_REDIRECT_LIMIT ||
            !redirects.every(googleRedirect))
          throw new Error('invalid_redirect_uri');
        if (request['token_endpoint_auth_method'] !== undefined && request['token_endpoint_auth_method'] !== 'none')
          throw new Error('invalid_client_metadata');
        const clientId = secret();
        if (!put(clients, clientId, { redirects, expires: Date.now() + 10 * 60_000 })) {
          json(res, 429, { error: 'temporarily_unavailable' });
          return true;
        }
        json(res, 201, {
          client_id: clientId, redirect_uris: redirects, token_endpoint_auth_method: 'none',
          grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
        });
        return true;
      }
      if (req.method === 'GET' && path === '/authorize') {
        const clientId = query.get('client_id') ?? '';
        const redirect = query.get('redirect_uri') ?? '';
        const challenge = query.get('code_challenge') ?? '';
        const state = query.get('state') ?? '';
        const requestedScope = query.get('scope');
        const redirects = registeredRedirects(clientId);
        if (!redirects?.includes(redirect) || !googleRedirect(redirect) || !state || state.length > 2048 ||
            query.get('response_type') !== 'code' || query.get('code_challenge_method') !== 'S256' ||
            !validProof.test(challenge) || (query.has('resource') && query.get('resource') !== resource) ||
            (requestedScope && requestedScope !== scope)) throw new Error('invalid_request');
        const clientEntry = get(clients, clientId);
        if (clientEntry) clientEntry.expires = Math.max(clientEntry.expires, Date.now() + 10 * 60_000);
        const existing = [...pending.entries()].find(([, item]) => item.expires > Date.now() &&
          item.clientId === clientId && item.redirect === redirect && item.challenge === challenge && item.state === state);
        if (existing) {
          approvalPage(res, existing[0]);
          return true;
        }
        const id = secret();
        if (!put(pending, id, { clientId, redirect, redirects: [...redirects], challenge, state, expires: Date.now() + 5 * 60_000 })) {
          json(res, 429, { error: 'temporarily_unavailable' });
          return true;
        }
        scheduleExpiry();
        approvalPage(res, id);
        storage?.onChanged?.();
        storage?.onApprovalRequested?.();
        return true;
      }
      if (req.method === 'GET' && path === '/authorize/continue') {
        const id = query.get('id') ?? '';
        const previouslyKnown = pending.has(id);
        const approval = get(pending, id);
        if (!approval || !(approval.redirects ?? registeredRedirects(approval.clientId))) {
          res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8' }).end('授权请求已过期，请在 Gemini 重新发起连接。');
          if (previouslyKnown) {
            scheduleExpiry();
            storage?.onChanged?.();
          }
          return true;
        }
        if (!approval.approved) {
          approvalPage(res, id);
          return true;
        }
        if (!approval.callback || !approval.callbackExpires || approval.callbackExpires <= Date.now()) {
          const code = secret();
          const codeExpires = Date.now() + 2 * 60_000;
          if (!put(codes, hash(code), { ...approval, approvalId: id, expires: codeExpires })) {
            json(res, 429, { error: 'temporarily_unavailable' });
            return true;
          }
          const redirect = new URL(approval.redirect);
          redirect.searchParams.set('code', code);
          redirect.searchParams.set('state', approval.state);
          approval.callback = redirect.href;
          approval.callbackExpires = codeExpires;
        }
        res.writeHead(303, { Location: approval.callback }).end();
        return true;
      }
      if (req.method === 'POST' && path === '/token') {
        const form = new URLSearchParams(await readBody(req, 'application/x-www-form-urlencoded'));
        const clientId = form.get('client_id') ?? '';
        const grantType = form.get('grant_type');
        const now = Date.now();
        const activeGrants = grants.filter((grant) => grant.refreshExpires > now);
        let replacedGrant: GeminiGrant | undefined;
        let redeemedCode: { key: string; approvalId: string } | undefined;
        let refreshToken: string;
        let savedRedirects: string[] | undefined;
        if (form.has('resource') && form.get('resource') !== resource) throw new Error('invalid_target');
        if (grantType === 'authorization_code') {
          const code = hash(form.get('code') ?? '');
          const grant = get(codes, code);
          if (!grant && !registeredRedirects(clientId)) throw new Error('invalid_client');
          const verifier = form.get('code_verifier') ?? '';
          if (!grant || grant.clientId !== clientId || grant.redirect !== form.get('redirect_uri') ||
              !validVerifier.test(verifier) || hash(verifier) !== grant.challenge)
            throw new Error('invalid_grant');
          if (activeGrants.length >= GEMINI_GRANT_LIMIT) {
            json(res, 429, { error: 'temporarily_unavailable' });
            return true;
          }
          redeemedCode = { key: code, approvalId: grant.approvalId };
          savedRedirects = grant.redirects ?? registeredRedirects(clientId);
          refreshToken = secret();
        } else if (grantType === 'refresh_token') {
          refreshToken = form.get('refresh_token') ?? '';
          const clientGrants = activeGrants.filter((grant) => grant.clientId === clientId);
          if (!clientGrants.length) throw new Error('invalid_client');
          const candidate = Buffer.from(hash(refreshToken));
          replacedGrant = clientGrants.find((grant) =>
            timingSafeEqual(candidate, Buffer.from(grant.refreshHash)));
          if (!replacedGrant) throw new Error('invalid_grant');
          savedRedirects = replacedGrant.redirects ?? registeredRedirects(clientId);
          refreshToken = secret();
        } else {
          throw new Error('unsupported_grant_type');
        }
        const accessToken = secret();
        const expiresIn = 3600;
        const earlierAccess = replacedGrant ? [
          { hash: replacedGrant.accessHash, expires: replacedGrant.accessExpires },
          ...(replacedGrant.earlierAccess ?? []),
        ].filter((access) => access.expires > now).slice(0, GEMINI_ACCESS_TOKEN_LIMIT - 1) : [];
        const next: GeminiGrant = { clientId, ...(savedRedirects ? { redirects: savedRedirects } : {}), accessHash: hash(accessToken),
          ...(earlierAccess.length ? { earlierAccess } : {}),
          accessExpires: now + expiresIn * 1_000, refreshHash: hash(refreshToken), refreshExpires: now + 30 * 24 * 3600_000 };
        const nextGrants = [...activeGrants.filter((grant) => grant !== replacedGrant), next];
        storage?.save(nextGrants);
        grants = nextGrants;
        if (redeemedCode) {
          codes.delete(redeemedCode.key);
          pending.delete(redeemedCode.approvalId);
          scheduleExpiry();
          storage?.onChanged?.();
        }
        res.setHeader('Cache-Control', 'no-store');
        json(res, 200, { access_token: accessToken, refresh_token: refreshToken, token_type: 'Bearer', expires_in: expiresIn, scope });
        return true;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const known = ['invalid_redirect_uri', 'invalid_client_metadata', 'invalid_client', 'invalid_grant', 'invalid_target', 'unsupported_grant_type'];
      json(res, 400, { error: known.includes(message) ? message : 'invalid_request' });
      return true;
    }
    res.writeHead(404).end();
    return true;
  }
  return { origin, address: resource, authenticate, handle, approve, authorizationStatus, dispose,
    challenge: 'Bearer realm="Harrybot", resource_metadata="' + origin + resourceMetadata + '"' };
}
