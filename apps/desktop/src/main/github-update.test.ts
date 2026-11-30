import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  downloadInstaller,
  getLatestLinuxRelease,
  getLatestInstaller,
  isNewerVersion,
  verifyInstaller,
} from './github-update';
import type { GitHubInstaller } from './github-update';

const token = 'example_read_only_update_token';
const bytes = Buffer.from('fixture installer');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const target = {
  version: '0.1.102',
  bytes: bytes.length,
  notes: 'Changes',
  assetId: 17,
  assetName: 'Harrybot-AI-Workstation-Setup-0.1.102.exe',
  sha256,
  publiclyReadable: false,
};
const cleanups: string[] = [];

const primaryAsset = {
  id: target.assetId,
  name: target.assetName,
  state: 'uploaded',
  size: bytes.length,
  digest: 'sha256:' + sha256,
};
const legacyAsset = {
  ...primaryAsset,
  id: 18,
  name: 'Hairuibo-AI-Workstation-Setup-0.1.102.exe',
};

function release(
  asset = primaryAsset,
  body = 'Changes',
  additionalAssets: (typeof primaryAsset)[] = [],
): Response {
  return Response.json({
    tag_name: 'v0.1.102',
    draft: false,
    prerelease: false,
    assets: [asset, ...additionalAssets],
    body,
  });
}

async function fixture(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'hairuibo-update-test-'));
  cleanups.push(directory);
  return join(directory, 'fixture.exe');
}

afterEach(async () => {
  for (const directory of cleanups.splice(0)) await rm(directory, { recursive: true, force: true });
});

it('compares numeric stable versions and skips an installed or older release', async () => {
  expect(isNewerVersion('0.1.100', '0.1.99')).toBe(true);
  expect(isNewerVersion('0.1.99', '0.1.100')).toBe(false);
  expect(isNewerVersion('0.1.103-beta', '0.1.102')).toBe(false);
  await expect(
    getLatestInstaller(token, '0.1.102', vi.fn().mockResolvedValue(release())),
  ).resolves.toBeNull();
  await expect(
    getLatestInstaller(token, '0.1.101', vi.fn().mockResolvedValue(release())),
  ).resolves.toEqual({ ...target, publiclyReadable: true });
});

it('selects only a newer Linux x64 prerelease, never a newer Windows or macOS release', async () => {
  const linuxVersion = '0.1.117';
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json([
      {
        tag_name: 'v9.9.9',
        draft: false,
        prerelease: false,
        assets: [primaryAsset],
        body: 'Windows release',
      },
      {
        tag_name: 'v9.9.8-macos',
        draft: false,
        prerelease: true,
        assets: [primaryAsset],
        body: 'macOS release',
      },
      {
        tag_name: 'v' + linuxVersion + '-linux',
        draft: false,
        prerelease: true,
        assets: [
          {
            id: 119,
            name: 'Harrybot-AI-Workstation-' + linuxVersion + '-x64.AppImage',
            state: 'uploaded',
            size: 512,
          },
          {
            id: 120,
            name: 'Harrybot-AI-Workstation-' + linuxVersion + '-x64.deb',
            state: 'uploaded',
            size: 640,
          },
        ],
        body: 'Linux improvements',
      },
    ]),
  );
  await expect(getLatestLinuxRelease(null, '0.1.116', request)).resolves.toEqual({
    version: linuxVersion,
    notes: 'Linux improvements',
    bytes: 512,
    releaseUrl:
      'https://github.com/harryaigc-bit/harrybot-ai-workstation/releases/tag/v0.1.117-linux',
  });
  expect(String(request.mock.calls[0]?.[0])).toContain('/releases?per_page=100&page=1');
});

it('does not report a newer stable Windows release as a Linux update', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json([
      { tag_name: 'v0.1.117', draft: false, prerelease: false, assets: [primaryAsset] },
      { tag_name: 'v0.1.116-linux', draft: false, prerelease: true, assets: [] },
    ]),
  );
  await expect(getLatestLinuxRelease(null, '0.1.116', request)).resolves.toBeNull();
});

it('rejects a private release without a registered matching digest or valid access', async () => {
  const request = vi
    .fn()
    .mockResolvedValue(release({ ...primaryAsset, digest: '' }, undefined, [legacyAsset]));
  await expect(getLatestInstaller(token, '0.1.101', request)).rejects.toThrow('SHA-256');
  await expect(
    getLatestInstaller(
      token,
      '0.1.101',
      vi.fn().mockResolvedValue(new Response(null, { status: 401 })),
    ),
  ).rejects.toThrow('授权已失效');
});

