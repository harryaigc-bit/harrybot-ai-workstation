import { createHash, type Hash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
export interface HashResult {
  readonly hex: string;
  readonly buffer: Buffer;
}
export interface FileHashOptions {
  readonly chunkSize?: number;
  readonly logger?: ILogger;
}
export class Sha256Service {
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.logger = logger;
  }
  hashBuffer(data: Buffer): HashResult {
    const hash = createHash('sha256');
    hash.update(data);
    const result = hash.digest();
    return {
      hex: result.toString('hex'),
      buffer: result,
    };
  }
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
  createStreamingHash(): Hash {
    return createHash('sha256');
  }
  finalizeHash(hash: Hash): HashResult {
    const result = hash.digest();
    return {
      hex: result.toString('hex'),
      buffer: result,
    };
  }
}
