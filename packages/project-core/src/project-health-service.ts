import { existsSync, statSync, accessSync, constants } from 'node:fs';
import type { ProjectHealthStatus } from '@hairuibo/shared-types';
import type { ILogger } from '@hairuibo/logger';
import { ProjectPathResolver } from './project-path-resolver';
import { ProjectManifestService } from './project-manifest-service';
export interface ProjectHealthCheckResult {
  readonly status: ProjectHealthStatus;
  readonly registered: boolean;
  readonly pathExists: boolean;
  readonly manifestExists: boolean;
  readonly dbExists: boolean;
  readonly projectIdMatches: boolean | null;
  readonly dbReadable: boolean | null;
  readonly projectFormatSupported: boolean | null;
  readonly schemaSupported: boolean | null;
  readonly migrationRequired: boolean | null;
  readonly rootWritable: boolean | null;
  readonly operationLocked: boolean;
  readonly warnings: readonly string[];
  readonly errors: readonly string[];
}
export class ProjectHealthService {
  private readonly pathResolver: ProjectPathResolver;
  private readonly manifestService: ProjectManifestService;
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.pathResolver = new ProjectPathResolver(logger);
    this.manifestService = new ProjectManifestService(logger);
    this.logger = logger;
  }
  check(
    projectId: string,
    storagePath: string,
    options?: {
      readonly registered?: boolean;
      readonly operationLocked?: boolean;
      readonly appVersion?: string;
    },
  ): ProjectHealthCheckResult {
    const warnings: string[] = [];
    const errors: string[] = [];
    const registered = options?.registered ?? false;
    const operationLocked = options?.operationLocked ?? false;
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
    const manifestExists = this.manifestService.manifestExists(storagePath);
    let projectIdMatches: boolean | null = null;
    let projectFormatSupported: boolean | null = null;
    let migrationRequired: boolean | null = null;
    if (manifestExists) {
      const { manifest, error } = this.manifestService.readManifestSafe(storagePath);
      if (manifest !== null) {
        projectIdMatches = manifest.projectId === projectId;
        if (!projectIdMatches) {
          errors.push(
            `Manifest projectId (${manifest.projectId}) does not match expected (${projectId})`,
          );
        }
        const compatibility = this.manifestService.checkFormatCompatibility(manifest);
        if (compatibility === 'COMPATIBLE') {
          projectFormatSupported = true;
          migrationRequired = false;
        } else if (compatibility === 'NEEDS_MIGRATION') {
          projectFormatSupported = true;
          migrationRequired = true;
          warnings.push('Project format needs migration');
        } else {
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
    const dbPath = this.pathResolver.getProjectDbPath(storagePath);
    const dbExists = existsSync(dbPath);
    let dbReadable: boolean | null = null;
    if (dbExists) {
      try {
        accessSync(dbPath, constants.R_OK);
        dbReadable = true;
      } catch {
        dbReadable = false;
        errors.push('project.db exists but is not readable');
      }
    } else {
      errors.push('project.db not found');
    }
    let rootWritable: boolean;
    try {
      accessSync(storagePath, constants.W_OK);
      rootWritable = true;
    } catch {
      rootWritable = false;
      warnings.push('Project root is not writable');
    }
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
    if (checks.projectFormatSupported === false) {
      return 'UNSUPPORTED_NEWER_VERSION';
    }
    if (!checks.dbExists) {
      return 'INVALID';
    }
    if (checks.dbReadable === false) {
      return 'INVALID';
    }
    if (checks.projectIdMatches === false) {
      return 'INVALID';
    }
    if (checks.migrationRequired === true) {
      return 'NEEDS_MIGRATION';
    }
    if (!checks.pathExists) {
      return 'MISSING';
    }
    return 'AVAILABLE';
  }
}
