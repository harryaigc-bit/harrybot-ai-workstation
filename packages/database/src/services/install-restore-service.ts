import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  readdirSync,
  copyFileSync,
  statSync,
} from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { BackupService } from './backup-service';
import { ArchiveService } from './archive-service';
export type InstallState =
  | 'idle'
  | 'staging'
  | 'validating'
  | 'switching'
  | 'completing'
  | 'rolling-back'
  | 'completed'
  | 'failed';
export interface InstallProgress {
  readonly state: InstallState;
  readonly targetDir: string;
  readonly stagingDir: string;
  readonly totalItems: number;
  readonly processedItems: number;
  readonly percentComplete: number;
  readonly startedAt: string;
  readonly error?: string;
}
export interface InstallOptions {
  readonly validate?: boolean;
  readonly createBackup?: boolean;
  readonly logger?: ILogger;
}
export interface InstallResult {
  readonly success: boolean;
  readonly targetDir: string;
  readonly stagingDir: string;
  readonly itemsInstalled: number;
  readonly durationMs: number;
  readonly rolledBack: boolean;
  readonly error?: string;
}
export interface RestoreOptions {
  readonly createPreBackup?: boolean;
  readonly validateHash?: boolean;
  readonly logger?: ILogger;
}
export interface RestoreResult {
  readonly success: boolean;
  readonly targetDir: string;
  readonly backupFilePath: string;
  readonly durationMs: number;
  readonly error?: string;
}
export class InstallRestoreService {
  private readonly backup: BackupService;
  private readonly archive: ArchiveService;
  private readonly logger?: ILogger;
  private activeInstalls: Map<string, InstallProgress>;
  constructor(logger?: ILogger) {
    this.backup = new BackupService(logger);
    this.archive = new ArchiveService(logger);
    this.logger = logger;
    this.activeInstalls = new Map();
  }
  async install(
    sourceDir: string,
    targetDir: string,
    options: InstallOptions = {},
  ): Promise<InstallResult> {
    const { validate = true, createBackup = true, logger } = options;
    const log = logger ?? this.logger;
    const startTime = Date.now();
    if (!existsSync(sourceDir)) {
      throw new HairuiboError(
        DB_ERROR_CODES.INSTALL_STAGING_FAILED,
        `Source directory does not exist: ${sourceDir}`,
        { sourceDir },
      );
    }
    mkdirSync(dirname(targetDir), { recursive: true });
    const stagingDir = mkdtempSync(join(dirname(targetDir), '.staging-'));
    const progress: InstallProgress = {
      state: 'staging',
      targetDir,
      stagingDir,
      totalItems: 0,
      processedItems: 0,
      percentComplete: 0,
      startedAt: new Date().toISOString(),
    };
    this.activeInstalls.set(targetDir, progress);
    let rolledBack = false;
    try {
      log?.info('Staging files for installation', { sourceDir, stagingDir });
      mkdirSync(stagingDir, { recursive: true });
      const files = this.listFilesRecursive(sourceDir);
      this.updateInstallProgress(targetDir, { totalItems: files.length });
      let processed = 0;
      for (const filePath of files) {
        const relativePath = relative(sourceDir, filePath);
        const targetPath = join(stagingDir, relativePath);
        const targetFileDir = dirname(targetPath);
        if (!existsSync(targetFileDir)) {
          mkdirSync(targetFileDir, { recursive: true });
        }
        copyFileSync(filePath, targetPath);
        processed++;
        this.updateInstallProgress(targetDir, { processedItems: processed });
      }
      if (validate) {
        this.updateInstallProgress(targetDir, { state: 'validating' });
        log?.info('Validating staged files', { stagingDir });
        const validationResult = await this.validateStagedFiles(stagingDir, files, sourceDir);
        if (!validationResult) {
          throw new HairuiboError(
            DB_ERROR_CODES.INSTALL_VALIDATION_FAILED,
            'Staged files validation failed',
            { stagingDir },
          );
        }
      }
      if (createBackup && existsSync(targetDir)) {
        this.updateInstallProgress(targetDir, { state: 'switching' });
        log?.info('Creating backup before switch', { targetDir });
        const backupDir = join(dirname(targetDir), '.install-backups');
        const dbFile = this.findDbFile(targetDir);
        if (dbFile !== null) {
          await this.backup.createBackup(dbFile, backupDir, {
            type: 'manual',
            description: 'Pre-install backup',
            logger: log,
          });
        }
      }
      this.updateInstallProgress(targetDir, { state: 'switching' });
      log?.info('Switching staged files to target', { stagingDir, targetDir });
      const oldDir = stagingDir + '.previous';
      const replacing = existsSync(targetDir);
      if (replacing) renameSync(targetDir, oldDir);
      try {
        renameSync(stagingDir, targetDir);
      } catch (error) {
        if (replacing && !existsSync(targetDir)) renameSync(oldDir, targetDir);
        throw error;
      }
      if (replacing) {
        try {
          rmSync(oldDir, { recursive: true, force: true });
        } catch {
          log?.warn('Previous installation retained', {oldDir});
        }
      }
      this.updateInstallProgress(targetDir, { state: 'completed', percentComplete: 100 });
      const durationMs = Date.now() - startTime;
      log?.info('Installation completed', { targetDir, itemsInstalled: files.length, durationMs });
      return {
        success: true,
        targetDir,
        stagingDir,
        itemsInstalled: files.length,
        durationMs,
        rolledBack,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      log?.error('Installation failed, starting rollback', DB_ERROR_CODES.INSTALL_FAILED, {
        targetDir,
        error: message,
      });
      this.updateInstallProgress(targetDir, { state: 'rolling-back', error: message });
      rolledBack = await this.rollbackInstall(stagingDir, targetDir, log);
      this.updateInstallProgress(targetDir, { state: 'failed', error: message });
      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(DB_ERROR_CODES.INSTALL_FAILED, `Installation failed: ${message}`, {
        targetDir,
        stagingDir,
        rolledBack,
        error: message,
      });
    } finally {
      this.activeInstalls.delete(targetDir);
      if (existsSync(stagingDir)) {
        try {
          rmSync(stagingDir, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    }
  }
  async installFromArchive(
    archivePath: string,
    targetDir: string,
    options: InstallOptions = {},
  ): Promise<InstallResult> {
    const { logger } = options;
    const log = logger ?? this.logger;
    if (!existsSync(archivePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.INSTALL_STAGING_FAILED,
        `Archive file not found: ${archivePath}`,
        { archivePath },
      );
    }
    mkdirSync(dirname(targetDir), {recursive: true});
    const stagingDir = mkdtempSync(join(dirname(targetDir), '.staging-archive-'));
    log?.info('Extracting archive for installation', { archivePath, stagingDir });
    try {
      mkdirSync(stagingDir, { recursive: true });
      await this.archive.extractArchive(archivePath, stagingDir, {
        verifyHashes: true,
        forbidExecutables: true,
        logger: log,
      });
      const result = await this.install(stagingDir, targetDir, options);
      try {
        rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
      return result;
    } catch (error: unknown) {
      try {
        rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
      throw error;
    }
  }
  async restore(
    backupFilePath: string,
    targetDir: string,
    targetDbName: string = 'project.db',
    options: RestoreOptions = {},
  ): Promise<RestoreResult> {
    const { createPreBackup = true, validateHash = true, logger } = options;
    const log = logger ?? this.logger;
    const startTime = Date.now();
    if (!existsSync(backupFilePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.RESTORE_FAILED,
        `Backup file not found: ${backupFilePath}`,
        { backupFilePath },
      );
    }
    log?.info('Restoring from backup', { backupFilePath, targetDir });
    try {
      const targetDbPath = join(targetDir, targetDbName);
      if (createPreBackup && existsSync(targetDbPath)) {
        log?.debug('Creating pre-restore backup', { targetDbPath });
        try {
          const backupDir = join(targetDir, '.restore-backups');
          await this.backup.createBackup(targetDbPath, backupDir, {
            type: 'pre-restore',
            description: 'Pre-restore backup',
            logger: log,
          });
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          throw new HairuiboError(
            DB_ERROR_CODES.RESTORE_PRE_BACKUP_FAILED,
            `Pre-restore backup failed: ${message}`,
            { targetDbPath, error: message },
          );
        }
      }
      if (!existsSync(targetDir)) {
        mkdirSync(targetDir, { recursive: true });
      }
      await this.backup.restoreBackup(backupFilePath, targetDbPath, {
        createPreRestoreBackup: false, // Already created above
        verifyHash: validateHash,
        logger: log,
      });
      const durationMs = Date.now() - startTime;
      log?.info('Restore completed', { backupFilePath, targetDir, durationMs });
      return {
        success: true,
        targetDir,
        backupFilePath,
        durationMs,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(DB_ERROR_CODES.RESTORE_FAILED, `Restore failed: ${message}`, {
        backupFilePath,
        targetDir,
        error: message,
      });
    }
  }
  getInstallProgress(targetDir: string): InstallProgress | null {
    return this.activeInstalls.get(targetDir) ?? null;
  }
  private updateInstallProgress(targetDir: string, update: Partial<InstallProgress>): void {
    const current = this.activeInstalls.get(targetDir);
    if (current === undefined) return;
    const updated = { ...current, ...update };
    if (update.totalItems !== undefined && update.processedItems !== undefined) {
      updated.percentComplete =
        updated.totalItems > 0
          ? Math.round((updated.processedItems / updated.totalItems) * 100)
          : 0;
    }
    this.activeInstalls.set(targetDir, updated);
  }
  private listFilesRecursive(dir: string): string[] {
    const files: string[] = [];
    if (!existsSync(dir)) return files;
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...this.listFilesRecursive(fullPath));
      } else if (entry.isFile()) {
        files.push(fullPath);
      }
    }
    return files;
  }
  private async validateStagedFiles(
    stagingDir: string,
    files: string[],
    sourceDir: string,
  ): Promise<boolean> {
    for (const filePath of files) {
      const relativePath = relative(sourceDir, filePath);
      const stagedPath = join(stagingDir, relativePath);
      if (!existsSync(stagedPath)) {
        return false;
      }
      const sourceSize = statSync(filePath).size;
      const stagedSize = statSync(stagedPath).size;
      if (sourceSize !== stagedSize) {
        return false;
      }
    }
    return true;
  }
  private findDbFile(dir: string): string | null {
    if (!existsSync(dir)) return null;
    const entries = readdirSync(dir);
    const dbFile = entries.find((e) => e.endsWith('.db'));
    return dbFile !== undefined ? join(dir, dbFile) : null;
  }
  private async rollbackInstall(
    stagingDir: string,
    targetDir: string,
    log: ILogger | undefined,
  ): Promise<boolean> {
    try {
      if (existsSync(stagingDir)) {
        rmSync(stagingDir, { recursive: true, force: true });
      }
      log?.info('Install rollback completed', { stagingDir, targetDir });
      return true;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      log?.error('Install rollback failed', DB_ERROR_CODES.INSTALL_ROLLBACK_FAILED, {
        stagingDir,
        targetDir,
        error: message,
      });
      return false;
    }
  }
}
