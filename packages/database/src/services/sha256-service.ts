/**
 * SHA256 Service
 *
 * Provides SHA-256 hashing for files and buffers.
 * Used for integrity verification of backups, archives, and migrations.
 *
 * Uses Node.js crypto module (not Web Crypto) for stream support.
 */

import { createHash, type Hash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

/** Hash result with both hex and buffer forms */
export interface HashResult {
  /** Hex-encoded hash string */
  readonly hex: string;
  /** Raw hash bytes */
  readonly buffer: Buffer;
}

/** Options for file hashing */
export interface FileHashOptions {
  /** Chunk size for streaming (default: 64KB) */
  readonly chunkSize?: number;
  /** Logger instance */
  readonly logger?: ILogger;
}

/**
 * SHA256 Service
 *
 * Provides SHA-256 hashing capabilities for integrity verification.
 * Supports both synchronous (buffer) and asynchronous (file stream) hashing.
 */
export class Sha256Service {
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  /**
   * Compute SHA-256 hash of a Buffer synchronously.
   *
   * @param data - The data to hash
   * @returns Hash result with hex and buffer forms
   */
  hashBuffer(data: Buffer): HashResult {
    const hash = createHash('sha256');
    hash.update(data);
    const result = hash.digest();
    return {
      hex: result.toString('hex'),
      buffer: result,
    };
  }

  /**
   * Compute SHA-256 hash of a string synchronously.
   *
   * @param text - The string to hash
   * @param encoding - The text encoding (default: 'utf-8')
   * @returns Hash result with hex and buffer forms
   */
  // eslint-disable-next-line no-undef -- BufferEncoding is a Node.js type definition
  hashString(text: string, encoding: BufferEncoding = 'utf-8'): HashResult {
    const hash = createHash('sha256');
    hash.update(text, encoding);
    const result = hash.digest();
    return {
      hex: result.toString('hex'),
      buffer: result,
    };
  }

  /**
   * Compute SHA-256 hash of a file asynchronously using streaming.
   *
   * Streams the file in chunks to avoid loading the entire file into memory.
   *
   * @param filePath - Absolute path to the file
   * @param options - Hashing options
   * @returns Hash result with hex and buffer forms
   */
  async hashFile(filePath: string, options: FileHashOptions = {}): Promise<HashResult> {
    const { chunkSize = 64 * 1024, logger } = options;
    const log = logger ?? this.logger;

    return new Promise<HashResult>((resolve, reject) => {
      const hash = createHash('sha256');
      const stream = createReadStream(filePath, { highWaterMark: chunkSize });

      stream.on('data', (chunk: string | Buffer) => {
        hash.update(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      });

      stream.on('end', () => {
        const result = hash.digest();
        log?.debug('File hash computed', {
          filePath,
          hash: result.toString('hex').substring(0, 16) + '...',
        });
        resolve({
          hex: result.toString('hex'),
          buffer: result,
        });
      });

      stream.on('error', (error: Error) => {
        log?.error('File hash computation failed', DB_ERROR_CODES.HASH_COMPUTATION_FAILED, {
          filePath,
          error: error.message,
        });
        reject(
          new HairuiboError(
            DB_ERROR_CODES.HASH_COMPUTATION_FAILED,
            `Failed to hash file: ${filePath}`,
            { filePath, error: error.message },
          ),
        );
      });
    });
  }

  /**
   * Verify that a file's hash matches an expected value.
   *
   * @param filePath - Absolute path to the file
   * @param expectedHex - Expected hex-encoded hash
   * @param options - Hashing options
   * @returns true if hash matches, throws if mismatch
   */
  async verifyFile(
    filePath: string,
    expectedHex: string,
    options: FileHashOptions = {},
  ): Promise<boolean> {
    const result = await this.hashFile(filePath, options);
    if (result.hex !== expectedHex.toLowerCase()) {
      throw new HairuiboError(
        DB_ERROR_CODES.HASH_MISMATCH,
        `Hash mismatch for ${filePath}: expected ${expectedHex}, got ${result.hex}`,
        {
          filePath,
          expected: expectedHex,
          actual: result.hex,
        },
      );
    }
    return true;
  }

  /**
   * Verify that a buffer's hash matches an expected value.
   *
   * @param data - The data to verify
   * @param expectedHex - Expected hex-encoded hash
   * @returns true if hash matches, throws if mismatch
   */
  verifyBuffer(data: Buffer, expectedHex: string): boolean {
    const result = this.hashBuffer(data);
    if (result.hex !== expectedHex.toLowerCase()) {
      throw new HairuiboError(
        DB_ERROR_CODES.HASH_MISMATCH,
        `Hash mismatch: expected ${expectedHex}, got ${result.hex}`,
        {
          expected: expectedHex,
          actual: result.hex,
        },
      );
    }
    return true;
  }

  /**
   * Create a streaming hash instance for incremental hashing.
   * Useful for hashing data as it's being processed.
   *
   * @returns A Hash instance that can be updated incrementally
   */
  createStreamingHash(): Hash {
    return createHash('sha256');
  }

  /**
   * Finalize a streaming hash and return the result.
   *
   * @param hash - The Hash instance to finalize
   * @returns Hash result with hex and buffer forms
   */
  finalizeHash(hash: Hash): HashResult {
    const result = hash.digest();
    return {
      hex: result.toString('hex'),
      buffer: result,
    };
  }
}
