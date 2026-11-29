/**
 * Project Health Service
 *
 * Unified health check for projects.
 * Used by Recent/Open/Rebind/Restore/Import to assess project state.
 *
 * Health statuses:
 * - AVAILABLE: Project is fully accessible and ready to use
 * - MISSING: Project root path does not exist
 * - INACCESSIBLE: Path exists but cannot be accessed (permissions, etc.)
 * - INVALID: Project structure is invalid (missing DB, corrupt manifest, UUID mismatch)
 * - NEEDS_MIGRATION: Project needs migration before it can be used
 * - UNSUPPORTED_NEWER_VERSION: Project format is newer than current app version
 *
 * UI/IPC should NOT combine multiple fs/db checks themselves.
 * They should always use this service for consistent health assessment.
 */

import { existsSync, statSync, accessSync, constants } from 'node:fs';
import type { ProjectHealthStatus } from '@hairuibo/shared-types';
import type { ILogger } from '@hairuibo/logger';
import { ProjectPathResolver } from './project-path-resolver';
import { ProjectManifestService } from './project-manifest-service';

// ---- Health Check Result ----

/**
 * Comprehensive health check result for a project.
 *
 * Each field represents a specific check.
 * The overall `status` is derived from the combination of checks.
 */
export interface ProjectHealthCheckResult {
  /** Overall health status */
  readonly status: ProjectHealthStatus;
  /** Whether the project is registered in AppRegistry */
  readonly registered: boolean;
  /** Whether the project root path exists on disk */
  readonly pathExists: boolean;
  /** Whether project.manifest.json exists */
  readonly manifestExists: boolean;
  /** Whether project.db exists */
  readonly dbExists: boolean;
  /** Whether manifest projectId matches the expected projectId (null if cannot check) */
  readonly projectIdMatches: boolean | null;
  /** Whether project.db is readable (null if cannot check) */
  readonly dbReadable: boolean | null;
  /** Whether project format is supported by current app version */
  readonly projectFormatSupported: boolean | null;
  /** Whether DB schema is supported / up-to-date */
  readonly schemaSupported: boolean | null;
  /** Whether DB migration is required */
  readonly migrationRequired: boolean | null;
  /** Whether the project root is writable */
  readonly rootWritable: boolean | null;
  /** Whether the project is currently operation-locked */
  readonly operationLocked: boolean;
  /** Non-critical warnings */
  readonly warnings: readonly string[];
  /** Detailed error messages for failed checks */
  readonly errors: readonly string[];
}

// ---- Health Service ----

/**
 * Project Health Service
 *
 * Performs comprehensive health checks on a project.
 * All project health assessments should go through this service
 * to ensure consistent logic across the application.
 */
