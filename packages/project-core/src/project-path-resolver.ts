/**
 * Project Path Resolver
 *
 * Provides stable path resolution for all project directories.
 * M04-M13 will use these paths to access project-scoped resources.
 *
 * Directory structure:
 *   HairuiboProjects/
 *     <ProjectUUID>/
 *       project.db
 *       project.manifest.json
 *       assets/
 *       workflows/
 *       temp/
 *       logs/
 *
 * Key principles:
 * - Project.id (UUID) is the stable identity, not the path
 * - storagePath in Project entity records the canonical root
 * - PathResolver resolves all sub-paths from the project root
 * - All paths are validated through PathService
 * - M03 does not create Asset tables, only establishes the root structure
 */

import { join, resolve, isAbsolute } from 'node:path';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

// ---- Constants ----

/** Default base directory name for projects */
export const DEFAULT_PROJECTS_DIR_NAME = 'HairuiboProjects' as const;

/** Project database file name */
export const PROJECT_DB_FILE_NAME = 'project.db' as const;

/** Subdirectory names within a project root */
export const PROJECT_SUBDIRS = {
  assets: 'assets',
  workflows: 'workflows',
  temp: 'temp',
  logs: 'logs',
} as const;

/** Default base directory name for backups (independent of Project Root) */
export const DEFAULT_BACKUP_DIR_NAME = 'HairuiboBackups' as const;

// ---- Path Resolver ----

/**
 * Project Path Resolver
 *
 * Resolves all paths for a project based on its root directory.
 * The root is typically `<baseDir>/<projectId>` or the Project.storagePath.
 */
export class ProjectPathResolver {
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  // ---- Root Resolution ----

  /**
   * Get the project root directory.
   *
   * @param storagePath - The canonical project root path (from Project.storagePath)
   * @returns Normalized absolute project root path
   */
  getProjectRoot(storagePath: string): string {
    return this.normalizePath(storagePath);
  }

  /**
   * Resolve project root from base directory and project ID.
   *
   * @param baseDir - Base directory containing all projects (e.g., HairuiboProjects/)
   * @param projectId - Project UUID
   * @returns Normalized absolute path to project root
   */
  resolveProjectRoot(baseDir: string, projectId: string): string {
    this.validateBaseDir(baseDir);
    this.validateProjectId(projectId);
    return this.normalizePath(join(baseDir, projectId));
  }

  // ---- Database Path ----

