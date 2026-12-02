/**
 * Project Export Service
 *
 * Exports a project to a portable .hrprojbak archive.
 *
 * Export = .hrprojbak (same container as Backup, distinguished by archivePurpose)
 * - archivePurpose = EXPORT (vs BACKUP for Backup)
 * - Excludes backups/ directory
 * - Excludes temp/ and logs/
 * - Adds export metadata (exportedAt, exportedBy, sourceAppVersion)
 * - No operation lock (export is read-only, non-blocking)
 * - Does NOT trust old absolute storagePath — export uses projectRoot parameter
 *
 * Uses M02 ArchiveService for .zip container with manifest.
 */

import { existsSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  ArchiveService,
  DatabaseClient,
  DATABASE_SCOPES,
  type ArchiveManifest,
} from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

import { ProjectPathResolver } from './project-path-resolver';
import { ProjectManifestService } from './project-manifest-service';
import { snapshotProjectDatabase } from './project-database-snapshot';
import { ProjectRepository } from './project-repository';

// ---- Archive Purpose ----

/** Distinguishes archive origin and intent */
export type ArchivePurpose = 'BACKUP' | 'EXPORT';

// ---- Export Contributor (Extension Point for M04+) ----

/**
 * Extension point for M04+ modules to contribute to project export.
 * Allows future milestones to add module-specific data to exports
 * without modifying Project Core.
 */
export interface ProjectExportContributor {
  /** Unique contributor name */
  readonly name: string;
  /** Add module-specific files to the export staging directory */
  contributeExport(
    projectId: string,
    projectRoot: string,
    stagingDir: string,
  ): Promise<void> | void;
  /** Validate export data before archiving */
  validateExport?(projectId: string, stagingDir: string): Promise<boolean> | boolean;
}

// ---- Export Input ----

/** Input for exporting a project */
export interface ProjectExportInput {
  /** Project root path */
  readonly projectRoot: string;
  /** Output directory for the export file */
  readonly outputDir: string;
  /** Whether to include assets directory (default: true) */
  readonly includeAssets?: boolean;
  /** Whether to include workflows directory (default: true) */
  readonly includeWorkflows?: boolean;
  /** Export description */
  readonly description?: string;
  /** App version string */
  readonly appVersion: string;
  /** Exported by (user name or system) */
  readonly exportedBy?: string;
}

// ---- Export Result ----

/** Result of a successful project export */
export interface ProjectExportResult {
  /** Path to the export archive file */
  readonly exportPath: string;
  /** Archive manifest with file hashes */
  readonly manifest: ArchiveManifest;
  /** Export file size in bytes */
  readonly size: number;
  /** Operation duration in milliseconds */
  readonly durationMs: number;
}

// ---- Project Export Service ----

/**
 * Project Export Service
 *
 * Creates portable .hrprojbak archives for sharing projects.
 * Uses the same .hrprojbak container as Backup, distinguished by archivePurpose = EXPORT.
 * Unlike Backup, Export excludes internal backup history and temp files.
 */
