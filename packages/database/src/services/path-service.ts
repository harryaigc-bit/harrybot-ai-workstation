/**
 * Path Service
 *
 * Validates, normalizes, and checks filesystem paths for the database layer.
 * Ensures paths are absolute, writable, and free of nesting violations.
 *
 * Key constraints:
 * - All paths must be absolute
 * - Project databases must not be nested inside each other
 * - Paths must be writable directories
 * - Path traversal attacks are prevented
 */

import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

/** Result of path validation */
export interface PathValidationResult {
  /** Whether the path is valid */
  readonly valid: boolean;
  /** Normalized absolute path */
  readonly normalizedPath: string;
  /** Validation errors (if any) */
  readonly errors: readonly string[];
}

/** Options for path validation */
export interface PathValidationOptions {
  /** Whether to check if the path is writable (default: true) */
  readonly checkWritable?: boolean;
  /** Whether to create the directory if it doesn't exist (default: false) */
  readonly createIfMissing?: boolean;
  /** Whether to check for nesting violations against other paths (default: false) */
  readonly checkNesting?: boolean;
  /** Existing paths to check nesting against (required if checkNesting is true) */
  readonly existingPaths?: readonly string[];
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Nesting check result */
export interface NestingCheckResult {
  /** Whether a nesting violation was detected */
  readonly hasViolation: boolean;
  /** The violating path (if any) */
  readonly violatingPath: string | null;
  /** Description of the violation */
  readonly reason: string;
}

/**
 * Path Service
 *
 * Provides path validation, normalization, and safety checks
 * for database directory paths.
 */
export class PathService {
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  /**
   * Validate and normalize a path.
   *
   * Checks:
   * 1. Path is not empty
   * 2. Path is absolute
   * 3. Path does not contain traversal sequences (..)
   * 4. Directory exists or can be created
   * 5. Directory is writable (if checkWritable)
   * 6. No nesting violations (if checkNesting)
   */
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

    // 1. Non-empty check
    if (!path || path.trim().length === 0) {
      errors.push('Path cannot be empty');
      return { valid: false, normalizedPath: '', errors };
    }

    // 2. Absolute path check
    if (!this.isAbsolute(path)) {
      errors.push(`Path must be absolute: ${path}`);
      throw new HairuiboError(DB_ERROR_CODES.PATH_NOT_ABSOLUTE, `Path must be absolute: ${path}`, {
        path,
      });
    }

    // 3. Path traversal check
    if (this.containsTraversal(path)) {
      errors.push(`Path contains traversal sequences: ${path}`);
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_INVALID,
        `Path contains traversal sequences: ${path}`,
        { path },
      );
    }

    // Normalize the path
    const normalizedPath = this.normalize(path);
    log?.debug('Path validated and normalized', { original: path, normalized: normalizedPath });

    // 4. Directory existence check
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

    // 5. Verify it's a directory, not a file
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

    // 6. Writable check
    if (checkWritable && !this.isWritable(normalizedPath)) {
      errors.push(`Directory is not writable: ${normalizedPath}`);
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_NOT_WRITABLE,
        `Directory is not writable: ${normalizedPath}`,
        { path: normalizedPath },
      );
    }

    // 7. Nesting check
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

  /**
   * Check if a new path would create a nesting violation with existing paths.
   *
   * A nesting violation occurs when:
   * - The new path is inside an existing path (child of existing)
   * - An existing path is inside the new path (parent of existing)
   *
   * Both cases are violations because database directories must be independent.
   */
  checkNesting(newPath: string, existingPaths: readonly string[]): NestingCheckResult {
    const normalizedNew = this.normalize(newPath);

    for (const existing of existingPaths) {
      const normalizedExisting = this.normalize(existing);

      // Check if new path is inside existing (new is child)
      if (
        normalizedNew.startsWith(normalizedExisting + '/') ||
        normalizedNew.startsWith(normalizedExisting + '\\')
      ) {
        return {
          hasViolation: true,
          violatingPath: normalizedExisting,
          reason: `Path "${normalizedNew}" is nested inside existing path "${normalizedExisting}"`,
        };
      }

      // Check if existing is inside new path (new is parent)
      if (
        normalizedExisting.startsWith(normalizedNew + '/') ||
        normalizedExisting.startsWith(normalizedNew + '\\')
      ) {
        return {
          hasViolation: true,
          violatingPath: normalizedExisting,
          reason: `Existing path "${normalizedExisting}" would be nested inside "${normalizedNew}"`,
        };
      }
    }

    return { hasViolation: false, violatingPath: null, reason: '' };
  }

  /**
   * Normalize a path:
   * - Resolve relative segments
   * - Use platform-appropriate separators
   * - Remove trailing separator
   */
  normalize(path: string): string {
    const pathModule = require('node:path') as typeof import('node:path');
    let normalized = pathModule.resolve(path);

    // Remove trailing separator for consistency
    if (normalized.length > 1 && (normalized.endsWith('/') || normalized.endsWith('\\'))) {
      normalized = normalized.slice(0, -1);
    }

    return normalized;
  }

  /**
   * Check if a path is absolute.
   * Works cross-platform (Windows and POSIX).
   */
  isAbsolute(path: string): boolean {
    const pathModule = require('node:path') as typeof import('node:path');
    return pathModule.isAbsolute(path);
  }

  /**
   * Check if a path contains traversal sequences (..).
   * This is a security check to prevent path traversal attacks.
   */
  containsTraversal(path: string): boolean {
    // Check for .. segment in path
    const segments = path.split(/[/\\]/);
    return segments.includes('..');
  }

  /**
   * Check if a directory is writable.
   * Attempts to write and delete a temporary file.
   */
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

  /**
   * Ensure a path exists and is a writable directory.
   * Creates the directory if it doesn't exist.
   *
   * @returns The normalized path
   */
  ensureDirectory(path: string, logger?: ILogger): string {
    const log = logger ?? this.logger;
    return this.validatePath(path, {
      checkWritable: true,
      createIfMissing: true,
      logger: log,
    }).normalizedPath;
  }

  /**
   * Get the relative path from one absolute path to another.
   */
  relative(from: string, to: string): string {
    const pathModule = require('node:path') as typeof import('node:path');
    return pathModule.relative(from, to);
  }

  /**
   * Join path segments.
   */
  join(...segments: string[]): string {
    const pathModule = require('node:path') as typeof import('node:path');
    return pathModule.join(...segments);
  }
}
