import { createHash } from 'node:crypto';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import AdmZip from 'adm-zip';
import type { ReferenceLibraryStatus } from '@hairuibo/ipc-contracts';
import { isNewerVersion } from '../github-update';
import type { ReferenceLibraryHost } from './host';
import { IMAGES_DIRECTORY, ReferenceLibrary, ReferenceLibraryError } from './reference-library';

const API = 'https://api.github.com/repositories/1476678174';
const RAW = 'https://raw.githubusercontent.com/harryaigc-bit/harrybot-ai-workstation';
const ROOT = 'data/reference-library';
const MAX_ARCHIVE_BYTES = 128 * 1024 * 1024;
const SHA256 = /^[0-9a-f]{64}$/u;
const FILES = ['database.db', 'manifest.json'] as const;

export interface ReferenceLibrarySnapshot {
  readonly version: string;
  readonly url: string;
  readonly bytes?: number;
  readonly sha256: string;
}

const INITIAL_SNAPSHOT: ReferenceLibrarySnapshot = {
  version: '9.0.0',
  url:
    RAW +
    '/0ec2033ba307439dd145f277e49ab81246dde8c2/' +
    ROOT +
    '/v9.0.0/reference-library-v9.0.0-database.zip',
  bytes: 33_978_315,
  sha256: 'fa98fffa026c41c36b3f62b6e355a6fceb7da1ff9c4f6e6990f41a05e5a1090c',
};

function installedVersion(status: ReferenceLibraryStatus): string {
  if (status.state !== 'ready') return '0.0.0';
  const value = status.version?.replace(/^(\d+\.\d+)$/u, '$1.0');
  if (!value || !isNewerVersion(value, '0.0.0')) {
    throw new ReferenceLibraryError('invalid', '无法识别当前资料库的版本。');
  }
  return value;
}

export async function checkReferenceLibraryUpdate(
  status: ReferenceLibraryStatus,
  request: typeof fetch = fetch,
): Promise<ReferenceLibrarySnapshot | null> {
  const current = installedVersion(status);
  const signal = AbortSignal.timeout(15_000);
  const read = async (url: string): Promise<Response> => {
    const response = await request(url, { redirect: 'error', signal });
    if (!response.ok) throw new Error('Reference library metadata is unavailable');
    return response;
  };
  try {
    const ref = (await (await read(API + '/git/ref/heads/main')).json()) as {
      object?: { sha?: string };
    };
    const sha = ref.object?.sha;
    if (!sha || !/^[0-9a-f]{40}$/u.test(sha)) throw new Error('Invalid repository revision');
    const entries = (await (await read(API + '/contents/' + ROOT + '?ref=' + sha)).json()) as {
      type?: string;
      name?: string;
    }[];
    let latest = '0.0.0';
    for (const entry of entries) {
      if (entry.type !== 'dir' || !entry.name?.startsWith('v')) continue;
      const candidate = entry.name.slice(1);
      if (isNewerVersion(candidate, latest)) latest = candidate;
    }
    if (latest === '0.0.0') throw new Error('No published reference library');
    if (!isNewerVersion(latest, current)) return null;

    const directory = RAW + '/' + sha + '/' + ROOT + '/v' + latest;
    const filename = 'reference-library-v' + latest + '-database.zip';
    const checksum = await (await read(directory + '/SHA256SUMS.txt')).text();
    for (const line of checksum.split(/\r?\n/u)) {
      const [hash, file] = line.trim().split(/\s+/u, 2);
      if (file === filename && hash && SHA256.test(hash)) {
        return { version: latest, url: directory + '/' + filename, sha256: hash };
      }
    }
    throw new Error('Reference library checksum is missing');
  } catch {
    throw new ReferenceLibraryError('invalid', '无法检查资料库更新，请稍后重试。');
  }
}