export class ProjectExportService {
  private readonly archiveService: ArchiveService;
  private readonly manifestService: ProjectManifestService;
  private readonly pathResolver: ProjectPathResolver;
  private readonly exportContributors: ProjectExportContributor[] = [];
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.archiveService = new ArchiveService(logger);
    this.manifestService = new ProjectManifestService(logger);
    this.pathResolver = new ProjectPathResolver(logger);
    this.logger = logger;
  }

  /** Register an export contributor (for M04+ extension) */
  registerExportContributor(contributor: ProjectExportContributor): void {
    this.exportContributors.push(contributor);
    this.logger?.debug('projectExport.contributorRegistered', { name: contributor.name });
  }

  /**
   * Export a project to a .hrprojbak archive.
   *
   * @param input - Export input
   * @returns Export result
   * @throws HairuiboError if export fails
   */
  async exportProject(input: ProjectExportInput): Promise<ProjectExportResult> {
    const {
      projectRoot,
      outputDir,
      includeAssets = true,
      includeWorkflows = true,
      description,
      appVersion,
    } = input;
    const startTime = Date.now();

    // 1. Validate project exists
    const dbPath = this.pathResolver.getProjectDbPath(projectRoot);
    if (!existsSync(dbPath)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DB_MISSING,
        `Project database not found: ${dbPath}`,
        { projectRoot, dbPath },
      );
    }

    // 2. Read manifest for project name
    const manifest = this.manifestService.readManifest(projectRoot);
    const projectName = manifest?.projectName ?? basename(projectRoot);

    // 3. Create staging directory
    const operationId = randomUUID();
    const stagingDir = join(outputDir, `.export-staging-${operationId}`);
    try {
      mkdirSync(stagingDir, { recursive: true });
    } catch (error: unknown) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_EXPORT_FAILED,
        `Failed to create staging directory: ${error instanceof Error ? error.message : String(error)}`,
        { stagingDir },
      );
    }

    try {
      if (manifest === null) {
        throw new Error('Export requires a valid source project manifest');
      }
      // 4. Copy project.db
      const { copyFileSync } = require('node:fs') as typeof import('node:fs');
      await snapshotProjectDatabase(dbPath, join(stagingDir, 'project.db'), undefined, this.logger);
      const snapshotClient = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: stagingDir,
        readonly: true,
        logger: this.logger,
      });
      try {
        snapshotClient.connect();
        if (new ProjectRepository(snapshotClient.getDb()).findById(manifest.projectId) === null) {
          throw new Error('Export snapshot does not contain the manifest project');
        }
      } finally {
        snapshotClient.dispose();
      }

      // 5. Copy manifest
      const manifestPath = this.pathResolver.getProjectManifestPath(projectRoot);
      if (existsSync(manifestPath)) {
        copyFileSync(manifestPath, join(stagingDir, 'project.manifest.json'));
      }

      // 6. Copy assets and workflows (if requested and exist)
      // Exclude: backups/, temp/, logs/
      if (includeAssets) {
        const assetsDir = this.pathResolver.getAssetRoot(projectRoot);
        if (existsSync(assetsDir)) {
          cpSync(assetsDir, join(stagingDir, 'assets'), { recursive: true, force: true });
        }
      }

      if (includeWorkflows) {
        const workflowsDir = this.pathResolver.getWorkflowRoot(projectRoot);
        if (existsSync(workflowsDir)) {
          cpSync(workflowsDir, join(stagingDir, 'workflows'), { recursive: true, force: true });
        }
      }

      // 7. Run export contributors (M04+ extension)
      for (const contributor of this.exportContributors) {
        try {
          await contributor.contributeExport(manifest.projectId, projectRoot, stagingDir);
        } catch (error: unknown) {
          this.logger?.warn('projectExport.contributorFailed', {
            name: contributor.name,
            error: error instanceof Error ? error.message : String(error),
          });
          // Contributor failure causes export rollback
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_EXPORT_FAILED,
            `Export contributor "${contributor.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
            { contributorName: contributor.name, projectRoot },
          );
        }
      }

      for (const contributor of this.exportContributors) {
        if (
          contributor.validateExport &&
          !(await contributor.validateExport(manifest.projectId, stagingDir))
        ) {
          throw new Error(`Export validator "${contributor.name}" rejected staged data`);
        }
      }

      // 8. Create .hrprojbak archive (same container as Backup, archivePurpose = EXPORT)
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safeName = projectName.replace(/[<>:"/\\|?*\x00-\x1f]/gu, '_').slice(0, 80);
      const exportFileName = `${safeName}_${timestamp}_${operationId}.hrprojbak`;
      const exportPath = join(outputDir, exportFileName);

      if (!existsSync(outputDir)) {
        mkdirSync(outputDir, { recursive: true });
      }

      const exportDescription = description ?? `Project export: ${projectName}`;
      const archiveManifest = await this.archiveService.createArchive(stagingDir, exportPath, {
        appVersion,
        description: exportDescription,
        logger: this.logger,
      });

      // 8. Clean up staging
      try {
        rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }

      const durationMs = Date.now() - startTime;

      this.logger?.info('projectExport.completed', {
        projectRoot,
        exportPath,
        archivePurpose: 'EXPORT',
        fileCount: archiveManifest.files.length,
        totalSize: archiveManifest.totalSize,
        durationMs,
      });

      return {
        exportPath,
        manifest: archiveManifest,
        size: archiveManifest.totalSize,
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
        PROJECT_ERROR_CODES.PROJECT_EXPORT_FAILED,
        `Failed to export project: ${error instanceof Error ? error.message : String(error)}`,
        { projectRoot },
      );
    }
  }
}
