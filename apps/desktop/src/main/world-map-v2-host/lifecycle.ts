/**
 * Project lifecycle of the WorldMap V2 data: backup, restore, export, import and duplicate.
 *
 * The V2 history of a project is bound to the folder it was created in (the storage refuses to open when its
 * location changed), so it is never copied as raw files. Every saved map travels as an engine `.wmv2`
 * package (its full immutable history) next to a small manifest in `world-map-v2-pending/`. When the target
 * project is opened for the first time, Main adopts those packages as new maps with fresh identities
 * (see `adoptPendingMaps`). Nothing in the source project is changed.
 */
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type {
  ProjectBackupContributor,
  ProjectCloneContributor,
  ProjectExportContributor,
  ProjectImportContributor,
  ProjectLifecycleRemap,
  ProjectRestoreContributor,
} from '@hairuibo/project-core';
import { openReadOnlyWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/readonly-database';
import { HostPortabilityService, type PortabilityWorkerPaths } from './portability-service';
import { WorldMapCatalog } from './catalog';

export const PENDING_DIR = 'world-map-v2-pending';
const STORAGE_DIR = 'world-map-v2';
const MANIFEST = 'manifest.json';
const MAX_MAPS = 512;

export interface PendingMap {
  readonly file: string;
  readonly worldMapId: string;
  readonly workId: string;
  readonly name: string;
  readonly note: string;
  readonly origin: string;
  /** Card facts and thumbnail (base64 PNG), so the adopted map shows its card at once. */
  readonly meta?: { widthMeters: number; heightMeters: number; objectCount: number } | null;
  readonly thumbnail?: string | null;
}

export interface PendingManifest {
  readonly schema: 1;
  readonly maps: readonly PendingMap[];
}

export interface LifecycleDeps {
  readonly workerFile: string;
  readonly nativeBinding: string;
  /** Application data folder: holds the global template library root and scratch space. */
  readonly userDataPath: () => string;
}

export function readPending(root: string): PendingManifest | null {
  const file = join(root, PENDING_DIR, MANIFEST);
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<PendingManifest>;
  if (parsed.schema !== 1 || !Array.isArray(parsed.maps) || parsed.maps.length > MAX_MAPS)
    throw new Error('世界地图备份清单无效');
  return parsed as PendingManifest;
}

function writePending(root: string, manifest: PendingManifest): void {
  writeFileSync(join(root, PENDING_DIR, MANIFEST), JSON.stringify(manifest));
}

export class WorldMapV2LifecycleContributor
  implements
    ProjectBackupContributor,
    ProjectRestoreContributor,
    ProjectExportContributor,
    ProjectImportContributor,
    ProjectCloneContributor
{
  readonly name = 'world-map-v2';
  /** Staged clone roots, so the work ids can be remapped once the other owners allocated theirs. */
  private readonly cloneRoots = new Map<string, string>();

  constructor(private readonly deps: LifecycleDeps) {}

  /** Writes every saved map of a project as a package (with history) into `<outRoot>/world-map-v2-pending`. */
  async stage(projectId: string, projectRoot: string, outRoot: string): Promise<number> {
    const dir = join(projectRoot, STORAGE_DIR);
    const filename = join(dir, 'world-map-v2.sqlite');
    const resources = join(dir, 'resources');
    if (!existsSync(filename) || !existsSync(resources)) return 0;
    const opened = openReadOnlyWorldMapDatabase(filename, resources);
    let maps: ReturnType<WorldMapCatalog['list']>;
    try {
      maps = new WorldMapCatalog(opened.db, true).list(projectId);
    } finally {
      opened.close();
    }
    if (maps.length === 0) return 0;
    const target = join(outRoot, PENDING_DIR);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(join(target, 'maps'), { recursive: true });
    const paths: PortabilityWorkerPaths = {
      filename,
      resources,
      libraryRoot: join(this.deps.userDataPath(), 'world-map-v2', 'global-templates'),
      artifactRoot: join(this.deps.userDataPath(), 'world-map-v2', 'lifecycle-scratch'),
      workerFile: this.deps.workerFile,
      nativeBinding: this.deps.nativeBinding,
    };
    const service = new HostPortabilityService(paths);
    const entries: PendingMap[] = [];
    let index = 0;
    for (const map of maps) {
      const sessionEpoch = randomUUID();
      const bytes = (await service.runSystemJob(
        { kind: 'PACKAGE_EXPORT', currentOnly: false, sessionEpoch },
        {
          projectId,
          worldMapId: map.worldMapId,
          documentId: map.documentId,
          sessionEpoch,
          writable: false,
          active: () => true,
        },
      )) as Uint8Array;
      if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new Error('世界地图打包失败');
      const file = `maps/${index++}.wmv2`;
      writeFileSync(join(target, file), bytes);
      entries.push({
        file,
        worldMapId: map.worldMapId,
        workId: map.workId,
        name: map.name,
        note: map.note,
        origin: map.origin,
        meta: map.meta,
        thumbnail: map.thumbnail ? Buffer.from(map.thumbnail).toString('base64') : null,
      });
    }
    writePending(outRoot, { schema: 1, maps: entries });
    return entries.length;
  }

  private remapWorks(root: string, remap: ProjectLifecycleRemap | undefined): void {
    const manifest = readPending(root);
    if (!manifest || !remap) return;
    writePending(root, {
      schema: 1,
      maps: manifest.maps.map((m) => {
        let mapped: unknown = m.workId;
        try {
          mapped = remap.id('t_story', m.workId);
        } catch {
          /* a work that no longer exists keeps its id; the map stays with the project */
        }
        return { ...m, workId: typeof mapped === 'string' ? mapped : m.workId };
      }),
    });
  }

  // ---- backup / export: packages into the archive staging folder ----
  async contributeBackup(
    projectId: string,
    projectRoot: string,
    stagingDir: string,
  ): Promise<void> {
    await this.stage(projectId, projectRoot, stagingDir);
  }
  validateBackup(_projectId: string, stagingDir: string): boolean {
    return this.validateStaged(stagingDir);
  }
  async contributeExport(
    projectId: string,
    projectRoot: string,
    stagingDir: string,
  ): Promise<void> {
    await this.stage(projectId, projectRoot, stagingDir);
  }
  validateExport(_projectId: string, stagingDir: string): boolean {
    return this.validateStaged(stagingDir);
  }
  private validateStaged(root: string): boolean {
    const manifest = readPending(root);
    return (
      manifest === null ||
      manifest.maps.every(
        (m) => /^maps\/\d+\.wmv2$/.test(m.file) && existsSync(join(root, PENDING_DIR, m.file)),
      )
    );
  }

  // ---- restore: the packages become pending maps; adoption skips maps the project already has ----
  contributeRestore(_projectId: string, projectRoot: string, stagingDir: string): void {
    const source = join(stagingDir, PENDING_DIR);
    if (!existsSync(source)) return;
    const target = join(projectRoot, PENDING_DIR);
    rmSync(target, { recursive: true, force: true });
    cpSync(source, target, { recursive: true });
  }

  // ---- import: the archive already put the pending folder in the new project; map the works ----
  contributeImport(
    _originalProjectId: string,
    _newProjectId: string,
    projectRoot: string,
    _db: unknown,
    remap?: ProjectLifecycleRemap,
  ): void {
    this.remapWorks(projectRoot, remap);
  }

  // ---- duplicate: stage the source's packages into the clone, then map the works ----
  async contributeClone(
    sourceProjectId: string,
    sourceRoot: string,
    targetProjectId: string,
    targetRoot: string,
  ): Promise<void> {
    const count = await this.stage(sourceProjectId, sourceRoot, targetRoot).catch(
      (error: unknown) => {
        console.error('[WorldMapV2] duplicate staging failed:', error);
        throw error;
      },
    );
    if (count > 0) this.cloneRoots.set(targetProjectId, resolve(targetRoot));
  }
  remapProjectReferences(
    _sourceProjectId: string,
    targetProjectId: string,
    _db: unknown,
    remap?: ProjectLifecycleRemap,
  ): void {
    const root = this.cloneRoots.get(targetProjectId);
    if (!root) return;
    this.cloneRoots.delete(targetProjectId);
    this.remapWorks(root, remap);
  }
  validateClone(_targetProjectId: string, targetRoot: string): boolean {
    return this.validateStaged(targetRoot);
  }
}

/** One pending map has been adopted: it leaves the manifest (and its package file is deleted). */
export function markAdopted(root: string, entry: PendingMap): void {
  const manifest = readPending(root);
  if (!manifest) return;
  const maps = manifest.maps.filter((m) => m.file !== entry.file);
  rmSync(join(root, PENDING_DIR, entry.file), { force: true });
  if (maps.length === 0) rmSync(join(root, PENDING_DIR), { recursive: true, force: true });
  else writePending(root, { schema: 1, maps });
}

export function isPendingFile(file: string): boolean {
  return /^maps\/\d+\.wmv2$/.test(file);
}
