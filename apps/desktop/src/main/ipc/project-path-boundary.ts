/**
 * Project path boundary — Pre-M14 G-02 (residual operations).
 *
 * The M03 lifecycle operations that take a filesystem path (open, switch, rename, delete,
 * duplicate, relocate, rebind, backup, restore, export, import) stay available for compatibility,
 * but a Renderer can no longer steer them to an arbitrary place:
 *
 * - A path that names an EXISTING project must be the registered root of that project (or of the
 *   open project), or a one-time grant the Main process created from a native dialog.
 * - A DESTINATION or SOURCE FILE (export / backup folder, import archive, copy parent, restore
 *   archive and target, relocate target, rebind root) must be a one-time grant. The Renderer gets
 *   a grant by calling `hairuibo:project:pick-path`; the Main process shows the native dialog, so
 *   the Renderer never types, builds or learns the path.
 * - In strict mode, UNC / device / relative paths and control characters are refused as well.
 *
 * The application turns the strict mode on at startup (`registerIpcHandlers`). Without it (unit
 * and native tests of single handlers) raw paths pass through unchanged, so no existing consumer
 * or sealed test is broken by this module.
 */

import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { PROJECT_PATH_GRANT_PREFIX, type ProjectPathPurpose } from '@hairuibo/ipc-contracts';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

export const PATH_PURPOSE_KIND: Readonly<Record<ProjectPathPurpose, 'folder' | 'file'>> = {
  OPEN_ROOT: 'folder',
  EXPORT_DIR: 'folder',
  BACKUP_DIR: 'folder',
  DUPLICATE_PARENT: 'folder',
  IMPORT_PARENT: 'folder',
  IMPORT_ARCHIVE: 'file',
  RESTORE_ARCHIVE: 'file',
  RESTORE_TARGET: 'folder',
  RELOCATE_TARGET: 'folder',
  REBIND_ROOT: 'folder',
};

export const PATH_PURPOSE_TITLE: Readonly<Record<ProjectPathPurpose, string>> = {
  OPEN_ROOT: '选择项目文件夹',
  EXPORT_DIR: '选择导出位置',
  BACKUP_DIR: '选择备份位置',
  DUPLICATE_PARENT: '选择副本的保存位置',
  IMPORT_PARENT: '选择导入后的保存位置',
  IMPORT_ARCHIVE: '选择要导入的项目文件',
  RESTORE_ARCHIVE: '选择要恢复的备份文件',
  RESTORE_TARGET: '选择恢复到的位置',
  RELOCATE_TARGET: '选择迁移到的位置',
  REBIND_ROOT: '选择项目的新位置',
};

const GRANT_TTL_MS = 10 * 60 * 1000;
const MAX_PATH_LENGTH = 1024;

interface Grant {
  readonly path: string;
  readonly purpose: ProjectPathPurpose;
  readonly expiresAt: number;
}

export interface ProjectPathBoundaryConfig {
  /** true in the application: raw destination paths are refused, existing roots must be registered. */
  readonly strict: boolean;
  readonly now?: () => number;
}

let config: ProjectPathBoundaryConfig = { strict: false };
const grants = new Map<string, Grant>();

/** Turn the strict mode on (the application) or off (tests of single handlers). */
export function configureProjectPathBoundary(next: ProjectPathBoundaryConfig): void {
  config = next;
  grants.clear();
}

export function isProjectPathBoundaryStrict(): boolean {
  return config.strict;
}

const now = (): number => (config.now ?? Date.now)();

function refuse(code: string, message: string): HairuiboError {
  return new HairuiboError(code as never, message);
}

/** Plain absolute local path: no control characters, no UNC / device / relative form. */
export function assertPlainAbsolutePath(value: unknown): string {
  const bad = (): HairuiboError =>
    refuse(PROJECT_ERROR_CODES.PROJECT_PATH_INVALID, '所选位置无效，请重新选择');
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_PATH_LENGTH)
    throw bad();
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(value)) throw bad();
  if (/^[\\/]{2}/.test(value)) throw bad(); // UNC (\\server\share), device (\\?\ , \\.\) and //host
  if (!isAbsolute(value)) throw bad();
  return value;
}

export function canonicalPath(path: string): string {
  let result = resolve(path);
  try {
    result = realpathSync.native(result);
  } catch {
    /* a not-yet-created target keeps its absolute form */
  }
  return process.platform === 'win32' ? result.toLowerCase() : result;
}

/** Remember a path the user chose in a native dialog; the Renderer only gets the opaque id. */
export function createPathGrant(purpose: ProjectPathPurpose, path: string): string {
  const id = `${PROJECT_PATH_GRANT_PREFIX}${randomUUID()}`;
  grants.set(id, { path, purpose, expiresAt: now() + GRANT_TTL_MS });
  for (const [key, grant] of grants) if (grant.expiresAt < now()) grants.delete(key);
  return id;
}

export function labelOf(path: string): string {
  return basename(path) || path;
}

function takeGrant(value: string, purpose: ProjectPathPurpose): string {
  const grant = grants.get(value);
  grants.delete(value); // one use
  if (grant === undefined || grant.expiresAt < now() || grant.purpose !== purpose) {
    throw refuse(PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_INVALID, '所选位置已失效，请重新选择');
  }
  return grant.path;
}

const isGrant = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(PROJECT_PATH_GRANT_PREFIX);

/** A destination folder or a source file. Strict: only a grant of the same purpose. */
export function resolveSelectedPath(value: unknown, purpose: ProjectPathPurpose): string {
  if (isGrant(value)) return takeGrant(value, purpose);
  if (config.strict) {
    throw refuse(
      PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_REQUIRED,
      '请通过“选择位置”选择文件夹或文件',
    );
  }
  // Not strict (tests of single handlers): the path goes on unchanged, as before this module.
  return value as string;
}

export interface RegistryRoots {
  /** The registered root of one project, or null. */
  rootOf(projectId: string): Promise<string | null>;
  /** Whether the path is the registered root of any project. */
  isRegistered(root: string): Promise<boolean>;
  /** The root of the open project, if any. */
  currentRoot(): string | null;
}

/**
 * The root of an EXISTING project. Strict: the registered root of `projectId` (or of any project
 * when no id is given), the open project's root, or a grant of `grantPurpose`.
 */
export async function resolveExistingRoot(
  value: unknown,
  projectId: string | undefined,
  roots: RegistryRoots,
  grantPurpose: ProjectPathPurpose = 'OPEN_ROOT',
): Promise<string> {
  if (isGrant(value)) return takeGrant(value, grantPurpose);
  if (!config.strict) return value as string;
  const path = assertPlainAbsolutePath(value);
  const wanted = canonicalPath(path);
  const current = roots.currentRoot();
  if (current !== null && canonicalPath(current) === wanted) return path;
  if (projectId !== undefined) {
    const registered = await roots.rootOf(projectId);
    if (registered !== null && canonicalPath(registered) === wanted) return path;
  } else if (await roots.isRegistered(path)) {
    return path;
  }
  throw refuse(
    PROJECT_ERROR_CODES.PROJECT_ROOT_NOT_REGISTERED,
    '该位置不是已登记的项目，请从项目列表打开，或通过“选择位置”选择',
  );
}
