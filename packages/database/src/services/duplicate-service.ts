import { existsSync, statSync, readdirSync, renameSync } from 'node:fs';
import { join, extname, dirname, basename } from 'node:path';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { Sha256Service } from './sha256-service';
export type DuplicatePolicy = 'skip' | 'overwrite' | 'rename' | 'ask';
export interface DuplicateRecord {
  readonly originalPath: string;
  readonly duplicatePath: string;
  readonly sha256: string;
  readonly size: number;
  readonly detectedAt: string;
  readonly action: DuplicateAction;
}
export type DuplicateAction = 'skipped' | 'overwritten' | 'renamed' | 'pending';
export interface DuplicateHandleResult {
  readonly action: DuplicateAction;
  readonly resolvedPath: string;
  readonly originalPath: string;
}
export interface DuplicateDetectOptions {
  readonly policy?: DuplicatePolicy;
  readonly logger?: ILogger;
}
export interface BatchScanOptions {
  readonly policy?: DuplicatePolicy;
  readonly extensions?: readonly string[];
  readonly maxFiles?: number;
  readonly logger?: ILogger;
}
export interface BatchScanResult {
  readonly totalScanned: number;
  readonly uniqueCount: number;
  readonly duplicateCount: number;
  readonly duplicates: readonly DuplicateRecord[];
}
export class DuplicateService {
  private readonly sha256: Sha256Service;
  private readonly logger?: ILogger;
  private readonly duplicateHistory: Map<string, DuplicateRecord[]>;
  constructor(logger?: ILogger) {
    this.sha256 = new Sha256Service(logger);
    this.logger = logger;
    this.duplicateHistory = new Map();
  }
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
      knownHashes.set(hash, filePath);
      return null;
    }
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
  getDuplicateHistory(projectId: string): readonly DuplicateRecord[] {
    return this.duplicateHistory.get(projectId) ?? [];
  }
  clearHistory(projectId: string): void {
    this.duplicateHistory.delete(projectId);
  }
  private recordDuplicate(record: DuplicateRecord): void {
    const projectKey = dirname(record.originalPath);
    const existing = this.duplicateHistory.get(projectKey);
    if (existing !== undefined) {
      existing.push(record);
    } else {
      this.duplicateHistory.set(projectKey, [record]);
    }
  }
  private generateRenamePath(filePath: string): string {
    const dir = dirname(filePath);
    const name = basename(filePath, extname(filePath));
    const ext = extname(filePath);
    const timestamp = Date.now();
    return join(dir, `${name}_dup_${timestamp}${ext}`);
  }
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
