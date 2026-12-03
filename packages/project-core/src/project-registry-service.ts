/**
 * Project Registry Service
 *
 * Bridges Project Core with the AppRegistry's RegisteredProject table.
 * Manages project registration, recent metadata, and resolution.
 *
 * STEP 14: Recent / Registry Integration
 *
 * Key operations:
 * - Register project in AppRegistry (on create/open)
 * - Update recent metadata (lastSeenAt, status)
 * - List recent projects (with optional health check)
 * - Resolve project root from Registry
 * - Remove registration (soft-delete)
 *
 * Note: This service accepts the AppRegistry DB connection as a parameter
 * because AppRegistry and Project DB are separate SQLite files.
 */

import type Database from 'better-sqlite3';
import {
  RegisteredProjectRepository,
  type RegisteredProject,
  type CreateRegisteredProjectInput,
} from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

import { ProjectHealthService, type ProjectHealthCheckResult } from './project-health-service';
import { assertDefined } from '@hairuibo/shared-types';

// ---- List Options ----

/** Options for listing recent projects */
export interface ListRecentProjectsOptions {
  /** Maximum number of projects to return (default: 50) */
  readonly limit?: number;
  /** Whether to include archived projects (default: false) */
  readonly includeArchived?: boolean;
  /** Whether to run health checks (default: false, can be slow) */
  readonly includeHealthCheck?: boolean;
  /** Filter by status (default: 'active') */
  readonly statusFilter?: string;
}

// ---- Recent Project Entry ----

/** A recent project entry with optional health status */
export interface RecentProjectEntry {
  /** The registered project from AppRegistry */
  readonly registration: RegisteredProject;
  /** Health check result (null if not requested or unavailable) */
  readonly healthCheck: ProjectHealthCheckResult | null;
}

// ---- Project Registry Service ----

/**
 * Project Registry Service
 *
 * Manages the relationship between Project Core and AppRegistry.
 * All methods that interact with AppRegistry require the registry DB
 * connection to be passed as a parameter.
 */