  /**
   * Get the path to the project database file.
   *
   * @param storagePath - The canonical project root path
   * @returns Absolute path to project.db
   */
  getProjectDbPath(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_DB_FILE_NAME);
  }

  // ---- Manifest Path ----

  /**
   * Get the path to the project manifest file.
   *
   * @param storagePath - The canonical project root path
   * @returns Absolute path to project.manifest.json
   */
  getProjectManifestPath(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), 'project.manifest.json');
  }

  // ---- Subdirectory Paths ----

  /**
   * Get the assets root directory path.
   * M04 Asset Engine will use this as its base.
   */
  getAssetRoot(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_SUBDIRS.assets);
  }

  /**
   * Get the workflows root directory path.
   * M11 Workflow Engine will use this as its base.
   */
  getWorkflowRoot(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_SUBDIRS.workflows);
  }

  /**
   * Get the temp directory path.
   * Used for temporary session files.
   */
  getTempRoot(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_SUBDIRS.temp);
  }

  /**
   * Get the logs directory path.
   * Used for project-scoped log files.
   */
  getLogRoot(storagePath: string): string {
    return join(this.getProjectRoot(storagePath), PROJECT_SUBDIRS.logs);
  }

  // ---- Backup Root (Independent of Project Root) ----

  /**
   * Resolve the Backup Root directory for a project.
   *
   * Formal Backup Root is independent of Project Root:
   *   <BackupRoot>/Projects/<ProjectUUID>/Auto/
   *   <BackupRoot>/Projects/<ProjectUUID>/Manual/
   *
   * This ensures backups are NOT stored inside the project directory,
   * preventing data loss if the project directory is deleted.
   *
   * @param backupBaseDir - Base directory for all backups (e.g., HairuiboBackups/)
   * @param projectId - Project UUID
   * @returns Normalized absolute path to project's backup directory
   */
  resolveBackupRoot(backupBaseDir: string, projectId: string): string {
    this.validateBaseDir(backupBaseDir);
    this.validateProjectId(projectId);
    return this.normalizePath(join(backupBaseDir, 'Projects', projectId));
  }

  /**
   * Resolve the Auto backup directory for a project.
   *
   * @param backupBaseDir - Base directory for all backups
   * @param projectId - Project UUID
   * @returns Path to <BackupRoot>/Projects/<ProjectUUID>/Auto/
   */
  resolveAutoBackupDir(backupBaseDir: string, projectId: string): string {
    return join(this.resolveBackupRoot(backupBaseDir, projectId), 'Auto');
  }

  /**
   * Resolve the Manual backup directory for a project.
   *
   * @param backupBaseDir - Base directory for all backups
   * @param projectId - Project UUID
   * @returns Path to <BackupRoot>/Projects/<ProjectUUID>/Manual/
   */
  resolveManualBackupDir(backupBaseDir: string, projectId: string): string {
    return join(this.resolveBackupRoot(backupBaseDir, projectId), 'Manual');
  }

  /**
   * Ensure backup directories exist for a project.
   *
   * @param backupBaseDir - Base directory for all backups
   * @param projectId - Project UUID
   * @returns Object with auto and manual backup directory paths
   */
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

  // ---- Directory Creation ----

  /**
   * Ensure all standard project directories exist.
   * Called during project creation.
   *
   * @param storagePath - The canonical project root path
   * @returns Object with all resolved paths
   */
  ensureProjectDirectories(storagePath: string): ProjectPaths {
    const root = this.getProjectRoot(storagePath);
    const paths = this.resolveAllPaths(storagePath);

    // Create root if not exists
    if (!existsSync(root)) {
      mkdirSync(root, { recursive: true });
      this.logger?.debug('Created project root directory', { root });
    }

    // Create all subdirectories
    const dirsToCreate = [paths.assetRoot, paths.workflowRoot, paths.tempRoot, paths.logRoot];

    for (const dir of dirsToCreate) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
        this.logger?.debug('Created project subdirectory', { dir });
      }
    }

    return paths;
  }

  // ---- All Paths Resolution ----

  /**
   * Resolve all project paths at once.
   *
   * @param storagePath - The canonical project root path
   * @returns Object containing all resolved paths
   */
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

  // ---- Path Validation ----

  /**
   * Validate that a path is a valid project root.
   *
   * Checks:
   * - Path is absolute
   * - Path is a directory (if exists)
   * - Path contains project.db (if exists)
   * - Path contains project.manifest.json (if exists)
   *
   * @returns Validation result with details
   */
  validateProjectRoot(storagePath: string): ProjectRootValidationResult {
    const errors: string[] = [];
    const root = this.normalizePath(storagePath);

    // Must be absolute
    if (!isAbsolute(root)) {
      errors.push(`Project root must be an absolute path: ${root}`);
      return { valid: false, root, errors, dbExists: false, manifestExists: false };
    }

    // Check if exists
    if (!existsSync(root)) {
      // Non-existent is valid for creation, but we note it
      return { valid: true, root, errors: [], dbExists: false, manifestExists: false };
    }

    // Must be a directory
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

    // Check for project.db and manifest
    const dbPath = join(root, PROJECT_DB_FILE_NAME);
    const manifestPath = join(root, 'project.manifest.json');
    const dbExists = existsSync(dbPath);
    const manifestExists = existsSync(manifestPath);

    return { valid: true, root, errors: [], dbExists, manifestExists };
  }

  /**
   * Check if a directory looks like a Hairuibo project root.
   * Used for quick identification (e.g., during rebind).
   */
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

    // A project root must have at least project.db or project.manifest.json
    const dbPath = join(root, PROJECT_DB_FILE_NAME);
    const manifestPath = join(root, 'project.manifest.json');

    return existsSync(dbPath) || existsSync(manifestPath);
  }

  // ---- Private Helpers ----

  /** Normalize a path to absolute, resolved form */
  private normalizePath(path: string): string {
    let normalized = resolve(path);
    // Remove trailing separator for consistency
    if (normalized.length > 1 && (normalized.endsWith('/') || normalized.endsWith('\\'))) {
      normalized = normalized.slice(0, -1);
    }
    return normalized;
  }

  /** Validate base directory */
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

  /** Validate project ID format */
  private validateProjectId(projectId: string): void {
    if (!projectId || projectId.trim().length === 0) {
      throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_NOT_FOUND, 'Project ID cannot be empty');
    }
    // Basic UUID format check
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

// ---- Types ----

/** All resolved paths for a project */
export interface ProjectPaths {
  /** Project root directory */
  readonly projectRoot: string;
  /** Path to project.db */
  readonly projectDbPath: string;
  /** Path to project.manifest.json */
  readonly manifestPath: string;
  /** Assets root directory */
  readonly assetRoot: string;
  /** Workflows root directory */
  readonly workflowRoot: string;
  /** Temp directory */
  readonly tempRoot: string;
  /** Logs directory */
  readonly logRoot: string;
}

/** Result of project root validation */
export interface ProjectRootValidationResult {
  /** Whether the path is a valid project root */
  readonly valid: boolean;
  /** Normalized root path */
  readonly root: string;
  /** Validation errors (if any) */
  readonly errors: readonly string[];
  /** Whether project.db exists in the root */
  readonly dbExists: boolean;
  /** Whether project.manifest.json exists in the root */
  readonly manifestExists: boolean;
}

/** Backup directory paths for a project (independent of Project Root) */
export interface BackupPaths {
  /** Backup root: <BackupRoot>/Projects/<ProjectUUID>/ */
  readonly backupRoot: string;
  /** Auto backup directory: <BackupRoot>/Projects/<ProjectUUID>/Auto/ */
  readonly autoBackupDir: string;
  /** Manual backup directory: <BackupRoot>/Projects/<ProjectUUID>/Manual/ */
  readonly manualBackupDir: string;
}
