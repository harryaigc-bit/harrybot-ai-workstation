/**
 * Duplicate Detection Service
 *
 * Detects and handles duplicate files by SHA-256 hash comparison.
 * Supports configurable policies: skip, overwrite, rename, ask.
 *
 * Features:
 * - Compute file hashes and detect duplicates
 * - Apply duplicate policies (skip/overwrite/rename)
 * - Track duplicate history per project
 * - Batch duplicate scanning for directories
 */

import { existsSync, statSync, readdirSync, renameSync } from 'node:fs';
import { join, extname, dirname, basename } from 'node:path';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { Sha256Service } from './sha256-service';

/** Duplicate handling policy */
export type DuplicatePolicy = 'skip' | 'overwrite' | 'rename' | 'ask';

/** Duplicate file record */
export interface DuplicateRecord {
  /** Original file path (first occurrence) */
  readonly originalPath: string;
  /** Duplicate file path (subsequent occurrence) */
  readonly duplicatePath: string;
  /** SHA-256 hash (same for both files) */
  readonly sha256: string;
  /** File size in bytes */
  readonly size: number;
  /** Timestamp when duplicate was detected */
  readonly detectedAt: string;
  /** Action taken */
  readonly action: DuplicateAction;
}

/** Action taken when a duplicate was detected */
export type DuplicateAction = 'skipped' | 'overwritten' | 'renamed' | 'pending';

/** Result of handling a duplicate file */
export interface DuplicateHandleResult {
  /** The action taken */
  readonly action: DuplicateAction;
  /** Final path of the file after handling (may differ if renamed) */
  readonly resolvedPath: string;
  /** Original duplicate path before handling */
  readonly originalPath: string;
}

/** Options for duplicate detection */
export interface DuplicateDetectOptions {
  /** Policy for handling duplicates (default: 'skip') */
  readonly policy?: DuplicatePolicy;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Options for batch scanning */
export interface BatchScanOptions {
  /** Policy for handling duplicates (default: 'skip') */
  readonly policy?: DuplicatePolicy;
  /** File extensions to include (empty = all) */
  readonly extensions?: readonly string[];
  /** Maximum files to scan (0 = unlimited) */
  readonly maxFiles?: number;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Batch scan result */
export interface BatchScanResult {
  /** Total files scanned */
  readonly totalScanned: number;
  /** Number of unique files */
  readonly uniqueCount: number;
  /** Number of duplicates found */
  readonly duplicateCount: number;
  /** Duplicate records */
  readonly duplicates: readonly DuplicateRecord[];
}

/**
 * Duplicate Detection Service
 *
 * Detects and handles duplicate files by SHA-256 hash comparison.
 */
export class DuplicateService {
  private readonly sha256: Sha256Service;
  private readonly logger?: ILogger;
  private readonly duplicateHistory: Map<string, DuplicateRecord[]>;

  constructor(logger?: ILogger) {
    this.sha256 = new Sha256Service(logger);
    this.logger = logger;
    this.duplicateHistory = new Map();
  }

  /**
   * Check if a file is a duplicate by comparing its hash with known hashes.
   *
   * @param filePath - File to check
   * @param knownHashes - Map of hash → original file path
   * @param options - Detection options
   * @returns Duplicate record if duplicate found, null otherwise
   */
  async checkDuplicate(
    filePath: string,
    knownHashes: Map<string, string>,
    options: DuplicateDetectOptions = {},
  ): Promise<DuplicateRecord | null> {
    const { logger } = options;
    const log = logger ?? this.logger;

    if (!existsSync(filePath)) {
      return null;
    }

    const hashResult = await this.sha256.hashFile(filePath);
    const hash = hashResult.hex;
    const existingPath = knownHashes.get(hash);

    if (existingPath === undefined) {
      // First occurrence - register it
      knownHashes.set(hash, filePath);
      return null;
    }

    // Duplicate found
    const size = statSync(filePath).size;
    const record: DuplicateRecord = {
      originalPath: existingPath,
      duplicatePath: filePath,
      sha256: hash,
      size,
      detectedAt: new Date().toISOString(),
      action: 'pending',
    };

    log?.warn('Duplicate file detected', {
      originalPath: existingPath,
      duplicatePath: filePath,
      sha256: hash,
      size,
    });

    return record;
  }

