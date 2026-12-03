/**
 * Backup Service
 *
 * Creates and restores database backups with integrity verification.
 * Supports both online backup (via better-sqlite3 backup API) and offline backup.
 *
 * WAL Mode Safety:
 * - Online backup (preferred): Uses better-sqlite3's db.backup() which performs
 *   a proper SQLite checkpoint, ensuring WAL data is included in the backup.
 * - Offline backup: Copies .db, .db-wal, and .db-shm files together.
 *   WARNING: Offline backup of a live WAL database may produce inconsistent results.
 *   Always prefer online backup when the database is connected.
 *
 * Features:
 * - Create backup of a .db file with SHA-256 verification
 * - Restore from backup with pre-restore validation
 * - Retention policy: keep N most recent, protect manual backups
 * - Metadata tracking (timestamp, size, hash, type)
 */

import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join, basename, extname, resolve } from 'node:path';
import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { Sha256Service } from './sha256-service';

/** Backup type */
export type BackupType = 'auto' | 'manual' | 'pre-restore';

/** WAL backup mode */
export type WALBackupMode = 'online' | 'offline';

/** Backup metadata stored alongside the backup file */
export interface BackupMetadata {
  /** Original database file name */
  readonly originalFileName: string;
  /** Backup type */
  readonly type: BackupType;
  /** Timestamp when backup was created (ISO 8601) */
  readonly createdAt: string;
  /** File size in bytes */
  readonly size: number;
  /** SHA-256 hash of the backup file */
  readonly sha256: string;
  /** Description or reason for the backup */
  readonly description: string;
  /** WAL backup mode used (online = db.backup(), offline = file copy) */
  readonly walBackupMode?: WALBackupMode;
  readonly auxiliarySha256?: Partial<Record<'-wal' | '-shm', string>>;
}

/** Options for creating a backup */
export interface BackupCreateOptions {
  /** Backup type (default: 'auto') */
  readonly type?: BackupType;
  /** Description or reason */
  readonly description?: string;
  /** Logger instance */
  readonly logger?: ILogger;
  /**
   * Connected database instance for online backup (WAL-safe).
   * When provided, uses db.backup() API which properly checkpoints WAL data.
   * When omitted, falls back to offline file-copy (may be inconsistent for live WAL databases).
   */
  readonly db?: Database.Database;
}

/** Options for restoring from backup */
export interface BackupRestoreOptions {
  /** Whether to create a pre-restore backup (default: true) */
  readonly createPreRestoreBackup?: boolean;
  /** Whether to verify hash before restore (default: true) */
  readonly verifyHash?: boolean;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Retention policy for automatic cleanup */
export interface RetentionPolicy {
  /** Maximum number of auto backups to keep (default: 5) */
  readonly maxAutoBackups?: number;
  /** Whether to protect manual backups from cleanup (default: true) */
  readonly protectManualBackups?: boolean;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Backup file info with metadata */
export interface BackupInfo {
  /** Full path to the backup file */
  readonly filePath: string;
  /** Metadata file path */
  readonly metadataPath: string;
  /** Backup metadata (null if metadata file is missing/corrupt) */
  readonly metadata: BackupMetadata | null;
}

/**
 * Backup Service
 *
 * Manages database file backups with integrity verification.
 */
export class BackupService {
  private readonly sha256: Sha256Service;
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.sha256 = new Sha256Service(logger);
    this.logger = logger;
  }

