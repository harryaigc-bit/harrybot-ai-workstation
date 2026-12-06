import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { shell } from 'electron';
import { GEMINI_MCP_LOCAL_PORT, type TailscaleEnvStatus, type TailscaleFunnelResult } from '../../shared/agent';

type CommandOutput = { ok: boolean; stdout: string; stderr: string };
function command(binary: string, args: string[], timeout = 2_500, env?: NodeJS.ProcessEnv): Promise<CommandOutput> {
  return new Promise((resolve) => execFile(binary, args, { windowsHide: true, timeout, maxBuffer: 1024 * 1024, env },
    (error, stdout, stderr) => resolve({ ok: !error, stdout, stderr })));
}

const windows = process.platform === 'win32';
const programFiles = process.env['ProgramFiles'] ?? 'C:/Program Files';
const tailscaleDir = join(programFiles, 'Tailscale');
const proxy = 'http://127.0.0.1:' + GEMINI_MCP_LOCAL_PORT;
const dnsPattern = /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/iu;

function findOnPath(name: string, first: readonly string[] = []): string | undefined {
  const dirs = [...first, ...(process.env['PATH'] ?? process.env['Path'] ?? '').split(delimiter)];
  return dirs.filter(isAbsolute).map((dir) => join(dir, name)).find(existsSync);
}

const findTailscale = () => findOnPath(windows ? 'tailscale.exe' : 'tailscale', windows ? [tailscaleDir] : []);

function record(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
}

function readJson(output: string): Record<string, unknown> {
  try { return record(JSON.parse(output)); } catch { return {}; }
}

export function parseTailscaleStatus(statusJson: string, funnelJson: string): TailscaleEnvStatus {
  const status = readJson(statusJson);
  const rawName = record(status['Self'])['DNSName'];
  const dnsName = typeof rawName === 'string' ? rawName.replace(/\.$/u, '').toLowerCase() : '';
  const loggedIn = status['BackendState'] === 'Running' && dnsPattern.test(dnsName);
  const config = readJson(funnelJson);
  const host = dnsName + ':443';
  const handlers = record(record(record(config['Web'])[host])['Handlers']);
  const target = record(handlers['/'])['Proxy'];
  const funnelReady = loggedIn && record(config['AllowFunnel'])[host] === true &&
    (target === proxy || target === proxy + '/');
  return {
    installed: true, loggedIn, funnelReady,
    ...(loggedIn ? { dnsName } : {}),
    ...(funnelReady ? { funnelUrl: 'https://' + dnsName + '/mcp' } : {}),
    detail: !loggedIn ? '请登录 Tailscale。' : funnelReady ? 'HTTPS 通道已就绪。' : '等待开启 HTTPS 通道。',
  };
}

function funnelConsentUrl(output: string, complete: boolean): string | undefined {
  const match = /https:\/\/login\.tailscale\.com\/f\/funnel[^\s"'<>]*/u.exec(output);
  if (match && (complete || match.index + match[0].length < output.length)) return match[0];
  return undefined;
}

function runFunnel(binary: string): Promise<{ ok: boolean; enableUrl?: string }> {
  return new Promise((resolve) => {
    const child = spawn(binary, ['funnel', '--bg', String(GEMINI_MCP_LOCAL_PORT)], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let finished = false;
    function finish(result: { ok: boolean; enableUrl?: string }, terminate = false): void {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (terminate) child.kill();
      resolve(result);
    }
    const timer = setTimeout(() => finish({ ok: false }, true), 15_000);
    child.once('error', () => finish({ ok: false }));
    child.once('close', (code) => finish({ ok: code === 0 }));

    for (const stream of [child.stdout, child.stderr]) {
      let tail = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        const output = tail + chunk;
        // Streams can split the URL at any byte. Wait for its delimiter.
        const enableUrl = funnelConsentUrl(output, false);
        if (enableUrl) finish({ ok: false, enableUrl }, true);
        tail = output.slice(-16_384);
      });
      stream.once('end', () => {
        const enableUrl = funnelConsentUrl(tail, true);
        if (enableUrl) finish({ ok: false, enableUrl }, true);
      });
    }
  });
}

async function probe(binary = findTailscale()): Promise<{ status: TailscaleEnvStatus; funnel?: CommandOutput }> {
  if (!binary) return { status: { installed: false, loggedIn: false, funnelReady: false, detail: '请先安装 Tailscale。' } };
  const [login, funnel] = await Promise.all([
    command(binary, ['status', '--json']),
    command(binary, ['funnel', 'status', '--json']),
  ]);
  return { status: parseTailscaleStatus(login.stdout, funnel.stdout), funnel };
}

export async function detectTailscale(): Promise<TailscaleEnvStatus> {
  return (await probe()).status;
}

