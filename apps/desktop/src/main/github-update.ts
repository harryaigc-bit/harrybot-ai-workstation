import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open, rm } from 'node:fs/promises';
import { isIP } from 'node:net';
import type { AppUpdateRelease } from '../shared/app-update';

// The repository ID keeps update checks working across repository renames.
const API = 'https://api.github.com/repositories/1476678174';
const RELEASE_PAGE = 'https://github.com/harryaigc-bit/harrybot-ai-workstation/releases/tag/';
const CDN_HOSTS = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
]);
const MAX_INSTALLER_BYTES = 2 * 1024 * 1024 * 1024 - 1;
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/u;

export interface GitHubInstaller extends AppUpdateRelease {
  assetId: number;
  assetName: string;
  sha256: string;
  publiclyReadable: boolean;
  releaseMirror?: string;
}

export interface LinuxUpdateRelease extends AppUpdateRelease {
  releaseUrl: string;
}

export class UpdateError extends Error {}
export class GitHubAccessError extends UpdateError {}

function headers(token: string | null, accept = 'application/vnd.github+json'): HeadersInit {
  return {
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

export function normalizeMirror(value: string): string {
  try {
    const url = new URL(value);
    if (
      value.length > 1024 ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.port ||
      !url.hostname.includes('.') ||
      isIP(url.hostname)
    )
      throw new Error();
    url.pathname = url.pathname.replace(/\/+$/u, '') + '/';
    return url.href;
  } catch {
    throw new UpdateError('请输入公开镜像的 HTTPS 下载目录，地址中无需附加参数。');
  }
}

function explainStatus(status: number): never {
  if (status === 401) throw new GitHubAccessError('GitHub 授权已失效，请重新授权。');
  if (status === 403 || status === 404)
    throw new GitHubAccessError('检查私有仓库更新需要 GitHub 只读授权。');
  if (status === 429) throw new UpdateError('GitHub 请求过于频繁，请稍后再试。');
  throw new UpdateError('GitHub 暂时无法提供更新，请稍后再试。');
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!VERSION.test(candidate) || !VERSION.test(current)) return false;
  const parts = candidate.split('.').map(Number);
  const installed = current.split('.').map(Number);
  for (const [index, part] of parts.entries()) {
    const installedPart = installed[index];
    if (installedPart === undefined || part === installedPart) continue;
    return part > installedPart;
  }
  return false;
}

export async function getLatestInstaller(
  token: string | null,
  current: string,
  request: typeof fetch = fetch,
): Promise<GitHubInstaller | null> {
  const signal = AbortSignal.timeout(15_000);
  const latest = (authorization: string | null): Promise<Response> =>
    request(API + '/releases/latest', {
      headers: headers(authorization),
      redirect: 'error',
      signal,
    });
  let response = await latest(null);
  const publiclyReadable = response.ok;
  if (!publiclyReadable && token && [401, 403, 404, 429].includes(response.status)) {
    void response.body?.cancel().catch(() => undefined);
    response = await latest(token);
  }
  if (!response.ok) explainStatus(response.status);
  const release = record(await response.json());
  const tag = release?.['tag_name'];
  if (
    typeof tag !== 'string' ||
    !tag.startsWith('v') ||
    !VERSION.test(tag.slice(1)) ||
    release?.['draft'] !== false ||
    release['prerelease'] !== false
  )
    throw new UpdateError('GitHub 的最新发布格式无效。');

  const version = tag.slice(1);
  if (!isNewerVersion(version, current)) return null;
  const assets = Array.isArray(release['assets']) ? release['assets'].map(record) : [];
  const preferredName = installerName(version);
  const preferred = assets.filter((item) => item?.['name'] === preferredName);
  const assetName = preferred.length
    ? preferredName
    : 'Hairuibo-AI-Workstation-Setup-' + version + '.exe';
  const matches = preferred.length
    ? preferred
    : assets.filter((item) => item?.['name'] === assetName);
  const asset = matches.length === 1 ? matches[0] : null;
  const id = asset?.['id'];
  const bytes = asset?.['size'];
  const digest = asset?.['digest'];
  if (
    asset?.['state'] !== 'uploaded' ||
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    typeof bytes !== 'number' ||
    !Number.isSafeInteger(bytes) ||
    bytes <= 0 ||
    bytes > MAX_INSTALLER_BYTES ||
    typeof digest !== 'string' ||
    !/^sha256:[0-9a-f]{64}$/u.test(digest)
  )
    throw new UpdateError('最新版缺少带 SHA-256 校验的 Windows 安装包。');

  const body = release['body'];
  const mirrorMarker =
    publiclyReadable && typeof body === 'string'
      ? /(?:^|\n)<!-- hairuibo-update-mirror: (https:\/\/[^\s<>]+) -->/u.exec(body)?.[1]
      : undefined;
  let releaseMirror: string | undefined;
  if (mirrorMarker) {
    try {
      releaseMirror = normalizeMirror(mirrorMarker);
    } catch {
      // Malformed mirror metadata leaves the official download route available.
    }
  }
  return {
    version,
    notes: typeof body === 'string' ? body.trim().slice(0, 4000) : '',
    bytes,
    assetId: id,
    assetName,
    sha256: digest.slice('sha256:'.length),
    publiclyReadable,
    ...(releaseMirror ? { releaseMirror } : {}),
  };
}

export async function getLatestLinuxRelease(
  token: string | null,
  current: string,
  request: typeof fetch = fetch,
): Promise<LinuxUpdateRelease | null> {
  const signal = AbortSignal.timeout(15_000);
  let authorization: string | null = null;

  for (let page = 1; page <= 100; page += 1) {
    const url = API + '/releases?per_page=100&page=' + page;
    let response = await request(url, {
      headers: headers(authorization),
      redirect: 'error',
      signal,
    });
    if (page === 1) {
      if (!response.ok && token && [401, 403, 404, 429].includes(response.status)) {
        void response.body?.cancel().catch(() => undefined);
        authorization = token;
        response = await request(url, {
          headers: headers(authorization),
          redirect: 'error',
          signal,
        });
      }
    }
    if (!response.ok) explainStatus(response.status);

    const releases: unknown = await response.json();
    if (!Array.isArray(releases)) throw new UpdateError('GitHub 的 Linux 发布列表格式无效。');
    let candidate: { version: string; release: Record<string, unknown> } | null = null;
    for (const raw of releases) {
      const release = record(raw);
      const tag = release?.['tag_name'];
      const match =
        typeof tag === 'string'
          ? /^v((?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5}))-linux$/u.exec(tag)
          : null;
      const version = match?.[1];
      if (!release || !version || release['draft'] !== false || release['prerelease'] !== true)
        continue;
      if (!candidate || isNewerVersion(version, candidate.version))
        candidate = { version, release };
    }

    if (candidate) {
      const { version, release } = candidate;
      if (!isNewerVersion(version, current)) return null;
      const prefix = 'Harrybot-AI-Workstation-' + version + '-x64.';
      const assets = Array.isArray(release['assets']) ? release['assets'].map(record) : [];
      const asset =
        assets.find((item) => item?.['name'] === prefix + 'AppImage') ??
        assets.find((item) => item?.['name'] === prefix + 'deb');
      const bytes = asset?.['size'];
      if (
        asset?.['state'] !== 'uploaded' ||
        typeof bytes !== 'number' ||
        !Number.isSafeInteger(bytes) ||
        bytes <= 0 ||
        bytes > MAX_INSTALLER_BYTES
      )
        throw new UpdateError('Linux 最新发布缺少有效的 x64 AppImage 或 deb 安装包。');
      const body = release['body'];
      const tag = release['tag_name'];
      return {
        version,
        notes: typeof body === 'string' ? body.trim().slice(0, 4000) : '',
        bytes,
        releaseUrl: RELEASE_PAGE + encodeURIComponent(String(tag)),
      };
    }

    if (releases.length < 100) return null;
  }

  throw new UpdateError('GitHub 的 Linux 发布列表超出检查范围。');
}