export class ProjectHealthService {
  private readonly pathResolver: ProjectPathResolver;
  private readonly manifestService: ProjectManifestService;
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.pathResolver = new ProjectPathResolver(logger);
    this.manifestService = new ProjectManifestService(logger);
    this.logger = logger;
  }

  /**
   * Perform a comprehensive health check on a project.
   *
   * @param projectId - Expected project UUID
   * @param storagePath - Project root path (from Project.storagePath or Registry)
   * @param options - Additional check options
   * @returns Complete health check result
   */
  check(
    projectId: string,
    storagePath: string,
    options?: {
      /** Whether the project is registered in AppRegistry */
      readonly registered?: boolean;
      /** Whether the project is currently operation-locked */
      readonly operationLocked?: boolean;
      /** Current app version for format compatibility check */
      readonly appVersion?: string;
    },
  ): ProjectHealthCheckResult {
    const warnings: string[] = [];
    const errors: string[] = [];
    const registered = options?.registered ?? false;
    const operationLocked = options?.operationLocked ?? false;

    // 1. Check path exists
    const pathExists = existsSync(storagePath);
    if (!pathExists) {
      return {
        status: 'MISSING',
        registered,
        pathExists: false,
        manifestExists: false,
        dbExists: false,
        projectIdMatches: null,
        dbReadable: null,
        projectFormatSupported: null,
        schemaSupported: null,
        migrationRequired: null,
        rootWritable: null,
        operationLocked,
        warnings: [],
        errors: [`Project root path does not exist: ${storagePath}`],
      };
    }

    // 2. Check path is a directory
    try {
      const stat = statSync(storagePath);
      if (!stat.isDirectory()) {
        return {
          status: 'INVALID',
          registered,
          pathExists: true,
          manifestExists: false,
          dbExists: false,
          projectIdMatches: null,
          dbReadable: null,
          projectFormatSupported: null,
          schemaSupported: null,
          migrationRequired: null,
          rootWritable: null,
          operationLocked,
          warnings: [],
          errors: [`Project root is not a directory: ${storagePath}`],
        };
      }
    } catch (error: unknown) {
      return {
        status: 'INACCESSIBLE',
        registered,
        pathExists: true,
        manifestExists: false,
        dbExists: false,
        projectIdMatches: null,
        dbReadable: null,
        projectFormatSupported: null,
        schemaSupported: null,
        migrationRequired: null,
        rootWritable: null,
        operationLocked,
        warnings: [],
        errors: [
          `Cannot access project root: ${error instanceof Error ? error.message : String(error)}`,
        ],
      };
    }

    // 3. Check manifest
    const manifestExists = this.manifestService.manifestExists(storagePath);
    let projectIdMatches: boolean | null = null;
    let projectFormatSupported: boolean | null = null;
    let migrationRequired: boolean | null = null;

    if (manifestExists) {
      const { manifest, error } = this.manifestService.readManifestSafe(storagePath);
      if (manifest !== null) {
        // Check projectId match
        projectIdMatches = manifest.projectId === projectId;
        if (!projectIdMatches) {
          errors.push(
            `Manifest projectId (${manifest.projectId}) does not match expected (${projectId})`,
          );
        }

        // Check format compatibility
        const compatibility = this.manifestService.checkFormatCompatibility(manifest);
        if (compatibility === 'COMPATIBLE') {
          projectFormatSupported = true;
          migrationRequired = false;
        } else if (compatibility === 'NEEDS_MIGRATION') {
          projectFormatSupported = true;
          migrationRequired = true;
          warnings.push('Project format needs migration');
        } else {
          // UNSUPPORTED_NEWER_VERSION
          projectFormatSupported = false;
          migrationRequired = false;
          errors.push('Project format is newer than supported by this app version');
        }
      } else {
        warnings.push(`Manifest is invalid: ${error}`);
      }
    } else {
      warnings.push('project.manifest.json not found');
    }

    // 4. Check project.db
    const dbPath = this.pathResolver.getProjectDbPath(storagePath);
    const dbExists = existsSync(dbPath);
    let dbReadable: boolean | null = null;

    if (dbExists) {
      try {
        // Check if DB file is readable
        accessSync(dbPath, constants.R_OK);
        dbReadable = true;
      } catch {
        dbReadable = false;
        errors.push('project.db exists but is not readable');
      }
    } else {
      errors.push('project.db not found');
    }

    // 5. Check root writable
    let rootWritable: boolean;
    try {
      accessSync(storagePath, constants.W_OK);
      rootWritable = true;
    } catch {
      rootWritable = false;
      warnings.push('Project root is not writable');
    }

    // 6. Determine overall status
    const status = this.deriveStatus({
      pathExists,
      manifestExists,
      dbExists,
      dbReadable,
      projectIdMatches,
      projectFormatSupported,
      migrationRequired,
      errors,
    });

    this.logger?.debug('Project health check completed', {
      projectId,
      status,
      pathExists,
      manifestExists,
      dbExists,
      dbReadable,
      projectIdMatches,
      projectFormatSupported,
      migrationRequired,
      rootWritable,
      warningCount: warnings.length,
      errorCount: errors.length,
    });

    return {
      status,
      registered,
      pathExists,
      manifestExists,
      dbExists,
      projectIdMatches,
      dbReadable,
      projectFormatSupported,
      schemaSupported: projectFormatSupported, // Same as format support for now
      migrationRequired,
      rootWritable,
      operationLocked,
      warnings,
      errors,
    };
  }

  /**
   * Quick check if a project is available for opening.
   * Returns true only if status is AVAILABLE.
   */
  isAvailable(
    projectId: string,
    storagePath: string,
    options?: {
      readonly registered?: boolean;
      readonly operationLocked?: boolean;
    },
  ): boolean {
    const result = this.check(projectId, storagePath, options);
    return result.status === 'AVAILABLE';
  }

  // ---- Status Derivation ----

  /**
   * Derive the overall health status from individual check results.
   *
   * Priority (highest to lowest):
   * 1. UNSUPPORTED_NEWER_VERSION — cannot open at all
   * 2. INVALID — structural problems (missing DB, UUID mismatch, corrupt manifest)
   * 3. NEEDS_MIGRATION — can open after migration
   * 4. INACCESSIBLE — cannot access path
   * 5. MISSING — path doesn't exist
   * 6. AVAILABLE — all checks pass
   */
  private deriveStatus(checks: {
    pathExists: boolean;
    manifestExists: boolean;
    dbExists: boolean;
    dbReadable: boolean | null;
    projectIdMatches: boolean | null;
    projectFormatSupported: boolean | null;
    migrationRequired: boolean | null;
    errors: readonly string[];
  }): ProjectHealthStatus {
    // Unsupported newer version
    if (checks.projectFormatSupported === false) {
      return 'UNSUPPORTED_NEWER_VERSION';
    }

    // Invalid: missing DB, corrupt manifest (UUID mismatch), or unreadable DB
    if (!checks.dbExists) {
      return 'INVALID';
    }
    if (checks.dbReadable === false) {
      return 'INVALID';
    }
    if (checks.projectIdMatches === false) {
      return 'INVALID';
    }

    // Needs migration
    if (checks.migrationRequired === true) {
      return 'NEEDS_MIGRATION';
    }

    // Inaccessible (path exists but we got here, so it's accessible)
    // This is handled earlier in the check method

    // Missing (path doesn't exist)
    if (!checks.pathExists) {
      return 'MISSING';
    }

    // All structural problems (missing/unreadable DB, UUID mismatch, unsupported
    // format, migration required, missing path) are returned above. After those guards
    // the project is openable, so the status is AVAILABLE. The previous implementation
    // carried an additional `errors.length > 0 -> INVALID` fallback here, but it was
    // unreachable: every condition that populates `errors` also trips one of the early
    // returns above. Behaviour is unchanged; the dead branch was removed.
    return 'AVAILABLE';
  }
}
