import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertHash, hashBytes, parseManifest } from './contracts';
import { sceneReferences } from './scene-resources';

export interface RelocateRevisionRow {
  readonly content_hash: string;
  readonly manifest: string;
}

export interface RelocateStorageOptions {
  readonly filename: string;
  readonly resources: string;
  readonly readOwnerToken: () => string | null;
  readonly readRevisions: () => ReadonlyArray<RelocateRevisionRow>;
}

const HEX_64 = /^[a-f0-9]{64}$/;

function samePathSegment(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function assertSafeDirectoryAncestors(directory: string): void {
  const parsed = path.parse(directory);
  let current = parsed.root;
  for (const part of directory.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error('UNSAFE_STORAGE_ROOT');
    }
  }
}

/**
 * Verifies a sibling `<dir>/world-map-v2.sqlite` and `<dir>/resources` pair after a project folder
 * was moved or copied to a new location, and atomically updates `resources/owner` so `RevisionStore`
 * accepts the relocated path. Unrelated or incomplete pairs are refused without modifying anything.
 */
export function verifyAndRebindOwner(options: RelocateStorageOptions): boolean {
  try {
    if (!path.isAbsolute(options.filename) || !path.isAbsolute(options.resources)) return false;

    const dbPath = path.resolve(options.filename);
    const resRoot = path.resolve(options.resources);

    if (!samePathSegment(path.dirname(dbPath), path.dirname(resRoot))) return false;
    if (samePathSegment(path.basename(dbPath), path.basename(resRoot))) return false;
    if (!fs.existsSync(dbPath) || !fs.existsSync(resRoot)) return false;

    assertSafeDirectoryAncestors(resRoot);
    const realResRoot = fs.realpathSync(resRoot);
    if (!samePathSegment(realResRoot, resRoot)) return false;

    const dbStat = fs.lstatSync(dbPath);
    if (dbStat.isSymbolicLink() || !dbStat.isFile()) return false;

    const ownerFile = path.join(resRoot, 'owner');
    if (!fs.existsSync(ownerFile)) return false;
    const ownerStat = fs.lstatSync(ownerFile);
    if (ownerStat.isSymbolicLink() || !ownerStat.isFile() || ownerStat.nlink !== 1) return false;
    const existingOwner = fs.readFileSync(ownerFile, 'utf8');
    if (!HEX_64.test(existingOwner)) return false;

    const token = options.readOwnerToken();
    if (typeof token !== 'string' || !HEX_64.test(token)) return false;

    const blobsDir = path.join(resRoot, 'blobs');
    // After an interrupted publication only a private staging name and its published
    // blob may refer to the same inode. Validate the pair before removing that name.
    const staging = path.join(resRoot, 'staging');
    const stagingLinks = new Map<string, string>();
    const recoveredLinks: string[] = [];
    if (fs.existsSync(staging)) {
      assertSafeDirectoryAncestors(staging);
      for (const name of fs.readdirSync(staging)) {
        if (!/^[a-f0-9-]{36}$/i.test(name)) return false;
        const file = path.join(staging, name);
        const stat = fs.lstatSync(file, { bigint: true });
        if (!stat.isFile()) return false;
        if (stat.nlink === 2n) stagingLinks.set(String(stat.dev) + '/' + stat.ino, file);
      }
    }
    const existingBlobs: string[] = [];
    if (fs.existsSync(blobsDir)) {
      const blobsStat = fs.lstatSync(blobsDir);
      if (blobsStat.isSymbolicLink() || !blobsStat.isDirectory()) return false;
      for (const entry of fs.readdirSync(blobsDir)) {
        if (!HEX_64.test(entry)) return false;
        const entryStat = fs.lstatSync(path.join(blobsDir, entry), { bigint: true });
        if (!entryStat.isFile()) return false;
        if (entryStat.nlink !== 1n) {
          const temp = stagingLinks.get(String(entryStat.dev) + '/' + entryStat.ino);
          if (entryStat.nlink !== 2n || !temp) return false;
          recoveredLinks.push(temp);
        }
        existingBlobs.push(entry);
      }
    }

    const revisions = options.readRevisions();
    if (revisions.length === 0) {
      if (existingBlobs.length !== 0) return false;
    } else {
      if (!fs.existsSync(blobsDir)) return false;
      let referencedChunks = 0;
      for (const row of revisions) {
        if (typeof row.manifest !== 'string' || typeof row.content_hash !== 'string') return false;
        if (hashBytes(row.manifest) !== row.content_hash) return false;
        const manifest = parseManifest(row.manifest);
        const refs = [...manifest.chunks, ...sceneReferences(manifest.scene)];
        for (const ref of refs) {
          assertHash(ref.hash);
          const blobFile = path.join(blobsDir, ref.hash);
          if (!fs.existsSync(blobFile)) return false;
          const st = fs.lstatSync(blobFile);
          if (st.isSymbolicLink() || !st.isFile() || st.size !== ref.size) {
            return false;
          }
          referencedChunks++;
        }
      }
      if (referencedChunks === 0) return false;
    }

    const realDbPath = fs.realpathSync(dbPath);
    const databasePath = process.platform === 'win32' ? realDbPath.toLowerCase() : realDbPath;
    const nextOwner = hashBytes(JSON.stringify([token, databasePath]));

    for (const file of recoveredLinks) fs.unlinkSync(file);
    const tempOwner = path.join(resRoot, `.owner-${randomUUID()}.tmp`);
    const fd = fs.openSync(tempOwner, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, nextOwner);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.renameSync(tempOwner, ownerFile);
    } catch (error) {
      try {
        if (fs.existsSync(tempOwner)) fs.unlinkSync(tempOwner);
      } catch {
        /* best effort cleanup */
      }
      throw error;
    }

    if (process.platform !== 'win32') {
      const dirFd = fs.openSync(resRoot, 'r');
      try {
        fs.fsyncSync(dirFd);
      } finally {
        fs.closeSync(dirFd);
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Opens `<dir>/world-map-v2.sqlite` read-only and rebinds `<dir>/resources/owner` when the DB and
 * sibling resource blobs match one another after a project folder relocation or portable-mode move.
 */
export function rebindRelocatedWorldMapStorage(
  filename: string,
  resources: string,
  nativeBinding?: string,
): boolean {
  if (!fs.existsSync(filename) || !fs.existsSync(path.join(resources, 'owner'))) {
    return false;
  }
  let db: Database.Database | null = null;
  try {
    db = new Database(filename, {
      readonly: true,
      ...(nativeBinding ? { nativeBinding } : {}),
    });
    const activeDb = db;
    return verifyAndRebindOwner({
      filename,
      resources,
      readOwnerToken: () => {
        const row = activeDb
          .prepare('SELECT token FROM wmv2_storage_owner WHERE singleton=1')
          .get() as { token?: string } | undefined;
        return typeof row?.token === 'string' ? row.token : null;
      },
      readRevisions: () =>
        activeDb
          .prepare('SELECT content_hash, manifest FROM wmv2_revisions')
          .all() as RelocateRevisionRow[],
    });
  } catch {
    return false;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        /* already closed */
      }
    }
  }
}
