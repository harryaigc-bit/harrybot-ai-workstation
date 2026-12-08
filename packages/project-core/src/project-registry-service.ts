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
export interface ListRecentProjectsOptions {
  readonly limit?: number;
  readonly includeArchived?: boolean;
  readonly includeHealthCheck?: boolean;
  readonly statusFilter?: string;
}
export interface RecentProjectEntry {
  readonly registration: RegisteredProject;
  readonly healthCheck: ProjectHealthCheckResult | null;
}
export class ProjectRegistryService {
  private readonly healthService: ProjectHealthService;
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.healthService = new ProjectHealthService(logger);
    this.logger = logger;
  }
  registerProject(
    projectId: string,
    projectPath: string,
    registryDb: Database.Database,
  ): RegisteredProject {
    const repo = new RegisteredProjectRepository(registryDb);
    const existing = repo.findByProjectId(projectId);
    if (existing !== null) {
      repo.touchLastSeen(projectId);
      repo.updateStatus(projectId, 'active');
      this.logger?.info('projectRegistry.register.updated', { projectId, projectPath });
      return assertDefined(
        repo.findByProjectId(projectId),
        'Expected defined value (repo.findByProjectId(projectId)) in project-registry-service.ts',
      );
    }
    if (repo.findByProjectId(projectId, true)) {
      return repo.restoreRegistration(projectId, projectPath);
    }
    const input: CreateRegisteredProjectInput = {
      projectId,
      projectPath,
      lastKnownStatus: 'active',
    };
    const registered = repo.create(input);
    this.logger?.info('projectRegistry.register.created', { projectId, projectPath });
    return registered;
  }
  updateRecentMetadata(projectId: string, registryDb: Database.Database, status?: string): void {
    const repo = new RegisteredProjectRepository(registryDb);
    repo.touchLastSeen(projectId);
    if (status !== undefined) {
      repo.updateStatus(projectId, status);
    }
    this.logger?.debug('projectRegistry.updateRecent', { projectId, status });
  }
  listRecentProjects(
    registryDb: Database.Database,
    options?: ListRecentProjectsOptions,
  ): RecentProjectEntry[] {
    const repo = new RegisteredProjectRepository(registryDb);
    const limit = options?.limit ?? 50;
    let registrations: RegisteredProject[];
    if (options?.statusFilter) {
      const sql = `SELECT * FROM t_registered_project WHERE deleted_at IS NULL AND last_known_status = ? ORDER BY last_seen_at DESC LIMIT ?`;
      const rows = registryDb.prepare(sql).all(options.statusFilter, limit) as Record<
        string,
        unknown
      >[];
      registrations = rows.map((row) => this.mapRegisteredProjectRow(row));
    } else {
      registrations = repo.findAllActive().slice(0, limit);
    }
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
  resolveProjectRoot(projectId: string, registryDb: Database.Database): string | null {
    const repo = new RegisteredProjectRepository(registryDb);
    const registered = repo.findByProjectId(projectId);
    return registered?.projectPath ?? null;
  }
  getRegisteredProject(projectId: string, registryDb: Database.Database): RegisteredProject | null {
    const repo = new RegisteredProjectRepository(registryDb);
    return repo.findByProjectId(projectId);
  }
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
  updateStatus(projectId: string, status: string, registryDb: Database.Database): void {
    const repo = new RegisteredProjectRepository(registryDb);
    repo.updateStatus(projectId, status);
    this.logger?.debug('projectRegistry.updateStatus', { projectId, status });
  }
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
