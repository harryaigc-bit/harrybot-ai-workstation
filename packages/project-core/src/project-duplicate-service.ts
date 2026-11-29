/**
 * Project Duplicate Service
 *
 * Creates an independent clone of a project with a new UUID.
 *
 * Source: Project A / UUID-A
 * Target: Project B / UUID-B
 *
 * M03 correctly clones:
 * - Project (with new UUID)
 * - ProjectAISettings (remapped to new UUID)
 * - Core project-owned files
 * - Project manifest (with new UUID)
 *
 * Requirements:
 * 1. Target gets new Project UUID
 * 2. Source is NOT modified
 * 3. ProjectAISettings.projectId remapped to new UUID
 * 4. Manifest uses new UUID
 * 5. Registry adds new Project
 * 6. temp/logs NOT blindly copied as real data
 * 7. backups NOT copied into Project
 * 8. Failure: rollback target only
 * 9. New Project can independently Open/Rename/Delete
 *
 * Extension point: ProjectCloneContributor for M04+
 */

import { existsSync, rmSync, cpSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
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
import { snapshotProjectDatabase } from './project-database-snapshot';
import { finalizeProjectRekey } from './project-lifecycle-rekey';
import {
  createProjectLifecycleRemap,
  type ProjectLifecycleRemap,
  type ProjectRemapTable,
} from './project-lifecycle-remap';

// ---- Duplicate Input ----

/** Input for duplicating a project */
export interface ProjectDuplicateInput {
  /** Source project UUID */
  readonly sourceProjectId: string;
  /** Source project root path */
  readonly sourceProjectRoot: string;
  /** New project name (defaults to "Source Name (Copy)") */
  readonly newName?: string;
  /** Parent directory for the new project (defaults to same as source) */
  readonly targetParent?: string;
  /** Registry DB connection (for registering new project) */
  readonly registryDb?: Database.Database;
}

// ---- Duplicate Result ----

/** Result of a successful project duplication */
export interface ProjectDuplicateResult {
  /** New project UUID */
  readonly projectId: string;
  /** New project root path */
  readonly projectRoot: string;
  /** New project entity */
  readonly project: Project;
  /** New project database path */
  readonly projectDbPath: string;
  /** Operation duration in milliseconds */
  readonly durationMs: number;
}

// ---- Clone Contributor (Extension Point for M04+) ----

/**
 * Extension point for M04+ modules to contribute to project cloning.
 * M03 does NOT import future modules — they register contributors.
 */
export interface ProjectCloneContributor {
  /** Unique contributor name */
  readonly name: string;
  readonly remapTables?: readonly ProjectRemapTable[];
  /** Clone module-specific data from source to target project */
  contributeClone(
    sourceProjectId: string,
    sourceRoot: string,
    targetProjectId: string,
    targetRoot: string,
    targetDb: Database.Database,
  ): Promise<void> | void;
  /** Remap project references after clone */
  remapProjectReferences?(
    sourceProjectId: string,
    targetProjectId: string,
    targetDb: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> | void;
  /** Validate cloned data */
  validateClone?(
    targetProjectId: string,
    targetRoot: string,
    targetDb: Database.Database,
  ): Promise<boolean> | boolean;
}

// ---- Project Duplicate Service ----

/**
 * Project Duplicate Service
 *
 * Creates an independent clone of a project with a new UUID.
 */
export class ProjectDuplicateService {
  private readonly manifestService: ProjectManifestService;
  private readonly pathResolver: ProjectPathResolver;
  private readonly operationLock: ProjectOperationLock;
  private readonly cloneContributors: ProjectCloneContributor[] = [];
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.manifestService = new ProjectManifestService(logger);
    this.pathResolver = new ProjectPathResolver(logger);
    this.operationLock = new ProjectOperationLock(logger);
    this.logger = logger;
  }

  /** Register a clone contributor (for M04+ extension) */
  registerCloneContributor(contributor: ProjectCloneContributor): void {
    this.cloneContributors.push(contributor);
    this.logger?.debug('projectDuplicate.contributorRegistered', { name: contributor.name });
  }

  /**
   * Run every clone contributor's copy + ID-remap steps.
   *
   * A failure is fatal: remap steps re-key every project-owned entity, so continuing past
   * one would leave a partially remapped clone (orphan children / leaked source ids). The
   * caller wraps this in a staging transaction and discards the staging copy on throw.
   */
  private async runCloneContributors(
    sourceProjectId: string,
    sourceProjectRoot: string,
    newProjectId: string,
    stagingRoot: string,
    db: Database.Database,
  ): Promise<void> {
    for (const contributor of this.cloneContributors) {
      try {
        await contributor.contributeClone(
          sourceProjectId,
          sourceProjectRoot,
          newProjectId,
          stagingRoot,
          db,
        );
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger?.error('projectDuplicate.contributorFailed', {
          name: contributor.name,
          error: message,
        });
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED,
          `Clone contributor "${contributor.name}" failed: ${message}`,
          { contributorName: contributor.name, sourceProjectId, newProjectId },
        );
      }
    }
    const remap = createProjectLifecycleRemap(
      db,
      sourceProjectId,
      newProjectId,
      this.cloneContributors,
    );
    for (const contributor of this.cloneContributors) {
      try {
        await contributor.remapProjectReferences?.(sourceProjectId, newProjectId, db, remap);
      } catch (error: unknown) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED,
          `Clone contributor "${contributor.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
          { contributorName: contributor.name, sourceProjectId, newProjectId },
        );
      }
    }
    for (const contributor of this.cloneContributors) {
      if (
        contributor.validateClone &&
        !(await contributor.validateClone(newProjectId, stagingRoot, db))
      ) {
        throw new Error(`Clone validator "${contributor.name}" rejected staged data`);
      }
    }
  }

  /**
   * Duplicate a project with a new UUID.
   *
   * @param input - Duplicate input
   * @returns Duplicate result
   * @throws HairuiboError if duplication fails
   */
  async duplicate(input: ProjectDuplicateInput): Promise<ProjectDuplicateResult> {
    const { sourceProjectId, sourceProjectRoot, newName, targetParent, registryDb } = input;
    const startTime = Date.now();

    // 1. Acquire operation lock on source
    const lockResult = this.operationLock.acquire(sourceProjectId, 'DUPLICATE');
    if (!lockResult.acquired) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot duplicate: source project is locked: ${lockResult.conflictingLock?.operationType ?? 'unknown'}`,
        { projectId: sourceProjectId },
      );
    }

    // 2. Generate new UUID
    const newProjectId = randomUUID();

    // 3. Resolve target parent directory (default: same parent as source)
    const parentDir = targetParent ?? join(sourceProjectRoot, '..');
    const targetRoot = join(parentDir, newProjectId);

    // 4. Collision check
    if (existsSync(targetRoot)) {
      this.operationLock.release(
        sourceProjectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-duplicate-service.ts',
        ).operationId,
      );
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_CONFLICT,
        `Target directory already exists: ${targetRoot}`,
        { targetRoot, newProjectId },
      );
    }

    // 5. Create staging directory
    const stagingRoot = `${targetRoot}.staging`;
    try {
      this.pathResolver.ensureProjectDirectories(stagingRoot);
    } catch (error: unknown) {
      this.operationLock.release(
        sourceProjectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-duplicate-service.ts',
        ).operationId,
      );
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED,
        `Failed to create staging directory: ${error instanceof Error ? error.message : String(error)}`,
        { stagingRoot, newProjectId },
      );
    }

    let newProject: Project | null;
    let client: DatabaseClient | null = null;

    try {
      // 7. Copy core files (excluding temp, logs, backups)
      try {
        // Copy project.db
        const sourceDbPath = this.pathResolver.getProjectDbPath(sourceProjectRoot);
        await snapshotProjectDatabase(
          sourceDbPath,
          join(stagingRoot, 'project.db'),
          undefined,
          this.logger,
        );

        // Copy assets and workflows directories if they exist
        for (const subdir of ['assets', 'workflows']) {
          const sourceSubdir = join(sourceProjectRoot, subdir);
          if (existsSync(sourceSubdir)) {
            cpSync(sourceSubdir, join(stagingRoot, subdir), { recursive: true, force: true });
          }
        }

        // Do NOT copy: temp/, logs/, backups/
      } catch (error: unknown) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED,
          `Failed to copy project files: ${error instanceof Error ? error.message : String(error)}`,
          { sourceProjectRoot, stagingRoot, newProjectId },
        );
      }

      // 8. Open target DB and update project data
      client = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: stagingRoot,
        logger: this.logger,
      });
      client.connect();
      const db = client.getDb();

      // Run migrations on the copied DB
      const migrationRunner = new MigrationRunner({ logger: this.logger });
      const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
      const migrationResult = migrationRunner.run(db, migrations);
      if (migrationResult.errors.length > 0) {
        throw new Error(`Project migration failed: ${migrationResult.errors[0]?.message}`);
      }

      // Update the project record with new UUID
      const projectRepo = new ProjectRepository(db);
      // Read authored project fields from the same snapshot as its owner facts.
      const sourceProject = projectRepo.findById(sourceProjectId);
      if (sourceProject === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
          `Source project not found: ${sourceProjectId}`,
          { sourceProjectId },
        );
      }

      // Insert new project with new UUID
      const newProjectName = newName ?? `${sourceProject.name} (Copy)`;
      const createInput: CreateProjectInput = {
        name: newProjectName,
        type: sourceProject.type,
        description: sourceProject.description ?? undefined,
        storagePath: targetRoot,
        aspectRatio: sourceProject.aspectRatio ?? undefined,
        resolutionWidth: sourceProject.resolutionWidth ?? undefined,
        resolutionHeight: sourceProject.resolutionHeight ?? undefined,
        targetDurationSec: sourceProject.targetDurationSec ?? undefined,
        targetEpisodeCount: sourceProject.targetEpisodeCount ?? undefined,
        projectFormatVersion: sourceProject.projectFormatVersion,
        metadata: sourceProject.metadata ?? undefined,
      };

      newProject = projectRepo.create(createInput);
      // Override the id to our newProjectId (create generates its own)
      db.prepare(`UPDATE t_project SET id = ? WHERE id = ?`).run(newProjectId, newProject.id);
      newProject = assertDefined(
        projectRepo.findById(newProjectId),
        'Expected defined value (projectRepo.findById(newProjectId)) in project-duplicate-service.ts',
      );

      // Retain every settings column and timestamp while changing only identity.
      db.prepare(
        'UPDATE t_project_ai_settings SET id = ?, project_id = ? WHERE project_id = ?',
      ).run(randomUUID(), newProjectId, sourceProjectId);

      // 9. Run clone contributors (M04+ extension). A contributor failure (e.g. an ID-remap
      //    that detects an FK violation) is FATAL: continuing would commit a half-remapped
      //    clone with orphan rows / leaked source ids. Throwing rolls into the outer catch,
      //    which discards the staging copy (mirrors the Import service's atomic behaviour).
      await this.runCloneContributors(
        sourceProjectId,
        sourceProjectRoot,
        newProjectId,
        stagingRoot,
        db,
      );

      finalizeProjectRekey(db, sourceProjectId, newProjectId);

      // 10. Write new manifest
      const manifest = this.manifestService.createManifestFromProject(newProject);
      this.manifestService.writeManifest(stagingRoot, manifest);

      // 11. Verify
      const verifyProject = projectRepo.findById(newProjectId);
      if (verifyProject === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED,
          'New project not found in DB after insert',
          { newProjectId },
        );
      }

      // 12. Close DB and commit staging
      client.disconnect();
      client = null;

      try {
        renameSync(stagingRoot, targetRoot);
      } catch (error: unknown) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED,
          `Failed to commit staging directory: ${error instanceof Error ? error.message : String(error)}`,
          { stagingRoot, targetRoot, newProjectId },
        );
      }

      // 13. Register in AppRegistry (if registryDb provided)
      if (registryDb) {
        try {
          const registryRepo = new RegisteredProjectRepository(registryDb);
          registryRepo.create({
            projectId: newProjectId,
            projectPath: targetRoot,
            lastKnownStatus: 'active',
          });
        } catch (error: unknown) {
          this.logger?.warn('projectDuplicate.registryFailed', {
            newProjectId,
            error: error instanceof Error ? error.message : String(error),
          });
          // Registry failure is not critical - project is still created
        }
      }

      const durationMs = Date.now() - startTime;

      this.logger?.info('projectDuplicate.completed', {
        sourceProjectId,
        newProjectId,
        targetRoot,
        durationMs,
      });

      return {
        projectId: newProjectId,
        projectRoot: targetRoot,
        project: newProject,
        projectDbPath: this.pathResolver.getProjectDbPath(targetRoot),
        durationMs,
      };
    } catch (error: unknown) {
      // Cleanup on failure
      this.logger?.error('projectDuplicate.failed', {
        sourceProjectId,
        newProjectId,
        targetRoot,
        error: error instanceof Error ? error.message : String(error),
      });

      // Close DB if still open
      if (client !== null) {
        try {
          client.dispose();
        } catch {
          /* best-effort */
        }
      }

      // Clean up staging
      try {
        if (existsSync(stagingRoot)) {
          rmSync(stagingRoot, { recursive: true, force: true });
        }
      } catch {
        /* best-effort */
      }
      // Clean up target if somehow created
      try {
        if (existsSync(targetRoot)) {
          rmSync(targetRoot, { recursive: true, force: true });
        }
      } catch {
        /* best-effort */
      }

      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED,
        `Failed to duplicate project: ${error instanceof Error ? error.message : String(error)}`,
        { sourceProjectId, newProjectId },
      );
    } finally {
      // Release operation lock
      this.operationLock.release(
        sourceProjectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-duplicate-service.ts',
        ).operationId,
      );
    }
  }
}