it('prefers the Harrybot asset, while allowing a release with only the legacy installer', async () => {
  const both = vi.fn().mockResolvedValue(release(legacyAsset, undefined, [primaryAsset]));
  await expect(getLatestInstaller(null, '0.1.101', both)).resolves.toMatchObject({
    assetId: primaryAsset.id,
    assetName: primaryAsset.name,
  });
  const legacy = vi.fn().mockResolvedValue(release(legacyAsset));
  const selected = await getLatestInstaller(null, '0.1.101', legacy);
  expect(selected).toMatchObject({ assetId: legacyAsset.id, assetName: legacyAsset.name });
  const download = vi.fn().mockResolvedValue(new Response(Uint8Array.from(bytes)));
  const mirror = 'https://mirror.example.cn/releases/';
  await downloadInstaller(null, selected!, await fixture(), () => undefined, download, mirror);
  expect(String(download.mock.calls[0]?.[0])).toBe(mirror + legacyAsset.name);
});

it('downloads a private asset without forwarding its authorization to the CDN', async () => {
  const path = await fixture();
  const url = 'https://release-assets.githubusercontent.com/github-production-release-asset/17';
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.redirect(url))
    .mockResolvedValueOnce(new Response(Uint8Array.from(bytes)));
  const progress = vi.fn();
  await downloadInstaller(token, target, path, progress, request);
  expect(request.mock.calls[0]?.[1]?.headers).toMatchObject({
    Authorization: 'Bearer ' + token,
    Accept: 'application/octet-stream',
  });
  expect(String(request.mock.calls[1]?.[0])).toBe(url);
  expect(new Headers(request.mock.calls[1]?.[1]?.headers).has('Authorization')).toBe(false);
  expect(progress).toHaveBeenLastCalledWith(bytes.length);
  expect(await readFile(path)).toEqual(bytes);
  await expect(verifyInstaller(path, target)).resolves.toBeUndefined();
});

it('rejects other hosts and removes a corrupt or truncated package', async () => {
  const path = await fixture();
  const invalidHost = vi.fn().mockResolvedValue(Response.redirect('https://example.com/file.exe'));
  await expect(
    downloadInstaller(token, target, path, () => undefined, invalidHost),
  ).rejects.toThrow('下载地址');
  expect(invalidHost).toHaveBeenCalledTimes(1);
  const corrupted: GitHubInstaller = { ...target, sha256: '1'.repeat(64) };
  const request = vi.fn().mockResolvedValue(new Response(Uint8Array.from(bytes)));
  await expect(downloadInstaller(token, corrupted, path, () => undefined, request)).rejects.toThrow(
    '校验失败',
  );
  await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('falls back to authenticated metadata only when GitHub requires it for private releases', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(release());
  await expect(getLatestInstaller(token, '0.1.101', request)).resolves.toEqual(target);
  expect(new Headers(request.mock.calls[0]?.[1]?.headers).has('Authorization')).toBe(false);
  expect(new Headers(request.mock.calls[1]?.[1]?.headers).get('Authorization')).toBe(
    'Bearer ' + token,
  );
});

it('uses an anonymous mirror for public releases and falls back if its hash differs', async () => {
  const path = await fixture();
  const mirror = 'https://mirror.example.cn/releases/';
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(Uint8Array.from(bytes, (byte) => byte ^ 1)))
    .mockResolvedValueOnce(new Response(Uint8Array.from(bytes)));
  await downloadInstaller(
    token,
    { ...target, publiclyReadable: true },
    path,
    () => undefined,
    request,
    mirror,
  );
  expect(String(request.mock.calls[0]?.[0])).toBe(mirror + target.assetName);
  expect(request).toHaveBeenCalledTimes(2);
  for (const [, options] of request.mock.calls)
    expect(new Headers(options?.headers).has('Authorization')).toBe(false);
  expect(await readFile(path)).toEqual(bytes);
});

it('skips the configured mirror for a private release', async () => {
  const path = await fixture();
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(Uint8Array.from(bytes)));
  await downloadInstaller(
    token,
    target,
    path,
    () => undefined,
    request,
    'https://mirror.example.cn/',
  );
  expect(request).toHaveBeenCalledTimes(1);
  expect(String(request.mock.calls[0]?.[0])).toContain('https://api.github.com/');
});

it('reads the publisher mirror only from public release metadata', async () => {
  const notes = 'Changes\n<!-- hairuibo-update-mirror: https://mirror.example.cn/releases -->';
  const publicRequest = vi.fn<typeof fetch>().mockResolvedValue(release(undefined, notes));
  await expect(getLatestInstaller(null, '0.1.101', publicRequest)).resolves.toMatchObject({
    publiclyReadable: true,
    releaseMirror: 'https://mirror.example.cn/releases/',
  });
  const privateRequest = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(release(undefined, notes));
  const privateRelease = await getLatestInstaller(token, '0.1.101', privateRequest);
  expect(privateRelease?.publiclyReadable).toBe(false);
  expect(privateRelease?.releaseMirror).toBeUndefined();
});
