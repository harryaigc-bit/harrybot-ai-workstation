/**
 * Per-project-session runtime of the WorldMap V2 host.
 *
 * Main owns every path and every grant. The V2 history of a project lives in
 * `<project>/world-map-v2/` (its own SQLite file plus the immutable resource root), never in the
 * project database and never in a path the renderer can name. A read-only project never writes there.
 */
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import type { WorldMapStorageAuthority } from '@hairuibo/shared-types';
import { openStandaloneWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/standalone-database';
import { openReadOnlyWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/readonly-database';
import { rebindRelocatedWorldMapStorage } from '../../../../../packages/database/src/world-map-v2/relocate-storage';
import type { RevisionStore } from '../../../../../packages/database/src/world-map-v2/revision-store';
import { GlobalTemplateLibrary } from '../../../../../packages/database/src/world-map-v2/template-library';
import { assertDirectory } from '../../../../../packages/database/src/world-map-v2/draft-page-files';
import { WorldMapStorageRouter } from '../world-map-v2/storage-router';
import { PagingService } from '../world-map-v2/paging-service';
import { ArtifactPublisher } from '../world-map-v2/artifact-publisher';
import { HostPortabilityService, type PortabilityWorkerPaths } from './portability-service';
import { WorldMapCatalog } from './catalog';

export interface ActiveProject {
  readonly projectId: string;
  readonly sessionId: string;
  readonly readOnly: boolean;
  readonly projectRoot: string;
}

export interface RuntimeDeps {
  readonly userDataPath: string;
  readonly workerFile: string;
  readonly nativeBinding: string;
  readonly getActiveProject: () => ActiveProject | null;
  readonly sendProgress: (value: unknown) => void;
}

interface OpenStorage {
  readonly db: ReturnType<typeof openStandaloneWorldMapDatabase>['db'];
  readonly store: RevisionStore;
  readonly filename: string;
  readonly resources: string;
  close(): void;
}

/** What the project's V2 storage is: usable, empty (a read-only project that never had maps), or refused. */
export type StorageState =
  | { kind: 'READY'; storage: OpenStorage; catalog: WorldMapCatalog }
  | { kind: 'EMPTY' }
  | { kind: 'REFUSED'; reason: string };

const STORAGE_DIR = 'world-map-v2';

export class ProjectRuntime {
  readonly router = new WorldMapStorageRouter();
  private pagingService: PagingService;
  readonly portability: HostPortabilityService;
  readonly library: GlobalTemplateLibrary;
  readonly artifacts: ArtifactPublisher;
  readonly artifactRoot: string;
  readonly storageState: StorageState;
  private readonly pagingRoot: string;
  private alive = true;
  /** Epoch of the one editing session granted at a time. */
  private grantedEpoch: string | null = null;
  private grantedMapId: string | null = null;
  private quotaBlocked = false;

  constructor(
    readonly active: ActiveProject,
    private readonly deps: RuntimeDeps,
  ) {
    const worldRoot = resolve(deps.userDataPath, 'world-map-v2');
    this.pagingRoot = join(worldRoot, 'temporary-draft-pages');
    this.pagingService = this.newPaging();
    this.artifactRoot = join(worldRoot, 'artifacts', active.projectId);
    this.library = new GlobalTemplateLibrary(join(worldRoot, 'global-templates'));
    this.artifacts = new ArtifactPublisher(this.artifactRoot);
    this.storageState = this.openStorage();
    const paths: PortabilityWorkerPaths | null =
      this.storageState.kind === 'READY'
        ? {
            filename: this.storageState.storage.filename,
            resources: this.storageState.storage.resources,
            libraryRoot: this.library.root,
            artifactRoot: this.artifactRoot,
            workerFile: deps.workerFile,
            nativeBinding: deps.nativeBinding,
          }
        : null;
    this.portability = new HostPortabilityService(
      paths ?? {
        filename: '',
        resources: '',
        libraryRoot: this.library.root,
        artifactRoot: this.artifactRoot,
        workerFile: deps.workerFile,
        nativeBinding: deps.nativeBinding,
      },
      deps.sendProgress,
    );
  }

  private openStorage(): StorageState {
    const dir = join(this.active.projectRoot, STORAGE_DIR);
    const filename = join(dir, 'world-map-v2.sqlite');
    const resources = join(dir, 'resources');
    try {
      if (this.active.readOnly) {
        if (!existsSync(filename) || !existsSync(resources)) return { kind: 'EMPTY' };
        const opened = openReadOnlyWorldMapDatabase(filename, resources);
        return {
          kind: 'READY',
          storage: { ...opened, filename, resources },
          catalog: new WorldMapCatalog(opened.db, true),
        };
      }
      mkdirSync(dir, { recursive: true });
      const binding = this.deps.nativeBinding || undefined;
      let opened: ReturnType<typeof openStandaloneWorldMapDatabase>;
      try {
        opened = openStandaloneWorldMapDatabase(filename, resources, binding);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (
          message.includes('STORAGE_ROOT_DATABASE_MISMATCH') &&
          rebindRelocatedWorldMapStorage(filename, resources, binding)
        ) {
          opened = openStandaloneWorldMapDatabase(filename, resources, binding);
        } else {
          throw error;
        }
      }
      try {
        WorldMapCatalog.install(opened.db);
      } catch (error) {
        opened.close();
        throw error;
      }
      return {
        kind: 'READY',
        storage: {
          db: opened.db,
          store: opened.store,
          filename,
          resources,
          close: opened.close,
        },
        catalog: new WorldMapCatalog(opened.db, false),
      };
    } catch (error) {
      return { kind: 'REFUSED', reason: describeStorageFailure(error) };
    }
  }

  /** The project this runtime belongs to is still the one open in Main. */
  isCurrent(): boolean {
    const now = this.deps.getActiveProject();
    return this.alive && now !== null && now.sessionId === this.active.sessionId;
  }

  /** Authority for the one session the editor has open; it dies with the session, the grant or the project. */
  authorityFor(ids: {
    worldMapId: string;
    documentId: string;
    sessionEpoch: string;
  }): WorldMapStorageAuthority {
    this.grantedEpoch = ids.sessionEpoch;
    this.grantedMapId = ids.worldMapId;
    return {
      projectId: this.active.projectId,
      worldMapId: ids.worldMapId,
      documentId: ids.documentId,
      sessionEpoch: ids.sessionEpoch,
      writable: !this.active.readOnly,
      active: () => this.isCurrent() && this.grantedEpoch === ids.sessionEpoch,
    };
  }

  /** A fresh identity for a map created in the open project (imports), valid for one job. */
  systemAuthority(worldMapId: string, documentId: string, sessionEpoch: string) {
    return {
      projectId: this.active.projectId,
      worldMapId,
      documentId,
      sessionEpoch,
      writable: !this.active.readOnly,
      active: () => this.isCurrent(),
    };
  }

  /** The map of the session currently granted, or null. */
  get currentMapId(): string | null {
    return this.grantedMapId;
  }

  /** Epoch of the session currently granted, or null. */
  get currentEpoch(): string | null {
    return this.grantedEpoch;
  }

  private newPaging(): PagingService {
    return new PagingService(this.pagingRoot, () => this.isCurrent());
  }

  async archiveDrafts(): Promise<{ archiveName: string }> {
    if (!this.quotaBlocked) throw new Error('临时地图草稿未达到上限');
    if (this.currentEpoch !== null) throw new Error('请先退出正在编辑的地图');
    await assertDirectory(this.pagingRoot);
    if (!this.isCurrent() || this.currentEpoch !== null) throw new Error('地图会话已切换，请重试');
    const archiveName = `draft-archive-${randomUUID()}`;
    renameSync(this.pagingRoot, resolve(this.pagingRoot, '..', archiveName));
    this.quotaBlocked = false;
    return { archiveName };
  }

  async dispatchPaging(input: unknown): Promise<unknown> {
    try {
      return await this.paging.dispatch(input);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg === 'PAGING_PERSISTED_SESSION_QUOTA' || msg === 'PAGING_DIRECTORY_QUOTA') {
        const pruned = await pruneInactiveDraftSessions(this.pagingRoot, this.currentEpoch);
        if (pruned > 0) {
          try {
            return await this.paging.dispatch(input);
          } catch (retryError) {
            const retryMsg =
              retryError instanceof Error ? retryError.message : String(retryError);
            if (
              retryMsg === 'PAGING_PERSISTED_SESSION_QUOTA' ||
              retryMsg === 'PAGING_DIRECTORY_QUOTA'
            )
              this.quotaBlocked = true;
            throw retryError;
          }
        }
        this.quotaBlocked = true;
      }
      throw error;
    }
  }

  /** The temporary-page service of the current editing grant. */
  get paging(): PagingService {
    return this.pagingService;
  }

  /** A new grant needs a new paging service: the previous one is closed for good. */
  beginGrant(): void {
    this.pagingService.close();
    this.pagingService = this.newPaging();
  }

  releaseGrant(): void {
    this.grantedEpoch = null;
    this.grantedMapId = null;
    this.portability.revoke();
    this.pagingService.close();
    this.pagingService = this.newPaging();
  }

  dispose(): void {
    this.alive = false;
    this.grantedEpoch = null;
    this.portability.revoke();
    this.pagingService.close();
    if (this.storageState.kind === 'READY') {
      try {
        this.storageState.storage.close();
      } catch {
        /* already closed */
      }
    }
  }
}

function fsLongPath(target: string): string {
  const resolved = resolve(target);
  if (process.platform === 'win32' && !resolved.startsWith('\\\\?\\')) {
    return `\\\\?\\${resolved}`;
  }
  return resolved;
}

/**
 * Removes inactive temporary draft-page sessions (4-level project/map/doc/epoch folders) while
 * keeping `keepEpoch` intact. Never touches saved history under project `world-map-v2/`.
 */
export async function pruneInactiveDraftSessions(
  pagingRoot: string,
  keepEpoch: string | null,
): Promise<number> {
  if (!existsSync(pagingRoot)) return 0;
  let removed = 0;

  const listDirs = async (dir: string) => {
    try {
      const entries = await readdir(fsLongPath(dir), { withFileTypes: true });
      return entries.filter((e) => e.isDirectory() && !e.isSymbolicLink());
    } catch {
      return [];
    }
  };

  const removeIfEmpty = async (dir: string): Promise<void> => {
    try {
      const remaining = await readdir(fsLongPath(dir));
      if (remaining.length === 0) await rm(fsLongPath(dir), { recursive: true, force: true });
    } catch {
      /* already gone or non-empty */
    }
  };

  for (const proj of await listDirs(pagingRoot)) {
    const projDir = join(pagingRoot, proj.name);
    for (const map of await listDirs(projDir)) {
      const mapDir = join(projDir, map.name);
      for (const doc of await listDirs(mapDir)) {
        const docDir = join(mapDir, doc.name);
        for (const ep of await listDirs(docDir)) {
          if (keepEpoch && ep.name.toLowerCase() === keepEpoch.toLowerCase()) continue;
          await rm(fsLongPath(join(docDir, ep.name)), { recursive: true, force: true });
          removed++;
        }
        await removeIfEmpty(docDir);
      }
      await removeIfEmpty(mapDir);
    }
    await removeIfEmpty(projDir);
  }

  return removed;
}

export function describeStorageFailure(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/ROOT_OWNER|OWNER|ROOT_ALIAS|ROOT_MUST|DATABASE_MISMATCH/i.test(text))
    return '这个项目的世界地图历史与它当前的位置不匹配（项目可能被移动或复制过）。为保护已保存的版本，世界地图暂不可用；请把项目放回原来的位置后再打开。';
  return '这个项目的世界地图存储无法打开：' + text;
}
