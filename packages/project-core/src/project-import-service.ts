/**
 * Project Import Service
 *
 * Imports a project from a .hrproj archive (created by Export).
 *
 * Import creates a NEW project with a NEW UUID (like Duplicate).
 * - The imported project is independent from the source
 * - Manifest gets a new UUID
 * - Project DB record gets a new UUID
 * - ProjectAISettings remapped to new UUID
 * - Registry adds the new project
 *
 * Key differences from Restore:
 * - Import = new project (new UUID), Restore = overwrite existing
 * - Import uses staging + commit pattern
 * - Import runs migrations on the imported DB
 * - Import registers the project in AppRegistry
 */

import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  ArchiveService,
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  RegisteredProjectRepository,
} from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

import { ProjectRepository, type Project, type CreateProjectInput } from './project-repository';
import { ProjectManifestService } from './project-manifest-service';
import { ProjectPathResolver } from './project-path-resolver';
import { ProjectOperationLock } from './project-operation-lock';
import { assertDefined } from '@hairuibo/shared-types';
import { finalizeProjectRekey } from './project-lifecycle-rekey';
import {
  createProjectLifecycleRemap,
  type ProjectLifecycleRemap,
  type ProjectRemapTable,
} from './project-lifecycle-remap';

// ---- Import Contributor (Extension Point for M04+) ----

/**
 * Extension point for M04+ modules to contribute to project import.
 * Allows future milestones to process module-specific data during import,
 * including ID remap and compatibility processing.
 */