async function downloadArchive(
  snapshot: ReferenceLibrarySnapshot,
  request: typeof fetch,
): Promise<AdmZip> {
  const chunks: Buffer[] = [];
  const hash = createHash('sha256');
  let bytes = 0;
  try {
    const response = await request(snapshot.url, {
      redirect: 'error',
      signal: AbortSignal.timeout(5 * 60_000),
    });
    if (response.status !== 200 || response.body === null)
      throw new Error('Invalid download response');
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > (snapshot.bytes ?? MAX_ARCHIVE_BYTES)) break;
        hash.update(value);
        chunks.push(Buffer.from(value));
      }
    } finally {
      void reader.cancel().catch(() => undefined);
    }
  } catch {
    throw new ReferenceLibraryError('invalid', '资料库下载失败，请检查 GitHub 网络连接后重试。');
  }
  if (
    (snapshot.bytes !== undefined && bytes !== snapshot.bytes) ||
    bytes > MAX_ARCHIVE_BYTES ||
    hash.digest('hex') !== snapshot.sha256
  ) {
    throw new ReferenceLibraryError('invalid', '资料库压缩包校验失败，请重新下载。');
  }
  return new AdmZip(Buffer.concat(chunks, bytes));
}

async function verifyDirectory(directory: string, version: string): Promise<void> {
  const library = ReferenceLibrary.open(directory);
  try {
    if (library.manifest?.version !== version || !(await library.verify()).ok) {
      throw new ReferenceLibraryError('invalid', '已下载的资料库校验失败。请检查资料库目录。');
    }
  } finally {
    library.close();
  }
}

async function retainImages(from: string, to: string): Promise<void> {
  const previous = join(from, IMAGES_DIRECTORY);
  const next = join(to, IMAGES_DIRECTORY);
  if (existsSync(previous) && statSync(previous).isDirectory() && !existsSync(next)) {
    await symlink(realpathSync(previous), next, 'junction');
  }
}

export async function installReferenceLibrary(
  host: ReferenceLibraryHost,
  request: typeof fetch = fetch,
  update?: ReferenceLibrarySnapshot,
): Promise<ReferenceLibraryStatus> {
  const initial = host.status();
  if (
    initial.state === 'ready' &&
    (!update || !isNewerVersion(update.version, installedVersion(initial)))
  ) {
    return initial;
  }
  if (initial.directorySource === 'environment') {
    throw new ReferenceLibraryError('invalid', '当前资料库由环境变量指定，请先检查该目录。');
  }
  const snapshot = update ?? INITIAL_SNAPSHOT;
  const root = dirname(host.defaultDirectory);
  const destination = join(root, 'reference-library-v' + snapshot.version);
  let staging: string | undefined;
  try {
    if (existsSync(destination)) {
      await verifyDirectory(destination, snapshot.version);
    } else {
      const archive = await downloadArchive(snapshot, request);
      await mkdir(root, { recursive: true });
      staging = await mkdtemp(join(root, '.reference-library-download-'));
      for (const file of FILES) {
        const entry = archive.getEntry(file);
        const limit = file === 'manifest.json' ? 1024 * 1024 : 512 * 1024 * 1024;
        if (!entry || entry.isDirectory || entry.header.size <= 0 || entry.header.size > limit) {
          throw new ReferenceLibraryError('invalid', '资料库压缩包格式有误。');
        }
        const data = entry.getData();
        await writeFile(join(staging, file), data, { flag: 'wx' });
      }
      await verifyDirectory(staging, snapshot.version);
      await rename(staging, destination);
      staging = undefined;
    }

    const latest = host.status();
    if (
      latest.state !== initial.state ||
      latest.version !== initial.version ||
      latest.directory !== initial.directory ||
      latest.directorySource !== initial.directorySource
    ) {
      return latest;
    }
    await retainImages(initial.directory, destination);
    return host.chooseDirectory(destination);
  } catch (error) {
    if (error instanceof ReferenceLibraryError) throw error;
    throw new ReferenceLibraryError(
      'invalid',
      '无法安装资料库，请检查数据目录的可写权限和剩余空间。',
    );
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
}