export function installerName(version: string): string {
  return 'Harrybot-AI-Workstation-Setup-' + version + '.exe';
}

export async function downloadInstaller(
  token: string | null,
  release: GitHubInstaller,
  destination: string,
  progress: (bytes: number) => void,
  request: typeof fetch = fetch,
  mirror: string | null = null,
): Promise<void> {
  if (mirror && release.publiclyReadable) {
    try {
      // Only public filenames are sent to the mirror. The digest always comes from GitHub.
      const url = new URL(release.assetName, normalizeMirror(mirror));
      const response = await request(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(180_000),
      });
      await writeInstaller(response, release, destination, progress);
      return;
    } catch {
      progress(0);
    }
  }

  const signal = AbortSignal.timeout(20 * 60_000);
  let response = await request(API + '/releases/assets/' + release.assetId, {
    headers: headers(release.publiclyReadable ? null : token, 'application/octet-stream'),
    redirect: 'manual',
    signal,
  });
  if (response.status === 302) {
    const location = response.headers.get('location');
    const url = location ? new URL(location) : null;
    if (
      !url ||
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      url.password ||
      !CDN_HOSTS.has(url.hostname)
    )
      throw new UpdateError('GitHub 安装包的下载地址无法验证。');
    response = await request(url, { redirect: 'error', signal });
  }
  await writeInstaller(response, release, destination, progress);
}

async function writeInstaller(
  response: Response,
  release: GitHubInstaller,
  destination: string,
  progress: (bytes: number) => void,
): Promise<void> {
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    explainStatus(response.status);
  }
  if (response.status !== 200 || !response.body)
    throw new UpdateError('下载源没有返回完整安装包。');
  const reader = response.body.getReader();
  const hash = createHash('sha256');
  let bytes = 0;
  let complete = false;
  try {
    const file = await open(destination, 'wx', 0o600);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > release.bytes) throw new UpdateError('安装包大小与发布记录不一致。');
        await file.writeFile(value);
        hash.update(value);
        progress(bytes);
      }
      if (bytes !== release.bytes || hash.digest('hex') !== release.sha256)
        throw new UpdateError('安装包校验失败，请重新下载。');
    } finally {
      await file.close();
    }
    complete = true;
  } finally {
    void reader.cancel().catch(() => undefined);
    if (!complete) await rm(destination, { force: true }).catch(() => undefined);
  }
}

export async function verifyInstaller(path: string, release: GitHubInstaller): Promise<void> {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size !== release.bytes)
    throw new UpdateError('安装包已变更，请重新下载。');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  if (hash.digest('hex') !== release.sha256) throw new UpdateError('安装包已变更，请重新下载。');
}