export interface ProjectImportContributor {
  /** Unique contributor name */
  readonly name: string;
  readonly remapTables?: readonly ProjectRemapTable[];
  /** Clean excluded rows before allocating the operation's complete ID map. */
  prepareImport?(
    originalProjectId: string,
    projectRoot: string,
    db: Database.Database,
  ): Promise<void> | void;
  /** Process module-specific data during import (e.g., ID remap, compatibility) */
  contributeImport(
    originalProjectId: string,
    newProjectId: string,
    projectRoot: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> | void;
  /** Validate imported data after contribution */
  validateImport?(
    newProjectId: string,
    projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> | boolean;
}

// ---- Import Input ----

/** Input for importing a project from archive */
export interface ProjectImportInput {
  /** Path to the .hrproj archive file */
  readonly archivePath: string;
  /** Parent directory for the new project */
  readonly targetParent: string;
  /** New project name (defaults to original name from manifest) */
  readonly newName?: string;
  /** App version string (for compatibility check) */
  readonly appVersion?: string;
  /** Registry DB connection (for registering new project) */
  readonly registryDb?: Database.Database;
}

// ---- Import Result ----

/** Result of a successful project import */
export interface ProjectImportResult {
  /** New project UUID */
  readonly projectId: string;
  /** New project root path */
  readonly projectRoot: string;
  /** New project entity */
  readonly project: Project;
  /** New project database path */
  readonly projectDbPath: string;
  /** Original project name from the archive */
  readonly originalProjectName: string;
  /** Operation duration in milliseconds */
  readonly durationMs: number;
}

// ---- Project Import Service ----

/**
 * Project Import Service
 *
 * Imports a .hrproj archive as a new independent project with a new UUID.
 */
export class ProjectImportService {
  private readonly archiveService: ArchiveService;
  private readonly manifestService: ProjectManifestService;
  private readonly pathResolver: ProjectPathResolver;
  private readonly operationLock: ProjectOperationLock;
  private readonly importContributors: ProjectImportContributor[] = [];
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.archiveService = new ArchiveService(logger);
    this.manifestService = new ProjectManifestService(logger);
    this.pathResolver = new ProjectPathResolver(logger);
    this.operationLock = new ProjectOperationLock(logger, true);
    this.logger = logger;
  }

  /** Register an import contributor (for M04+ extension) */
  registerImportContributor(contributor: ProjectImportContributor): void {
    this.importContributors.push(contributor);
    this.logger?.debug('projectImport.contributorRegistered', { name: contributor.name });
  }

  /**
   * Import a project from a .hrproj archive.
   *
   * @param input - Import input
   * @returns Import result
   * @throws HairuiboError if import fails
   */
  async importProject(input: ProjectImportInput): Promise<ProjectImportResult> {
    const { archivePath, targetParent, newName, appVersion, registryDb } = input;
    const startTime = Date.now();

    // 1. Validate archive exists
    if (!existsSync(archivePath)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_IMPORT_FAILED,
        `Archive file not found: ${archivePath}`,
        { archivePath },
      );
    }

    // 2. Generate new UUID
    const newProjectId = randomUUID();

    // 3. Create staging directory
    const stagingDir = join(targetParent, `.import-staging-${newProjectId}`);
    try {
      mkdirSync(stagingDir, { recursive: true });
    } catch (error: unknown) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_IMPORT_FAILED,
        `Failed to create staging directory: ${error instanceof Error ? error.message : String(error)}`,
        { stagingDir },
      );
    }

    // Acquire operation lock
    const lockResult = this.operationLock.acquire(newProjectId, 'IMPORT');
    if (!lockResult.acquired) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot import: locked: ${lockResult.conflictingLock?.operationType ?? 'unknown'}`,
        { newProjectId },
      );
    }

    let newProject: Project | null;

    try {
      // 4. Extract archive with security checks
      await this.archiveService.extractArchive(archivePath, stagingDir, {
        expectedAppVersion: appVersion,
        verifyHashes: true,
        forbidExecutables: true,
        logger: this.logger,
      });

      // 5. Read original manifest
      const originalManifest = this.manifestService.readManifest(stagingDir);
      if (originalManifest === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
          'Imported archive does not contain a valid project manifest',
          { archivePath, stagingDir },
        );
      }

      const originalProjectName = originalManifest.projectName;
      const finalName = newName ?? originalProjectName;

      // 6. Open extracted DB, update project UUID
      let client: DatabaseClient | null = null;

      try {
        client = new DatabaseClient({
          scope: DATABASE_SCOPES.PROJECT,
          directoryPath: stagingDir,
          logger: this.logger,
        });
        client.connect();
        const db = client.getDb();

        // Run migrations
        const migrationRunner = new MigrationRunner({ logger: this.logger });
        const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
        const migrationResult = migrationRunner.run(db, migrations);
        if (migrationResult.errors.length > 0) {
          throw new Error(`Project migration failed: ${migrationResult.errors[0]?.message}`);
        }

        // Read original project
        const projectRepo = new ProjectRepository(db);
        const originalProject = projectRepo.findById(originalManifest.projectId);

        if (originalProject === null) {
          throw new Error('Archive manifest project is missing from database');
        }

        // Create new project with new UUID
        // storagePath is set to the new target root (path source-of-truth: Import rewrites storagePath)
        const targetRoot = join(targetParent, newProjectId);
        const createInput: CreateProjectInput = {
          name: finalName,
          type: originalProject.type,
          description: originalProject.description ?? undefined,
          storagePath: targetRoot,
          aspectRatio: originalProject.aspectRatio ?? undefined,
          resolutionWidth: originalProject.resolutionWidth ?? undefined,
          resolutionHeight: originalProject.resolutionHeight ?? undefined,
          targetDurationSec: originalProject.targetDurationSec ?? undefined,
          targetEpisodeCount: originalProject.targetEpisodeCount ?? undefined,
          projectFormatVersion: originalProject.projectFormatVersion,
          metadata: originalProject.metadata ?? undefined,
        };

        newProject = projectRepo.create(createInput);
        // Override id to newProjectId
        db.prepare(`UPDATE t_project SET id = ? WHERE id = ?`).run(newProjectId, newProject.id);
        newProject = assertDefined(
          projectRepo.findById(newProjectId),
          'Expected defined value (projectRepo.findById(newProjectId)) in project-import-service.ts',
        );

        db.prepare(
          'UPDATE t_project_ai_settings SET id = ?, project_id = ? WHERE project_id = ?',
        ).run(randomUUID(), newProjectId, originalManifest.projectId);

        // Run import contributors (M04+ extension)
        for (const contributor of this.importContributors) {
          await contributor.prepareImport?.(originalManifest.projectId, stagingDir, db);
        }
        const remap = createProjectLifecycleRemap(
          db,
          originalManifest.projectId,
          newProjectId,
          this.importContributors,
        );
        for (const contributor of this.importContributors) {
          try {
            await contributor.contributeImport(
              originalManifest.projectId,
              newProjectId,
              stagingDir,
              db,
              remap,
            );
          } catch (error: unknown) {
            this.logger?.warn('projectImport.contributorFailed', {
              name: contributor.name,
              error: error instanceof Error ? error.message : String(error),
            });
            // Import contributor failure causes import rollback
            throw new HairuiboError(
              PROJECT_ERROR_CODES.PROJECT_IMPORT_FAILED,
              `Import contributor "${contributor.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
              { contributorName: contributor.name, newProjectId },
            );
          }
        }

        for (const contributor of this.importContributors) {
          if (
            contributor.validateImport &&
            !(await contributor.validateImport(newProjectId, stagingDir, db))
          ) {
            throw new Error(`Import validator "${contributor.name}" rejected staged data`);
          }
        }
        finalizeProjectRekey(db, originalManifest.projectId, newProjectId);

        // Write new manifest
        const newManifest = this.manifestService.createManifestFromProject(newProject);
        this.manifestService.writeManifest(stagingDir, newManifest);

        client.disconnect();
        client = null;
      } catch (error: unknown) {
        if (client !== null) {
          try {
            client.dispose();
          } catch {
            /* best-effort */
          }
        }
        if (error instanceof HairuiboError) {
          throw error;
        }
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_IMPORT_FAILED,
          `Failed to process imported DB: ${error instanceof Error ? error.message : String(error)}`,
          { archivePath },
        );
      }

      // 7. Commit staging → target
      const targetRoot = join(targetParent, newProjectId);

      // Collision check
      if (existsSync(targetRoot)) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_PATH_CONFLICT,
          `Target directory already exists: ${targetRoot}`,
          { targetRoot, newProjectId },
        );
      }

      try {
        const { renameSync } = require('node:fs') as typeof import('node:fs');
        renameSync(stagingDir, targetRoot);
      } catch (error: unknown) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_IMPORT_FAILED,
          `Failed to commit staging directory: ${error instanceof Error ? error.message : String(error)}`,
          { stagingDir, targetRoot, newProjectId },
        );
      }

      // 8. Register in AppRegistry (if provided)
      if (registryDb) {
        try {
          const registryRepo = new RegisteredProjectRepository(registryDb);
          registryRepo.create({
            projectId: newProjectId,
            projectPath: targetRoot,
            lastKnownStatus: 'active',
          });
        } catch (error: unknown) {
          this.logger?.warn('projectImport.registryFailed', {
            newProjectId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      const durationMs = Date.now() - startTime;

      this.logger?.info('projectImport.completed', {
        newProjectId,
        targetRoot,
        originalProjectName,
        durationMs,
      });

      return {
        projectId: newProjectId,
        projectRoot: targetRoot,
        project: newProject,
        projectDbPath: this.pathResolver.getProjectDbPath(targetRoot),
        originalProjectName,
        durationMs,
      };
    } catch (error: unknown) {
      // Clean up staging on failure
      try {
        if (existsSync(stagingDir)) {
          rmSync(stagingDir, { recursive: true, force: true });
        }
      } catch {
        /* best-effort */
      }

      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_IMPORT_FAILED,
        `Failed to import project: ${error instanceof Error ? error.message : String(error)}`,
        { archivePath, newProjectId },
      );
    } finally {
      this.operationLock.release(
        newProjectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-import-service.ts',
        ).operationId,
      );
    }
  }
}
