import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GEMINI_MCP_LOCAL_PORT } from '../../shared/agent';

const { execFile, spawn, existsSync, openExternal } = vi.hoisted(() => ({
  execFile: vi.fn(), spawn: vi.fn(), existsSync: vi.fn(), openExternal: vi.fn(),
}));
vi.mock('node:child_process', () => ({ execFile, spawn }));
vi.mock('node:fs', () => ({ existsSync }));
vi.mock('electron', () => ({ shell: { openExternal } }));

import { enableTailscaleFunnel, installTailscale, parseTailscaleStatus } from './tailscale-funnel';

const hostname = 'workstation.example.ts.net';
const listener = hostname + ':443';
const login = JSON.stringify({ BackendState: 'Running', Self: { DNSName: hostname + '.' } });
const target = 'http://127.0.0.1:' + GEMINI_MCP_LOCAL_PORT;

function mockFunnelProcess() {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
  });
  spawn.mockReturnValue(child);
  return child;
}

function serveConfig({ host = listener, proxy = target, isPublic = true } = {}): string {
  return JSON.stringify({ Web: { [host]: { Handlers: { '/': { Proxy: proxy } } } }, AllowFunnel: { [host]: isPublic } });
}

describe('Tailscale Funnel detection', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    existsSync.mockReturnValue(true);
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('requires a logged-in client and an exact public HTTPS listener', () => {
    expect(parseTailscaleStatus(login, serveConfig())).toMatchObject({
      installed: true, loggedIn: true, dnsName: hostname, funnelReady: true, funnelUrl: 'https://' + hostname + '/mcp',
    });
    for (const config of [
      serveConfig({ host: hostname + ':8443' }),
      serveConfig({ proxy: target + '0' }),
      serveConfig({ isPublic: false }),
      '{}',
    ]) {
      expect(parseTailscaleStatus(login, config)).toMatchObject({ loggedIn: true, funnelReady: false });
    }
    expect(parseTailscaleStatus('{"BackendState":"NeedsLogin"}', serveConfig())).toMatchObject({
      installed: true, loggedIn: false, funnelReady: false,
    });
  });

  it.each(['stdout', 'stderr'] as const)('returns a complete consent URL from %s before the process closes', async (stream) => {
    const url = 'https://login.tailscale.com/f/funnel?token=test';
    execFile.mockImplementation((_binary, args: string[], _options, callback) => {
      callback(null, args[0] === 'status' ? login : '{}', '');
    });
    const child = mockFunnelProcess();
    const result = enableTailscaleFunnel();
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledWith(
      expect.any(String), ['funnel', '--bg', String(GEMINI_MCP_LOCAL_PORT)],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    ));
    child[stream].write('Open "https://login.tailscale.com/f/funnel?token=');
    expect(child.kill).not.toHaveBeenCalled();
    child[stream].write('test" to proceed.\n');
    await expect(result).resolves.toMatchObject({
      ok: false, needsFunnelConsent: true, enableUrl: url,
    });
    expect(child.kill).toHaveBeenCalledOnce();
    expect(execFile).toHaveBeenCalledTimes(2);
  });

  it('checks the configured listener when the command completes without requesting consent', async () => {
    let configured = false;
    execFile.mockImplementation((_binary, args: string[], _options, callback) => {
      callback(null, args[0] === 'status' ? login : configured ? serveConfig() : '{}', '');
    });
    const child = mockFunnelProcess();
    const result = enableTailscaleFunnel();
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled());
    configured = true;
    child.emit('close', 0);
    await expect(result).resolves.toMatchObject({ ok: true, funnelUrl: 'https://' + hostname + '/mcp' });
    expect(child.kill).not.toHaveBeenCalled();
  });

  it('preserves an unrelated service on port 443', async () => {
    execFile.mockImplementation((_binary, args: string[], _options, callback) => {
      callback(null, args[0] === 'status' ? login : serveConfig({ proxy: target + '0', isPublic: false }), '');
    });
    await expect(enableTailscaleFunnel()).resolves.toMatchObject({ ok: false, message: expect.stringContaining('443') });
    expect(spawn).not.toHaveBeenCalled();
  });

  it.runIf(process.platform === 'win32')('finds the WindowsApps alias and launches winget in a visible PowerShell window', async () => {
    const localAppData = 'C:\\Users\\Test User\\AppData\\Local';
    const winget = join(localAppData, 'Microsoft', 'WindowsApps', 'winget.exe');
    vi.stubEnv('LOCALAPPDATA', localAppData);
    vi.stubEnv('PATH', 'C:\\Windows\\System32');
    vi.stubEnv('SystemRoot', 'C:\\Windows');
    existsSync.mockImplementation((path: string) => path === winget);
    execFile.mockImplementation((_binary, _args, _options, callback) => callback(null, '', ''));

    await expect(installTailscale()).resolves.toMatchObject({ launched: true, method: 'winget' });
    expect(execFile).toHaveBeenCalledWith(
      join('C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      expect.any(Array), expect.objectContaining({ env: expect.objectContaining({ HARRYBOT_TAILSCALE_WINGET: winget }) }),
      expect.any(Function),
    );
    const script = execFile.mock.calls[0]?.[1].at(-1) as string;
    expect(script).toContain('-WindowStyle Normal');
    expect(script).toContain('-NoExit');
    const encoded = /-EncodedCommand ([A-Za-z0-9+/=]+)/u.exec(script)?.[1] ?? '';
    expect(Buffer.from(encoded, 'base64').toString('utf16le')).toContain('install -e --id Tailscale.Tailscale');
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('opens the official download page when winget is unavailable', async () => {
    existsSync.mockReturnValue(false);
    await expect(installTailscale()).resolves.toMatchObject({ launched: true, method: 'browser' });
    expect(execFile).not.toHaveBeenCalled();
    expect(openExternal).toHaveBeenCalledWith(process.platform === 'win32'
      ? 'https://tailscale.com/download/windows' : 'https://tailscale.com/download');
  });
});