  /**
   * Handle a duplicate file according to the specified policy.
   *
   * @param duplicatePath - Path of the duplicate file
   * @param originalPath - Path of the original file
   * @param policy - How to handle the duplicate
   * @param options - Additional options
   * @returns Result of handling the duplicate
   */
  async handleDuplicate(
    duplicatePath: string,
    originalPath: string,
    policy: DuplicatePolicy = 'skip',
    options: DuplicateDetectOptions = {},
  ): Promise<DuplicateHandleResult> {
    const { logger } = options;
    const log = logger ?? this.logger;

    if (!existsSync(duplicatePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.DUPLICATE_FILE_DETECTED,
        `Duplicate file not found: ${duplicatePath}`,
        { path: duplicatePath },
      );
    }

    log?.debug('Handling duplicate', { duplicatePath, originalPath, policy });

    switch (policy) {
      case 'skip': {
        log?.info('Skipping duplicate file', { duplicatePath, originalPath });
        this.recordDuplicate({
          originalPath,
          duplicatePath,
          sha256: (await this.sha256.hashFile(duplicatePath)).hex,
          size: statSync(duplicatePath).size,
          detectedAt: new Date().toISOString(),
          action: 'skipped',
        });
        return { action: 'skipped', resolvedPath: duplicatePath, originalPath: duplicatePath };
      }

      case 'overwrite': {
        log?.info('Overwriting original with duplicate', { duplicatePath, originalPath });
        this.recordDuplicate({
          originalPath,
          duplicatePath,
          sha256: (await this.sha256.hashFile(duplicatePath)).hex,
          size: statSync(duplicatePath).size,
          detectedAt: new Date().toISOString(),
          action: 'overwritten',
        });
        // For overwrite, the duplicate replaces the original
        // (actual file operation is caller's responsibility)
        return { action: 'overwritten', resolvedPath: originalPath, originalPath: duplicatePath };
      }

      case 'rename': {
        const newPath = this.generateRenamePath(duplicatePath);
        log?.info('Renaming duplicate file', { duplicatePath, newPath });
        try {
          renameSync(duplicatePath, newPath);
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          throw new HairuiboError(
            DB_ERROR_CODES.DUPLICATE_FILE_DETECTED,
            `Failed to rename duplicate: ${message}`,
            {
              duplicatePath,
              newPath,
              error: message,
            },
          );
        }
        this.recordDuplicate({
          originalPath,
          duplicatePath,
          sha256: (await this.sha256.hashFile(newPath)).hex,
          size: statSync(newPath).size,
          detectedAt: new Date().toISOString(),
          action: 'renamed',
        });
        return { action: 'renamed', resolvedPath: newPath, originalPath: duplicatePath };
      }

      case 'ask': {
        // 'ask' policy returns pending - caller decides
        log?.info('Duplicate requires user decision', { duplicatePath, originalPath });
        this.recordDuplicate({
          originalPath,
          duplicatePath,
          sha256: (await this.sha256.hashFile(duplicatePath)).hex,
          size: statSync(duplicatePath).size,
          detectedAt: new Date().toISOString(),
          action: 'pending',
        });
        return { action: 'pending', resolvedPath: duplicatePath, originalPath: duplicatePath };
      }

      default: {
        throw new HairuiboError(
          DB_ERROR_CODES.DUPLICATE_POLICY_NOT_SET,
          `Unknown duplicate policy: ${String(policy)}`,
          { policy: String(policy) },
        );
      }
    }
  }

  /**
   * Scan a directory for duplicate files.
   *
   * @param directory - Directory to scan
   * @param options - Batch scan options
   * @returns Scan result with all duplicates found
   */
  async scanDirectory(directory: string, options: BatchScanOptions = {}): Promise<BatchScanResult> {
    const { policy = 'skip', extensions = [], maxFiles = 0, logger } = options;
    const log = logger ?? this.logger;

    if (!existsSync(directory)) {
      return { totalScanned: 0, uniqueCount: 0, duplicateCount: 0, duplicates: [] };
    }

    const knownHashes = new Map<string, string>();
    const duplicates: DuplicateRecord[] = [];
    const files = this.listFiles(directory, extensions, maxFiles);

    log?.debug('Scanning directory for duplicates', { directory, fileCount: files.length });

    for (const filePath of files) {
      const record = await this.checkDuplicate(filePath, knownHashes, { logger: log });
      if (record !== null) {
        const result = await this.handleDuplicate(
          record.duplicatePath,
          record.originalPath,
          policy,
          { logger: log },
        );
        duplicates.push({
          ...record,
          action: result.action,
        });
      }
    }

    const uniqueCount = knownHashes.size;
    const result: BatchScanResult = {
      totalScanned: files.length,
      uniqueCount,
      duplicateCount: duplicates.length,
      duplicates,
    };

    log?.info('Directory scan complete', {
      directory,
      totalScanned: files.length,
      uniqueCount,
      duplicateCount: duplicates.length,
    });

    return result;
  }

  /**
   * Get duplicate history for a project.
   *
   * @param projectId - Project identifier
   * @returns Array of duplicate records
   */
  getDuplicateHistory(projectId: string): readonly DuplicateRecord[] {
    return this.duplicateHistory.get(projectId) ?? [];
  }

  /**
   * Clear duplicate history for a project.
   *
   * @param projectId - Project identifier
   */
  clearHistory(projectId: string): void {
    this.duplicateHistory.delete(projectId);
  }

  // ---- Private helpers ----

  /** Record a duplicate in history */
  private recordDuplicate(record: DuplicateRecord): void {
    // Use directory path as project key (simplified)
    const projectKey = dirname(record.originalPath);
    const existing = this.duplicateHistory.get(projectKey);
    if (existing !== undefined) {
      existing.push(record);
    } else {
      this.duplicateHistory.set(projectKey, [record]);
    }
  }

  /** Generate a renamed path for a duplicate file */
  private generateRenamePath(filePath: string): string {
    const dir = dirname(filePath);
    const name = basename(filePath, extname(filePath));
    const ext = extname(filePath);
    const timestamp = Date.now();
    return join(dir, `${name}_dup_${timestamp}${ext}`);
  }

  /** List files in a directory recursively */
  private listFiles(directory: string, extensions: readonly string[], maxFiles: number): string[] {
    const files: string[] = [];
    const extSet = new Set(extensions);

    const walk = (dir: string): void => {
      if (maxFiles > 0 && files.length >= maxFiles) return;

      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (maxFiles > 0 && files.length >= maxFiles) break;

        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath);
        } else if (entry.isFile()) {
          if (extSet.size === 0 || extSet.has(extname(entry.name))) {
            files.push(fullPath);
          }
        }
      }
    };

    walk(directory);
    return files;
  }
}
