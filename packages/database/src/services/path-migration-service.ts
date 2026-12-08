import { existsSync, mkdirSync, readdirSync, lstatSync, realpathSync, copyFileSync, rmSync } from 'node:fs';
import { join, relative, dirname, resolve, isAbsolute, sep } from 'node:path';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { Sha256Service } from './sha256-service';
import { BackupService } from './backup-service';
export type MigrationState =
  | 'idle'
  | 'locked'
  | 'copying'
  | 'verifying'
  | 'updating'
  | 'completing'
  | 'rolling-back'
  | 'completed'
  | 'failed';
export interface MigrationProgress {
  readonly state: MigrationState;
  readonly sourcePath: string;
  readonly targetPath: string;
  readonly totalFiles: number;
  readonly processedFiles: number;
  readonly percentComplete: number;
  readonly startedAt: string;
  readonly error?: string;
}
export interface MigrationOptions {
  readonly createBackup?: boolean;
  readonly verifyIntegrity?: boolean;
  readonly deleteSource?: boolean;
  readonly logger?: ILogger;
}
export interface PathMigrationResult {
  readonly success: boolean;
  readonly sourcePath: string;
  readonly targetPath: string;
  readonly filesMigrated: number;
  readonly durationMs: number;
  readonly rolledBack: boolean;
  readonly error?: string;
}
export class PathMigrationService {
  private readonly sha256: Sha256Service;
  private readonly backup: BackupService;
  private readonly logger?: ILogger;
  private activeMigrations: Map<string, MigrationProgress>;
  constructor(logger?: ILogger) {
    this.sha256 = new Sha256Service(logger);
    this.backup = new BackupService(logger);
    this.logger = logger;
    this.activeMigrations = new Map();
  }
  async migrate(
    sourcePath: string,
    targetPath: string,
    options: MigrationOptions = {},
  ): Promise<PathMigrationResult> {
    const { createBackup = true, verifyIntegrity = true, deleteSource = true, logger } = options;
    const log = logger ?? this.logger;
    const startTime = Date.now();
    if (!existsSync(sourcePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_MIGRATION_FAILED,
        `Source path does not exist: ${sourcePath}`,
        { sourcePath },
      );
    }
    if (lstatSync(sourcePath).isSymbolicLink()) throw new HairuiboError(DB_ERROR_CODES.PATH_MIGRATION_FAILED, '请选择真实的项目目录。');
    sourcePath = realpathSync(sourcePath);
    const destination = resolve(targetPath);
    let parent = dirname(destination);
    while (!existsSync(parent)) {
      const next = dirname(parent);
      if (next === parent) throw new HairuiboError(DB_ERROR_CODES.PATH_MIGRATION_FAILED, '目标卷不存在或无法访问。', { targetPath });
      parent = next;
    }
    const target = resolve(realpathSync(parent), relative(parent, destination));
    const child = relative(sourcePath, target);
    if (!child || (!isAbsolute(child) && child !== '..' && !child.startsWith('..' + sep)) || existsSync(target)) {
      throw new HairuiboError(DB_ERROR_CODES.PATH_MIGRATION_FAILED, '请选择独立、尚未占用的迁移目录。');
    }
    targetPath = target;
    if (this.activeMigrations.has(sourcePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_MIGRATION_IN_PROGRESS,
        `Migration already in progress for: ${sourcePath}`,
        { sourcePath },
      );
    }
    const progress: MigrationProgress = {
      state: 'locked',
      sourcePath,
      targetPath,
      totalFiles: 0,
      processedFiles: 0,
      percentComplete: 0,
      startedAt: new Date().toISOString(),
    };
    this.activeMigrations.set(sourcePath, progress);
    let rolledBack = false;
    let createdTarget = false;
    try {
      mkdirSync(dirname(targetPath), {recursive: true});
      mkdirSync(targetPath);
      createdTarget = true;
      if (createBackup) {
        log?.info('Creating pre-migration backup', { sourcePath });
        const backupDir = join(dirname(sourcePath), '.migration-backups');
        await this.backup.createBackup(join(sourcePath, 'project.db'), backupDir, {
          type: 'manual',
          description: 'Pre-migration backup',
          logger: log,
        });
      }
      const files = this.listFilesRecursive(sourcePath);
      this.updateProgress(sourcePath, { totalFiles: files.length, state: 'copying' });
      log?.info('Copying files', { sourcePath, targetPath, fileCount: files.length });
      const fileHashes = await this.copyFiles(sourcePath, targetPath, files);
      if (verifyIntegrity) {
        this.updateProgress(sourcePath, { state: 'verifying' });
        log?.info('Verifying integrity', { targetPath, fileCount: files.length });
        const verificationOk = await this.verifyIntegrity(targetPath, fileHashes);
        if (!verificationOk) {
          throw new HairuiboError(
            DB_ERROR_CODES.PATH_MIGRATION_VERIFY_FAILED,
            'Integrity verification failed after copy',
            { sourcePath, targetPath },
          );
        }
      }
      this.updateProgress(sourcePath, { state: 'updating' });
      if (deleteSource) {
        this.updateProgress(sourcePath, { state: 'completing' });
        log?.info('Removing source directory', { sourcePath });
        try {
          rmSync(sourcePath, { recursive: true, force: true });
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          log?.warn('Failed to remove source directory', { sourcePath, error: message });
          // Non-fatal: migration succeeded, just cleanup failed
        }
      }
      this.updateProgress(sourcePath, { state: 'completed', percentComplete: 100 });
      const durationMs = Date.now() - startTime;
      log?.info('Migration completed', {
        sourcePath,
        targetPath,
        filesMigrated: files.length,
        durationMs,
      });
      return {
        success: true,
        sourcePath,
        targetPath,
        filesMigrated: files.length,
        durationMs,
        rolledBack,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      log?.error('Migration failed, starting rollback', DB_ERROR_CODES.PATH_MIGRATION_FAILED, {
        sourcePath,
        targetPath,
        error: message,
      });
      this.updateProgress(sourcePath, { state: 'rolling-back', error: message });
      rolledBack = createdTarget && await this.rollback(targetPath, sourcePath, log);
      this.updateProgress(sourcePath, { state: 'failed', error: message });
      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_MIGRATION_FAILED,
        `Migration failed: ${message}`,
        {
          sourcePath,
          targetPath,
          rolledBack,
          error: message,
        },
      );
    } finally {
      this.activeMigrations.delete(sourcePath);
    }
  }
  getProgress(sourcePath: string): MigrationProgress | null {
    const key = existsSync(sourcePath) ? realpathSync(sourcePath) : resolve(sourcePath);
    return this.activeMigrations.get(key) ?? null;
  }
  isMigrationInProgress(sourcePath: string): boolean {
    const progress = this.getProgress(sourcePath);
    return progress !== null && !['completed', 'failed'].includes(progress.state);
  }
  private updateProgress(sourcePath: string, update: Partial<MigrationProgress>): void {
    const current = this.activeMigrations.get(sourcePath);
    if (current === undefined) return;
    const updated = { ...current, ...update };
    if (update.totalFiles !== undefined && update.processedFiles !== undefined) {
      updated.percentComplete =
        updated.totalFiles > 0
          ? Math.round((updated.processedFiles / updated.totalFiles) * 100)
          : 0;
    }
    this.activeMigrations.set(sourcePath, updated);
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
      } else {
        throw new HairuiboError(DB_ERROR_CODES.PATH_MIGRATION_FAILED, '项目含有无法安全迁移的特殊文件。', { fullPath });
      }
    }
    return files;
  }
  private async copyFiles(
    sourcePath: string,
    targetPath: string,
    files: string[],
  ): Promise<Map<string, string>> {
    const hashes = new Map<string, string>();
    if (!existsSync(targetPath)) {
      mkdirSync(targetPath, { recursive: true });
    }
    let processed = 0;
    for (const filePath of files) {
      const relativePath = relative(sourcePath, filePath);
      const targetFilePath = join(targetPath, relativePath);
      const targetDir = dirname(targetFilePath);
      if (!existsSync(targetDir)) {
        mkdirSync(targetDir, { recursive: true });
      }
      copyFileSync(filePath, targetFilePath);
      const hash = await this.sha256.hashFile(filePath);
      hashes.set(relativePath, hash.hex);
      processed++;
      this.updateProgress(sourcePath, { processedFiles: processed });
    }
    return hashes;
  }
  private async verifyIntegrity(
    targetPath: string,
    expectedHashes: Map<string, string>,
  ): Promise<boolean> {
    for (const [relativePath, expectedHash] of expectedHashes) {
      const targetFilePath = join(targetPath, relativePath);
      if (!existsSync(targetFilePath)) {
        return false;
      }
      const actualHash = await this.sha256.hashFile(targetFilePath);
      if (actualHash.hex !== expectedHash) {
        return false;
      }
    }
    return true;
  }
  private async rollback(
    targetPath: string,
    sourcePath: string,
    log: ILogger | undefined,
  ): Promise<boolean> {
    try {
      if (existsSync(targetPath)) {
        rmSync(targetPath, { recursive: true, force: true });
      }
      log?.info('Rollback completed', { targetPath, sourcePath });
      return true;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      log?.error('Rollback failed', DB_ERROR_CODES.PATH_MIGRATION_ROLLBACK_FAILED, {
        targetPath,
        sourcePath,
        error: message,
      });
      return false;
    }
  }
}