  /**
   * Create a backup of a database file.
   *
   * WAL-safe backup strategy:
   * - If `options.db` is provided (online mode): Uses better-sqlite3's db.backup()
   *   which performs a proper SQLite checkpoint, ensuring all WAL data is included.
   * - If `options.db` is omitted (offline mode): Copies .db, .db-wal, and .db-shm
   *   files together. WARNING: This may be inconsistent if the database is live.
   *
   * @param dbFilePath - Path to the database file
   * @param backupDir - Directory to store backups
   * @param options - Backup options
   * @returns Backup info with metadata
   */
  async createBackup(
    dbFilePath: string,
    backupDir: string,
    options: BackupCreateOptions = {},
  ): Promise<BackupInfo> {
    const { type = 'auto', description = '', logger, db } = options;
    const log = logger ?? this.logger;

    // Validate source file exists
    if (!existsSync(dbFilePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.BACKUP_FAILED,
        `Database file not found: ${dbFilePath}`,
        { path: dbFilePath },
      );
    }

    // Ensure backup directory exists
    if (!existsSync(backupDir)) {
      mkdirSync(backupDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const originalName = basename(dbFilePath, extname(dbFilePath));
    const backupFileName = `${originalName}_${timestamp}_${randomUUID()}.db`;
    const backupFilePath = join(backupDir, backupFileName);
    const metadataFilePath = join(backupDir, `${backupFileName}.meta.json`);

    log?.debug('Creating backup', { dbFilePath, backupFilePath, type });

    try {
      let walBackupMode: WALBackupMode;

      if (db !== undefined) {
        // Online backup: use better-sqlite3's backup API (WAL-safe)
        // db.backup() performs a proper checkpoint and creates a consistent snapshot
        log?.debug('Using online backup (db.backup()) for WAL safety', { dbFilePath });
        await db.backup(backupFilePath);
        walBackupMode = 'online';
      } else {
        // Offline backup: copy .db file + WAL auxiliary files if they exist
        log?.debug(
          'Using offline backup (file copy) — may be inconsistent for live WAL databases',
          { dbFilePath },
        );
        copyFileSync(dbFilePath, backupFilePath);
        // Copy WAL auxiliary files if they exist (.db-wal and .db-shm)
        this.copyWalAuxFiles(dbFilePath, backupFilePath);
        walBackupMode = 'offline';
      }

      // Compute hash of backup
      const hashResult = await this.sha256.hashFile(backupFilePath);
      const fileSize = statSync(backupFilePath).size;

      // Create metadata
      const metadata: BackupMetadata = {
        originalFileName: basename(dbFilePath),
        type,
        createdAt: new Date().toISOString(),
        size: fileSize,
        sha256: hashResult.hex,
        auxiliarySha256: await this.hashAuxiliaryFiles(backupFilePath),
        description,
        walBackupMode,
      };

      // Write metadata sidecar
      const metadataJson = JSON.stringify(metadata, null, 2);
      const { writeFileSync: writeMeta } = require('node:fs') as typeof import('node:fs');
      writeMeta(metadataFilePath, metadataJson, 'utf-8');

      log?.info('Backup created', { backupFilePath, type, size: fileSize, walBackupMode });

      return {
        filePath: backupFilePath,
        metadataPath: metadataFilePath,
        metadata,
      };
    } catch (error: unknown) {
      // Cleanup on failure
      if (existsSync(backupFilePath)) {
        try {
          unlinkSync(backupFilePath);
        } catch {
          /* ignore cleanup errors */
        }
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(DB_ERROR_CODES.BACKUP_FAILED, `Failed to create backup: ${message}`, {
        dbFilePath,
        error: message,
      });
    }
  }

  /**
   * Restore a database from a backup.
   *
   * Verifies the backup hash, optionally creates a pre-restore backup,
   * then copies the backup file to the target location.
   *
   * WAL Safety:
   * - Before restore: Removes any stale .db-wal/.db-shm at the target to
   *   prevent corruption from WAL replay against mismatched data.
   * - After restore: Copies .db-wal/.db-shm from the backup if present
   *   (offline backups include these files for data consistency).
   * - Online backups (db.backup()) produce standalone .db files without
   *   WAL auxiliary files, so no extra files are copied.
   *
   * IMPORTANT: The target database must be disconnected before restore.
   * Restoring to a live WAL database will cause corruption.
   *
   * @param backupFilePath - Path to the backup .db file
   * @param targetDbPath - Path where the database should be restored
   * @param options - Restore options
   */
  async restoreBackup(
    backupFilePath: string,
    targetDbPath: string,
    options: BackupRestoreOptions = {},
  ): Promise<void> {
    const { createPreRestoreBackup = true, verifyHash = true, logger } = options;
    const log = logger ?? this.logger;

    // Validate backup file exists
    if (!existsSync(backupFilePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.BACKUP_NOT_FOUND,
        `Backup file not found: ${backupFilePath}`,
        { path: backupFilePath },
      );
    }

    log?.debug('Restoring backup', { backupFilePath, targetDbPath });

    // Read and verify metadata
    const metadata = this.readMetadata(backupFilePath);
    if (metadata === null) {
      if (verifyHash)
        throw new HairuiboError(
          DB_ERROR_CODES.BACKUP_CORRUPTED,
          'Backup metadata is required to verify the checksum.',
          { backupFilePath },
        );
    } else if (verifyHash) {
      const hashResult = await this.sha256.hashFile(backupFilePath);
      if (hashResult.hex !== metadata.sha256) {
        throw new HairuiboError(
          DB_ERROR_CODES.BACKUP_CORRUPTED,
          `Backup hash mismatch: expected ${metadata.sha256}, got ${hashResult.hex}`,
          {
            backupFilePath,
            expected: metadata.sha256,
            actual: hashResult.hex,
          },
        );
      }
    }

    if (verifyHash && metadata) {
      const actual = await this.hashAuxiliaryFiles(backupFilePath);
      if (
        actual['-wal'] !== metadata.auxiliarySha256?.['-wal'] ||
        actual['-shm'] !== metadata.auxiliarySha256?.['-shm']
      ) {
        throw new HairuiboError(
          DB_ERROR_CODES.BACKUP_CORRUPTED,
          'Backup WAL or SHM checksum missing or mismatched.',
          { backupFilePath },
        );
      }
    }

    // Create pre-restore backup if target exists
    if (createPreRestoreBackup && existsSync(targetDbPath)) {
      const targetDir = join(targetDbPath, '..');
      log?.debug('Creating pre-restore backup', { targetDbPath });
      await this.createBackup(targetDbPath, join(targetDir, '.pre-restore-backups'), {
        type: 'pre-restore',
        description: 'Pre-restore backup',
        logger: log,
      });
    }

    try {
      // Ensure target directory exists
      const targetDir = join(targetDbPath, '..');
      if (!existsSync(targetDir)) {
        mkdirSync(targetDir, { recursive: true });
      }

      const parent = resolve(targetDir);
      const staging = mkdtempSync(join(parent, '.restore-'));
      const incoming = join(staging, 'incoming.db');
      const previous = join(staging, 'previous.db');
      const suffixes = ['', '-wal', '-shm'] as const;
      const moved: string[] = [];
      const installed: string[] = [];
      let retainStaging = false;
      try {
        copyFileSync(backupFilePath, incoming);
        this.copyWalAuxFiles(backupFilePath, incoming);
        for (const suffix of suffixes) {
          if (!existsSync(targetDbPath + suffix)) continue;
          renameSync(targetDbPath + suffix, previous + suffix);
          moved.push(suffix);
        }
        for (const suffix of suffixes) {
          if (!existsSync(incoming + suffix)) continue;
          renameSync(incoming + suffix, targetDbPath + suffix);
          installed.push(suffix);
        }
      } catch (error) {
        retainStaging = true;
        for (const suffix of installed.reverse()) unlinkSync(targetDbPath + suffix);
        for (const suffix of moved.reverse()) renameSync(previous + suffix, targetDbPath + suffix);
        retainStaging = false;
        throw error;
      } finally {
        if (retainStaging) log?.error('Restore rollback interrupted', DB_ERROR_CODES.BACKUP_RESTORE_FAILED, { staging });
        else if (dirname(staging) === parent && basename(staging).startsWith('.restore-')) {
          rmSync(staging, { recursive: true, force: true });
        }
      }

      log?.info('Backup restored', { backupFilePath, targetDbPath });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        DB_ERROR_CODES.BACKUP_RESTORE_FAILED,
        `Failed to restore backup: ${message}`,
        { backupFilePath, targetDbPath, error: message },
      );
    }
  }

  /**
   * List all backups in a directory.
   *
   * @param backupDir - Directory containing backups
   * @returns Array of backup info objects
   */
  listBackups(backupDir: string): BackupInfo[] {
    if (!existsSync(backupDir)) {
      return [];
    }

    const files = readdirSync(backupDir);
    const dbFiles = files.filter((f) => f.endsWith('.db'));

    return dbFiles
      .map((dbFile) => {
        const filePath = join(backupDir, dbFile);
        const metadataPath = join(backupDir, `${dbFile}.meta.json`);
        const metadata = this.readMetadata(filePath);
        return { filePath, metadataPath, metadata };
      })
      .sort((a, b) => {
        // Sort by creation time, newest first
        const timeA = a.metadata?.createdAt ?? '';
        const timeB = b.metadata?.createdAt ?? '';
        return timeB.localeCompare(timeA);
      });
  }

  /**
   * Apply retention policy to clean up old backups.
   *
   * Keeps the N most recent auto backups, protects manual backups.
   *
   * @param backupDir - Directory containing backups
   * @param policy - Retention policy
   * @returns Number of backups removed
   */
  applyRetentionPolicy(backupDir: string, policy: RetentionPolicy = {}): number {
    const { maxAutoBackups = 5, protectManualBackups = true, logger } = policy;
    const log = logger ?? this.logger;

    const backups = this.listBackups(backupDir);
    const autoBackups = backups.filter((b) => b.metadata?.type === 'auto');
    const manualBackups = backups.filter((b) => b.metadata?.type === 'manual');
    const preRestoreBackups = backups.filter((b) => b.metadata?.type === 'pre-restore');

    let removedCount = 0;

    // Remove excess auto backups (oldest first)
    if (autoBackups.length > maxAutoBackups) {
      const toRemove = autoBackups.slice(maxAutoBackups);
      for (const backup of toRemove) {
        this.removeBackup(backup);
        removedCount++;
      }
    }

    // Remove pre-restore backups (always clean these up)
    for (const backup of preRestoreBackups) {
      this.removeBackup(backup);
      removedCount++;
    }

    // Manual backups are protected by default
    if (!protectManualBackups && manualBackups.length > maxAutoBackups) {
      const toRemove = manualBackups.slice(maxAutoBackups);
      for (const backup of toRemove) {
        this.removeBackup(backup);
        removedCount++;
      }
    }

    if (removedCount > 0) {
      log?.info('Retention policy applied', { backupDir, removedCount });
    }

    return removedCount;
  }

  /**
   * Get the most recent backup of a specific type.
   *
   * @param backupDir - Directory containing backups
   * @param type - Backup type to filter by
   * @returns The most recent backup info, or null
   */
  getLatestBackup(backupDir: string, type?: BackupType): BackupInfo | null {
    const backups = this.listBackups(backupDir);
    const filtered =
      type !== undefined ? backups.filter((b) => b.metadata?.type === type) : backups;
    return filtered.length > 0 ? (filtered[0] ?? null) : null;
  }

  // ---- Private helpers ----

  /**
   * Copy WAL auxiliary files (.db-wal, .db-shm) alongside a backup.
   * This ensures offline backups include WAL data, though consistency is not guaranteed
   * for live databases.
   */
  private copyWalAuxFiles(dbFilePath: string, backupFilePath: string): void {
    const walPath = `${dbFilePath}-wal`;
    const shmPath = `${dbFilePath}-shm`;

    if (existsSync(walPath)) {
      const backupWalPath = `${backupFilePath}-wal`;
      copyFileSync(walPath, backupWalPath);
    }
    if (existsSync(shmPath)) {
      const backupShmPath = `${backupFilePath}-shm`;
      copyFileSync(shmPath, backupShmPath);
    }
  }

  /**
   * Remove WAL auxiliary files (.db-wal, .db-shm) for a database path.
   * Called before restore to prevent stale WAL files from corrupting the
   * restored database.
   */
  private removeWalAuxFiles(dbFilePath: string): void {
    const walPath = `${dbFilePath}-wal`;
    const shmPath = `${dbFilePath}-shm`;

    if (existsSync(walPath)) {
      unlinkSync(walPath);
    }
    if (existsSync(shmPath)) {
      unlinkSync(shmPath);
    }
  }

  /** Read metadata for a backup file */
  private async hashAuxiliaryFiles(
    path: string,
  ): Promise<NonNullable<BackupMetadata['auxiliarySha256']>> {
    const hashes: NonNullable<BackupMetadata['auxiliarySha256']> = {};
    for (const suffix of ['-wal', '-shm'] as const) {
      if (existsSync(path + suffix))
        hashes[suffix] = (await this.sha256.hashFile(path + suffix)).hex;
    }
    return hashes;
  }

  private readMetadata(backupFilePath: string): BackupMetadata | null {
    const metadataPath = `${backupFilePath}.meta.json`;
    if (!existsSync(metadataPath)) {
      return null;
    }

    try {
      const { readFileSync: readMeta } = require('node:fs') as typeof import('node:fs');
      const content = readMeta(metadataPath, 'utf-8');
      return JSON.parse(content) as BackupMetadata;
    } catch {
      return null;
    }
  }

  /** Remove a backup file and its metadata */
  private removeBackup(backup: BackupInfo): void {
    try {
      if (existsSync(backup.filePath)) {
        unlinkSync(backup.filePath);
      }
      this.removeWalAuxFiles(backup.filePath);
      if (existsSync(backup.metadataPath)) {
        unlinkSync(backup.metadataPath);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger?.error(
        'Failed to remove backup',
        DB_ERROR_CODES.BACKUP_RETENTION_CLEANUP_FAILED,
        {
          filePath: backup.filePath,
          error: message,
        },
      );
    }
  }
}