export async function enableTailscaleFunnel(): Promise<TailscaleFunnelResult & { environment: TailscaleEnvStatus }> {
  const binary = findTailscale();
  const before = await probe(binary);
  const status = before.status;
  if (!binary || !status.loggedIn) return { ok: false, message: status.detail ?? '请先登录 Tailscale。', environment: status };
  if (status.funnelUrl) return { ok: true, funnelUrl: status.funnelUrl, message: 'HTTPS 通道已就绪。', environment: status };
  if (!before.funnel?.ok) return { ok: false, message: '无法读取 Tailscale 通道设置。请重新检测或在高级设置中配置。', environment: status };
  const config = readJson(before.funnel.stdout);
  const host = status.dnsName + ':443';
  const handlers = record(record(record(config['Web'])[host])['Handlers']);
  const rootTarget = record(handlers['/'])['Proxy'];
  // Enabling Funnel makes all routes on this HTTPS listener public.
  if (Object.keys(handlers).some((mount) => mount !== '/') ||
      (Object.hasOwn(handlers, '/') && rootTarget !== proxy && rootTarget !== proxy + '/') ||
      (Object.hasOwn(record(config['TCP']), '443') && !Object.hasOwn(handlers, '/'))) {
    return { ok: false, message: '443 端口已有其他 Tailscale 服务。请在高级设置中配置专用 HTTPS 地址。', environment: status };
  }
  const result = await runFunnel(binary);
  if (result.enableUrl) return {
    ok: false, needsFunnelConsent: true, enableUrl: result.enableUrl,
    message: '请在 Tailscale 网页开启 Funnel 权限，再返回重试。', environment: status,
  };
  const after = (await probe(binary)).status;
  if (after.funnelUrl) return { ok: true, funnelUrl: after.funnelUrl, message: 'HTTPS 通道已就绪。', environment: after };
  return {
    ok: false, environment: after,
    message: result.ok ? 'HTTPS 通道尚未就绪，请重新检测。' : '未能开启 HTTPS 通道，请检查 Tailscale 权限后重试。',
  };
}

function launch(binary: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(binary, args, { detached: true, stdio: 'ignore' });
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}

export async function installTailscale() {
  const localAppData = process.env['LOCALAPPDATA'];
  const appAliases = localAppData ? [join(localAppData, 'Microsoft', 'WindowsApps')] : [];
  const winget = windows ? findOnPath('winget.exe', appAliases) : undefined;
  if (winget) {
    const install = Buffer.from(
      '& $env:HARRYBOT_TAILSCALE_WINGET install -e --id Tailscale.Tailscale --accept-source-agreements --accept-package-agreements',
      'utf16le',
    ).toString('base64');
    // The launcher has no console. Start-Process gives the installer its own visible window and standard streams.
    const script = "Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -WindowStyle Normal -ErrorAction Stop " +
      "-ArgumentList '-NoLogo -NoProfile -NoExit -EncodedCommand " + install + "'";
    const powershell = join(process.env['SystemRoot'] ?? 'C:/Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const result = await command(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], 10_000, {
      ...process.env, HARRYBOT_TAILSCALE_WINGET: winget,
    });
    if (result.ok) return { launched: true, method: 'winget' as const, message: '已打开 PowerShell 安装窗口，完成后请重新检测。' };
  }
  await shell.openExternal(windows ? 'https://tailscale.com/download/windows' : 'https://tailscale.com/download');
  return { launched: true, method: 'browser' as const, message: '已打开官方下载页，安装后请重新检测。' };
}

export async function loginTailscale() {
  const binary = findTailscale();
  if (!binary) return { launched: false, message: '请先安装 Tailscale。' };
  const tray = windows ? join(dirname(binary), 'tailscale-ipn.exe') : undefined;
  if (tray && existsSync(tray) && await launch(tray, []))
    return { launched: true, message: '请在 Tailscale 托盘菜单中登录，完成后重新检测。' };
  if (process.platform === 'darwin' && await launch('/usr/bin/open', ['-a', 'Tailscale']))
    return { launched: true, message: '已打开 Tailscale，请完成登录后重新检测。' };
  const result = await command(binary, ['up'], 10_000);
  const loginUrl = /https:\/\/login\.tailscale\.com\/a\/[a-zA-Z0-9_-]+/u.exec(result.stdout + '\n' + result.stderr)?.[0];
  if (loginUrl) await shell.openExternal(loginUrl);
  return {
    launched: Boolean(loginUrl || result.ok),
    message: loginUrl ? '请在浏览器完成登录，再返回重新检测。' :
      result.ok ? '请重新检测登录状态。' : '请打开 Tailscale 完成登录，再返回重新检测。',
  };
}