export class ProjectRegistryService {
  private readonly healthService: ProjectHealthService;
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.healthService = new ProjectHealthService(logger);
    this.logger = logger;
  }

  // ---- Register ----

  /**
   * Register a project in AppRegistry, or update if already registered.
   *
   * Called after project creation or first open.
   * If the project is already registered (by projectId), updates lastSeenAt and status.
   *
   * @param projectId - Project UUID
   * @param projectPath - Absolute path to project root
   * @param registryDb - AppRegistry database connection
   * @returns The registered project entry
   */
  registerProject(
    projectId: string,
    projectPath: string,
    registryDb: Database.Database,
  ): RegisteredProject {
    const repo = new RegisteredProjectRepository(registryDb);

    // Check if already registered
    const existing = repo.findByProjectId(projectId);
    if (existing !== null) {
      // Update lastSeenAt and status
      repo.touchLastSeen(projectId);
      repo.updateStatus(projectId, 'active');

      this.logger?.info('projectRegistry.register.updated', { projectId, projectPath });

      // Re-read to get updated values
      return assertDefined(
        repo.findByProjectId(projectId),
        'Expected defined value (repo.findByProjectId(projectId)) in project-registry-service.ts',
      );
    }

    if (repo.findByProjectId(projectId, true)) {
      return repo.restoreRegistration(projectId, projectPath);
    }

    // Create new registration
    const input: CreateRegisteredProjectInput = {
      projectId,
      projectPath,
      lastKnownStatus: 'active',
    };
    const registered = repo.create(input);

    this.logger?.info('projectRegistry.register.created', { projectId, projectPath });

    return registered;
  }

  // ---- Update Recent Metadata ----

  /**
   * Update recent metadata for a registered project.
   *
   * Called when a project is opened to update lastSeenAt and status.
   *
   * @param projectId - Project UUID
   * @param registryDb - AppRegistry database connection
   * @param status - New status (default: 'active')
   */
  updateRecentMetadata(projectId: string, registryDb: Database.Database, status?: string): void {
    const repo = new RegisteredProjectRepository(registryDb);
    repo.touchLastSeen(projectId);
    if (status !== undefined) {
      repo.updateStatus(projectId, status);
    }

    this.logger?.debug('projectRegistry.updateRecent', { projectId, status });
  }

  // ---- List Recent Projects ----

  /**
   * List recent projects from AppRegistry.
   *
   * Returns projects ordered by lastSeenAt descending.
   * Optionally includes health check results.
   *
   * @param registryDb - AppRegistry database connection
   * @param options - List options
   * @returns Array of recent project entries
   */
  listRecentProjects(
    registryDb: Database.Database,
    options?: ListRecentProjectsOptions,
  ): RecentProjectEntry[] {
    const repo = new RegisteredProjectRepository(registryDb);
    const limit = options?.limit ?? 50;

    let registrations: RegisteredProject[];

    if (options?.statusFilter) {
      // Filter by status - need custom query
      const sql = `SELECT * FROM t_registered_project WHERE deleted_at IS NULL AND last_known_status = ? ORDER BY last_seen_at DESC LIMIT ?`;
      const rows = registryDb.prepare(sql).all(options.statusFilter, limit) as Record<
        string,
        unknown
      >[];
      registrations = rows.map((row) => this.mapRegisteredProjectRow(row));
    } else {
      registrations = repo.findAllActive().slice(0, limit);
    }

    // Optionally run health checks
    if (options?.includeHealthCheck) {
      return registrations.map((registration) => {
        let healthCheck: ProjectHealthCheckResult | null = null;
        try {
          healthCheck = this.healthService.check(registration.projectId, registration.projectPath, {
            registered: true,
          });
        } catch (error: unknown) {
          this.logger?.warn('projectRegistry.listRecent.healthCheckFailed', {
            projectId: registration.projectId,
            error: error instanceof Error ? error.message : String(error),
          });
        }

        return { registration, healthCheck };
      });
    }

    return registrations.map((registration) => ({
      registration,
      healthCheck: null,
    }));
  }

  // ---- Resolve Project Root ----

  /**
   * Resolve a project's root path from AppRegistry.
   *
   * @param projectId - Project UUID
   * @param registryDb - AppRegistry database connection
   * @returns The project root path, or null if not registered
   */
  resolveProjectRoot(projectId: string, registryDb: Database.Database): string | null {
    const repo = new RegisteredProjectRepository(registryDb);
    const registered = repo.findByProjectId(projectId);
    return registered?.projectPath ?? null;
  }

  // ---- Get Registered Project ----

  /**
   * Get a registered project from AppRegistry.
   *
   * @param projectId - Project UUID
   * @param registryDb - AppRegistry database connection
   * @returns The registered project, or null if not found
   */
  getRegisteredProject(projectId: string, registryDb: Database.Database): RegisteredProject | null {
    const repo = new RegisteredProjectRepository(registryDb);
    return repo.findByProjectId(projectId);
  }

  // ---- Remove Registration ----

  /**
   * Remove a project's registration from AppRegistry (soft-delete).
   *
   * This does NOT delete the project files or project.db.
   * It only removes the registration entry.
   *
   * @param projectId - Project UUID
   * @param registryDb - AppRegistry database connection
   * @throws HairuiboError if project not found in registry
   */
  removeRegistration(projectId: string, registryDb: Database.Database): void {
    const repo = new RegisteredProjectRepository(registryDb);
    const existing = repo.findByProjectId(projectId);

    if (existing === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
        `Project not found in registry: ${projectId}`,
        { projectId },
      );
    }

    repo.softDelete(existing.id);

    this.logger?.info('projectRegistry.removeRegistration', { projectId });
  }

  // ---- Update Status ----

  /**
   * Update a registered project's status.
   *
   * Useful for marking projects as 'missing', 'archived', etc.
   *
   * @param projectId - Project UUID
   * @param status - New status string
   * @param registryDb - AppRegistry database connection
   */
  updateStatus(projectId: string, status: string, registryDb: Database.Database): void {
    const repo = new RegisteredProjectRepository(registryDb);
    repo.updateStatus(projectId, status);

    this.logger?.debug('projectRegistry.updateStatus', { projectId, status });
  }

  // ---- Batch Health Check ----

  /**
   * Run health checks on all registered projects and update their statuses.
   *
   * Useful for startup scans or periodic health monitoring.
   *
   * @param registryDb - AppRegistry database connection
   * @returns Map of projectId to health check result
   */
  batchHealthCheck(registryDb: Database.Database): Map<string, ProjectHealthCheckResult> {
    const repo = new RegisteredProjectRepository(registryDb);
    const registrations = repo.findAllActive();
    const results = new Map<string, ProjectHealthCheckResult>();

    for (const registration of registrations) {
      try {
        const healthCheck = this.healthService.check(
          registration.projectId,
          registration.projectPath,
          { registered: true },
        );
        results.set(registration.projectId, healthCheck);

        // Update status based on health check
        repo.updateStatus(registration.projectId, healthCheck.status.toLowerCase());
      } catch (error: unknown) {
        this.logger?.warn('projectRegistry.batchHealthCheck.failed', {
          projectId: registration.projectId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    this.logger?.info('projectRegistry.batchHealthCheck.completed', {
      totalChecked: results.size,
    });

    return results;
  }

  // ---- Private Helpers ----

  /** Map a database row to RegisteredProject (for custom queries) */
  private mapRegisteredProjectRow(row: Record<string, unknown>): RegisteredProject {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      projectPath: row['project_path'] as string,
      lastSeenAt: row['last_seen_at'] as string,
      lastKnownStatus: row['last_known_status'] as string,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }
}
