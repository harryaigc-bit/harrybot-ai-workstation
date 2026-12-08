import { join, resolve, isAbsolute } from 'node:path';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
export const DEFAULT_PROJECTS_DIR_NAME = 'HairuiboProjects' as const;
export const PROJECT_DB_FILE_NAME = 'project.db' as const;
export const PROJECT_SUBDIRS = {
  assets: 'assets',
  workflows: 'workflows',
  temp: 'temp',
  logs: 'logs',
} as const;
export const DEFAULT_BACKUP_DIR_NAME = 'HairuiboBackups' as const;
export class ProjectPathResolver {
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.logger = logger;
  }
  getProjectRoot(storagePath: string): string {
    return this.normalizePath(storagePath);
  }
  resolveProjectRoot(baseDir: string, projectId: string): string {
    this.validateBaseDir(baseDir);
    this.validateProjectId(projectId);
    return this.normalizePath(join(baseDir, projectId));
  }
  getProjectDbPath(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_DB_FILE_NAME);
  }
  getProjectManifestPath(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), 'project.manifest.json');
  }
  getAssetRoot(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_SUBDIRS.assets);
  }
  getWorkflowRoot(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_SUBDIRS.workflows);
  }
  getTempRoot(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_SUBDIRS.temp);
  }
  getLogRoot(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_SUBDIRS.logs);
  }
  resolveBackupRoot(backupBaseDir: string, projectId: string): string {
    this.validateBaseDir(backupBaseDir);
    this.validateProjectId(projectId);
    return this.normalizePath(join(backupBaseDir, 'Projects', projectId));
  }
  resolveAutoBackupDir(backupBaseDir: string, projectId: string): string {
    return join(this.resolveBackupRoot(backupBaseDir, projectId), 'Auto');
  }
  resolveManualBackupDir(backupBaseDir: string, projectId: string): string {
    return join(this.resolveBackupRoot(backupBaseDir, projectId), 'Manual');
  }
  ensureBackupDirectories(backupBaseDir: string, projectId: string): BackupPaths {
    const backupRoot = this.resolveBackupRoot(backupBaseDir, projectId);
    const autoDir = join(backupRoot, 'Auto');
    const manualDir = join(backupRoot, 'Manual');
    if (!existsSync(backupRoot)) {
      mkdirSync(backupRoot, { recursive: true });
      this.logger?.debug('Created backup root directory', { backupRoot });
    }
    if (!existsSync(autoDir)) {
      mkdirSync(autoDir, { recursive: true });
      this.logger?.debug('Created auto backup directory', { autoDir });
    }
    if (!existsSync(manualDir)) {
      mkdirSync(manualDir, { recursive: true });
      this.logger?.debug('Created manual backup directory', { manualDir });
    }
    return {
      backupRoot,
      autoBackupDir: autoDir,
      manualBackupDir: manualDir,
    };
  }
  ensureProjectDirectories(storagePath: string): ProjectPaths {
    const root = this.getProjectRoot(storagePath);
    const paths = this.resolveAllPaths(storagePath);
    if (!existsSync(root)) {
      mkdirSync(root, { recursive: true });
      this.logger?.debug('Created project root directory', { root });
    }
    const dirsToCreate = [paths.assetRoot, paths.workflowRoot, paths.tempRoot, paths.logRoot];
    for (const dir of dirsToCreate) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
        this.logger?.debug('Created project subdirectory', { dir });
      }
    }
    return paths;
  }
  resolveAllPaths(storagePath: string): ProjectPaths {
    const root = this.getProjectRoot(storagePath);
    return {
      projectRoot: root,
      projectDbPath: join(root, PROJECT_DB_FILE_NAME),
      manifestPath: join(root, 'project.manifest.json'),
      assetRoot: join(root, PROJECT_SUBDIRS.assets),
      workflowRoot: join(root, PROJECT_SUBDIRS.workflows),
      tempRoot: join(root, PROJECT_SUBDIRS.temp),
      logRoot: join(root, PROJECT_SUBDIRS.logs),
    };
  }
  validateProjectRoot(storagePath: string): ProjectRootValidationResult {
    const errors: string[] = [];
    const root = this.normalizePath(storagePath);
    if (!isAbsolute(root)) {
      errors.push(`Project root must be an absolute path: ${root}`);
      return { valid: false, root, errors, dbExists: false, manifestExists: false };
    }
    if (!existsSync(root)) {
      return { valid: true, root, errors: [], dbExists: false, manifestExists: false };
    }
    try {
      const stat = statSync(root);
      if (!stat.isDirectory()) {
        errors.push(`Project root is not a directory: ${root}`);
        return { valid: false, root, errors, dbExists: false, manifestExists: false };
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`Cannot stat project root: ${message}`);
      return { valid: false, root, errors, dbExists: false, manifestExists: false };
    }
    const dbPath = join(root, PROJECT_DB_FILE_NAME);
    const manifestPath = join(root, 'project.manifest.json');
    const dbExists = existsSync(dbPath);
    const manifestExists = existsSync(manifestPath);
    return { valid: true, root, errors: [], dbExists, manifestExists };
  }
  isProjectRoot(storagePath: string): boolean {
    const root = this.normalizePath(storagePath);
    if (!existsSync(root)) {
      return false;
    }
    try {
      const stat = statSync(root);
      if (!stat.isDirectory()) {
        return false;
      }
    } catch {
      return false;
    }
    const dbPath = join(root, PROJECT_DB_FILE_NAME);
    const manifestPath = join(root, 'project.manifest.json');
    return existsSync(dbPath) || existsSync(manifestPath);
  }
  private normalizePath(path: string): string {
    return resolve(path);
  }
  private validateBaseDir(baseDir: string): void {
    if (!baseDir || baseDir.trim().length === 0) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
        'Base directory cannot be empty',
      );
    }
    if (!isAbsolute(baseDir)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
        `Base directory must be absolute: ${baseDir}`,
        { baseDir },
      );
    }
  }
  private validateProjectId(projectId: string): void {
    if (!projectId || projectId.trim().length === 0) {
      throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_NOT_FOUND, 'Project ID cannot be empty');
    }
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(projectId)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
        `Invalid project ID format: ${projectId}`,
        { projectId },
      );
    }
  }
}
export interface ProjectPaths {
  readonly projectRoot: string;
  readonly projectDbPath: string;
  readonly manifestPath: string;
  readonly assetRoot: string;
  readonly workflowRoot: string;
  readonly tempRoot: string;
  readonly logRoot: string;
}
export interface ProjectRootValidationResult {
  readonly valid: boolean;
  readonly root: string;
  readonly errors: readonly string[];
  readonly dbExists: boolean;
  readonly manifestExists: boolean;
}
export interface BackupPaths {
  readonly backupRoot: string;
  readonly autoBackupDir: string;
  readonly manualBackupDir: string;
}
