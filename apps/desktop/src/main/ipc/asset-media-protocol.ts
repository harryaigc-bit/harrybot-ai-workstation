import { net, type Protocol } from 'electron';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import { getGeneralLibrary } from './general-library';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';

export const ASSET_MEDIA_PROTOCOL = 'hairuibo-asset';
const URL_SCHEME = /^[a-z][a-z0-9+.-]+:/i;

function isPathInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function resolveSafeAssetFile(projectRoot: string, storagePath: string): string | null {
  if (!storagePath || storagePath.includes('\0') || URL_SCHEME.test(storagePath)) return null;
  if (storagePath.split(/[/\\]/).includes('..')) return null;
  const root = resolve(projectRoot);
  const candidate = isAbsolute(storagePath) ? resolve(storagePath) : resolve(root, storagePath);
  if (!isPathInside(root, candidate) || candidate === root) return null;
  try {
    const realRoot = realpathSync.native(root);
    const realFile = realpathSync.native(candidate);
    if (!isPathInside(realRoot, realFile)) return null;
    if (!statSync(realFile).isFile()) return null;
    return realFile;
  } catch {
    return null;
  }
}

export function registerAssetMediaProtocol(protocol: Pick<Protocol, 'handle'>): void {
  protocol.handle(ASSET_MEDIA_PROTOCOL, async (request) => {
    let parsed: URL;
    try {
      parsed = new URL(request.url);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (parsed.protocol !== `${ASSET_MEDIA_PROTOCOL}:` || parsed.hostname !== 'asset') {
      return new Response(null, { status: 400 });
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length !== 3) return new Response(null, { status: 400 });
    let projectId: string;
    let assetId: string;
    let versionId: string;
    try {
      projectId = decodeURIComponent(parts[0]!);
      assetId = decodeURIComponent(parts[1]!);
      versionId = decodeURIComponent(parts[2]!);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (!projectId || !assetId || !versionId) return new Response(null, { status: 400 });
    let db: ReturnType<ReturnType<typeof getSharedProjectSession>['getDb']>;
    let projectRoot: string;
    if (projectId === GENERAL_LIBRARY_PROJECT_ID) {
      try {
        const lib = getGeneralLibrary();
        db = lib.db;
        projectRoot = lib.root;
      } catch {
        return new Response(null, { status: 503 });
      }
    } else {
      const active = getActiveProjectRef();
      if (!active || active.projectId !== projectId) {
        return new Response(null, { status: 403 });
      }
      db = getSharedProjectSession().getDb();
      projectRoot = active.projectRoot;
    }
    const row = db
      .prepare(
        `SELECT v.storage_path AS storagePath, v.mime_type AS mimeType
         FROM t_asset_version v
         JOIN t_asset a ON a.id = v.asset_id
         WHERE v.id = ? AND v.asset_id = ? AND a.project_id = ? AND a.deleted_at IS NULL AND a.lifecycle_state = 'ACTIVE'`,
      )
      .get(versionId, assetId, projectId) as { storagePath: string; mimeType: string } | undefined;
    if (!row) return new Response(null, { status: 404 });
    const safeFile = resolveSafeAssetFile(projectRoot, row.storagePath);
    if (!safeFile) return new Response(null, { status: 404 });
    const range = request.headers.get('range');
    const upstream = await net.fetch(
      pathToFileURL(safeFile).href,
      range ? { headers: { range } } : undefined,
    );
    const headers = new Headers(upstream.headers);
    if (row.mimeType) headers.set('Content-Type', row.mimeType);
    headers.set('Cache-Control', 'private, max-age=31536000, immutable');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  });
}
