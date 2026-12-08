import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
export interface PathValidationResult {
  readonly valid: boolean;
  readonly normalizedPath: string;
  readonly errors: readonly string[];
}
export interface PathValidationOptions {
  readonly checkWritable?: boolean;
  readonly createIfMissing?: boolean;
  readonly checkNesting?: boolean;
  readonly existingPaths?: readonly string[];
  readonly logger?: ILogger;
}
export interface NestingCheckResult {
  readonly hasViolation: boolean;
  readonly violatingPath: string | null;
  readonly reason: string;
}
export class PathService {
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.logger = logger;
  }
  validatePath(path: string, options: PathValidationOptions = {}): PathValidationResult {
    const {
      checkWritable = true,
      createIfMissing = false,
      checkNesting = false,
      existingPaths = [],
      logger,
    } = options;
    const log = logger ?? this.logger;
    const errors: string[] = [];
    if (!path || path.trim().length === 0) {
      errors.push('Path cannot be empty');
      return { valid: false, normalizedPath: '', errors };
    }
    if (!this.isAbsolute(path)) {
      errors.push(`Path must be absolute: ${path}`);
      throw new HairuiboError(DB_ERROR_CODES.PATH_NOT_ABSOLUTE, `Path must be absolute: ${path}`, {
        path,
      });
    }
    if (this.containsTraversal(path)) {
      errors.push(`Path contains traversal sequences: ${path}`);
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_INVALID,
        `Path contains traversal sequences: ${path}`,
        { path },
      );
    }
    const normalizedPath = this.normalize(path);
    log?.debug('Path validated and normalized', { original: path, normalized: normalizedPath });
    const fs = require('node:fs') as typeof import('node:fs');
    if (!fs.existsSync(normalizedPath)) {
      if (createIfMissing) {
        try {
          fs.mkdirSync(normalizedPath, { recursive: true });
          log?.info('Created directory', { path: normalizedPath });
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          errors.push(`Failed to create directory: ${normalizedPath} - ${message}`);
          throw new HairuiboError(
            DB_ERROR_CODES.PATH_NOT_WRITABLE,
            `Failed to create directory: ${normalizedPath}`,
            { path: normalizedPath, error: message },
          );
        }
      } else {
        errors.push(`Directory does not exist: ${normalizedPath}`);
        throw new HairuiboError(
          DB_ERROR_CODES.PATH_DOES_NOT_EXIST,
          `Directory does not exist: ${normalizedPath}`,
          { path: normalizedPath },
        );
      }
    }
    try {
      const stat = fs.statSync(normalizedPath);
      if (!stat.isDirectory()) {
        errors.push(`Path is not a directory: ${normalizedPath}`);
        throw new HairuiboError(
          DB_ERROR_CODES.PATH_NOT_DIRECTORY,
          `Path is not a directory: ${normalizedPath}`,
          { path: normalizedPath },
        );
      }
    } catch (error: unknown) {
      if (error instanceof HairuiboError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`Cannot stat path: ${normalizedPath} - ${message}`);
      throw new HairuiboError(DB_ERROR_CODES.PATH_INVALID, `Cannot stat path: ${normalizedPath}`, {
        path: normalizedPath,
        error: message,
      });
    }
    if (checkWritable && !this.isWritable(normalizedPath)) {
      errors.push(`Directory is not writable: ${normalizedPath}`);
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_NOT_WRITABLE,
        `Directory is not writable: ${normalizedPath}`,
        { path: normalizedPath },
      );
    }
    if (checkNesting) {
      const nestingResult = this.checkNesting(normalizedPath, existingPaths);
      if (nestingResult.hasViolation) {
        errors.push(nestingResult.reason);
        throw new HairuiboError(DB_ERROR_CODES.PATH_NESTING_VIOLATION, nestingResult.reason, {
          path: normalizedPath,
          violatingPath: nestingResult.violatingPath,
        });
      }
    }
    return { valid: true, normalizedPath, errors: [] };
  }
  checkNesting(newPath: string, existingPaths: readonly string[]): NestingCheckResult {
    const normalizedNew = this.normalize(newPath);
    for (const existing of existingPaths) {
      const normalizedExisting = this.normalize(existing);
      const path = require('node:path') as typeof import('node:path');
      const isWithin = (parent: string, child: string): boolean => {
        const delta = path.relative(parent, child);
        return delta !== '..' && !delta.startsWith('..' + path.sep) && !path.isAbsolute(delta);
      };
      if (isWithin(normalizedExisting, normalizedNew) || isWithin(normalizedNew, normalizedExisting)) {
        return {
          hasViolation: true,
          violatingPath: normalizedExisting,
          reason: `Database directories overlap: "${normalizedNew}" and "${normalizedExisting}"`,
        };
      }
    }
    return { hasViolation: false, violatingPath: null, reason: '' };
  }
  normalize(path: string): string {
    const pathModule = require('node:path') as typeof import('node:path');
    return pathModule.resolve(path);
  }
  isAbsolute(path: string): boolean {
    const pathModule = require('node:path') as typeof import('node:path');
    return pathModule.isAbsolute(path);
  }
  containsTraversal(path: string): boolean {
    const segments = path.split(/[/\\]/);
    return segments.includes('..');
  }
  isWritable(dirPath: string): boolean {
    const fs = require('node:fs') as typeof import('node:fs');
    const pathModule = require('node:path') as typeof import('node:path');
    try {
      const testFile = pathModule.join(dirPath, `.hairuibo-write-test-${Date.now()}`);
      fs.writeFileSync(testFile, 'test');
      fs.unlinkSync(testFile);
      return true;
    } catch {
      return false;
    }
  }
  ensureDirectory(path: string, logger?: ILogger): string {
    const log = logger ?? this.logger;
    return this.validatePath(path, {
      checkWritable: true,
      createIfMissing: true,
      logger: log,
    }).normalizedPath;
  }
  relative(from: string, to: string): string {
    const pathModule = require('node:path') as typeof import('node:path');
    return pathModule.relative(from, to);
  }
  join(...segments: string[]): string {
    const pathModule = require('node:path') as typeof import('node:path');
    return pathModule.join(...segments);
  }
}
