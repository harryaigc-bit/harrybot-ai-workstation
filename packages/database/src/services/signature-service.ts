/**
 * Signature Service
 *
 * Ed25519 digital signature for database backup integrity.
 * Uses Node.js crypto module for key generation, signing, and verification.
 *
 * Features:
 * - Generate Ed25519 key pairs
 * - Sign data (Buffer or string)
 * - Verify signatures
 * - Export/import keys in PEM format
 * - Key storage helpers (save/load public key)
 */

import { generateKeyPairSync, createSign, createVerify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

/** Ed25519 key pair */
export interface KeyPair {
  /** PEM-encoded private key */
  readonly privateKey: string;
  /** PEM-encoded public key */
  readonly publicKey: string;
}

/** Signature result */
export interface SignatureResult {
  /** Base64-encoded signature */
  readonly signature: string;
  /** Algorithm used */
  readonly algorithm: 'ed25519';
}

/** Verification result */
export interface VerificationResult {
  /** Whether the signature is valid */
  readonly valid: boolean;
  /** Algorithm used */
  readonly algorithm: 'ed25519';
}

/** Options for key pair generation */
export interface KeyPairOptions {
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Options for signing data */
export interface SignOptions {
  /** Private key in PEM format */
  readonly privateKey: string;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Options for verifying a signature */
export interface VerifyOptions {
  /** Public key in PEM format */
  readonly publicKey: string;
  /** Base64-encoded signature */
  readonly signature: string;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Options for key storage */
export interface KeyStorageOptions {
  /** Directory to store keys */
  readonly keyDir: string;
  /** File name for the public key (default: 'backup-signing.pub.pem') */
  readonly publicKeyFileName?: string;
  /** File name for the private key (default: 'backup-signing.key.pem') */
  readonly privateKeyFileName?: string;
  /** Logger instance */
  readonly logger?: ILogger;
}

/**
 * Signature Service
 *
 * Provides Ed25519 digital signature operations for backup integrity.
 */
export class SignatureService {
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  /**
   * Generate a new Ed25519 key pair.
   *
   * @param options - Key pair generation options
   * @returns Key pair with PEM-encoded keys
   */
  generateKeyPair(options: KeyPairOptions = {}): KeyPair {
    const { logger } = options;
    const log = logger ?? this.logger;

    log?.debug('Generating Ed25519 key pair');

    try {
      const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
        publicKeyEncoding: {
          type: 'spki',
          format: 'pem',
        },
        privateKeyEncoding: {
          type: 'pkcs8',
          format: 'pem',
        },
      });

      log?.info('Ed25519 key pair generated');

      return { publicKey, privateKey };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        DB_ERROR_CODES.SIGNATURE_INVALID,
        `Failed to generate key pair: ${message}`,
        { error: message },
      );
    }
  }

  /**
   * Sign data using Ed25519 private key.
   *
   * @param data - Data to sign (Buffer or string)
   * @param options - Sign options with private key
   * @returns Signature result
   */
  sign(data: string | Buffer, options: SignOptions): SignatureResult {
    const { privateKey, logger } = options;
    const log = logger ?? this.logger;

    if (!privateKey) {
      throw new HairuiboError(
        DB_ERROR_CODES.SIGNATURE_INVALID,
        'Private key is required for signing',
      );
    }

    log?.debug('Signing data with Ed25519');

    try {
      const sign = createSign(undefined as unknown as string);
      sign.update(data);
      sign.end();

      const signature = sign.sign(
        {
          key: privateKey,
          type: 'pkcs8',
          dsaEncoding: 'ieee-p1363',
        },
        'base64',
      );

      return {
        signature,
        algorithm: 'ed25519',
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(DB_ERROR_CODES.SIGNATURE_INVALID, `Failed to sign data: ${message}`, {
        error: message,
      });
    }
  }

  /**
   * Verify a signature using Ed25519 public key.
   *
   * @param data - Original data that was signed
   * @param options - Verify options with public key and signature
   * @returns Verification result
   */
  verify(data: string | Buffer, options: VerifyOptions): VerificationResult {
    const { publicKey, signature, logger } = options;
    const log = logger ?? this.logger;

    if (!publicKey) {
      throw new HairuiboError(
        DB_ERROR_CODES.SIGNATURE_PUBLIC_KEY_NOT_FOUND,
        'Public key is required for verification',
      );
    }

    if (!signature) {
      throw new HairuiboError(
        DB_ERROR_CODES.SIGNATURE_MISSING,
        'Signature is required for verification',
      );
    }

    log?.debug('Verifying Ed25519 signature');

    try {
      const verify = createVerify(undefined as unknown as string);
      verify.update(data);
      verify.end();

      const valid = verify.verify(
        {
          key: publicKey,
          type: 'spki',
          dsaEncoding: 'ieee-p1363',
        },
        signature,
        'base64',
      );

      if (!valid) {
        log?.warn('Signature verification failed', { algorithm: 'ed25519' });
      } else {
        log?.debug('Signature verified successfully');
      }

      return {
        valid,
        algorithm: 'ed25519',
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        DB_ERROR_CODES.SIGNATURE_VERIFICATION_FAILED,
        `Signature verification error: ${message}`,
        { error: message },
      );
    }
  }

  /**
   * Save a key pair to files.
   *
   * @param keyPair - Key pair to save
   * @param options - Key storage options
   */
  saveKeyPair(keyPair: KeyPair, options: KeyStorageOptions): void {
    const {
      keyDir,
      publicKeyFileName = 'backup-signing.pub.pem',
      privateKeyFileName = 'backup-signing.key.pem',
      logger,
    } = options;
    const log = logger ?? this.logger;

    if (!existsSync(keyDir)) {
      mkdirSync(keyDir, { recursive: true });
    }

    const publicKeyPath = join(keyDir, publicKeyFileName);
    const privateKeyPath = join(keyDir, privateKeyFileName);

    try {
      writeFileSync(publicKeyPath, keyPair.publicKey, 'utf-8');
      writeFileSync(privateKeyPath, keyPair.privateKey, 'utf-8');
      log?.info('Key pair saved', { publicKeyPath, privateKeyPath });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        DB_ERROR_CODES.SIGNATURE_INVALID,
        `Failed to save key pair: ${message}`,
        { keyDir, error: message },
      );
    }
  }

  /**
   * Load a public key from file.
   *
   * @param options - Key storage options
   * @returns PEM-encoded public key, or null if not found
   */
  loadPublicKey(options: KeyStorageOptions): string | null {
    const { keyDir, publicKeyFileName = 'backup-signing.pub.pem', logger } = options;
    const log = logger ?? this.logger;

    const publicKeyPath = join(keyDir, publicKeyFileName);

    if (!existsSync(publicKeyPath)) {
      log?.debug('Public key file not found', { publicKeyPath });
      return null;
    }

    try {
      return readFileSync(publicKeyPath, 'utf-8');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      log?.warn('Failed to load public key', { publicKeyPath, error: message });
      return null;
    }
  }

  /**
   * Load a private key from file.
   *
   * @param options - Key storage options
   * @returns PEM-encoded private key, or null if not found
   */
  loadPrivateKey(options: KeyStorageOptions): string | null {
    const { keyDir, privateKeyFileName = 'backup-signing.key.pem', logger } = options;
    const log = logger ?? this.logger;

    const privateKeyPath = join(keyDir, privateKeyFileName);

    if (!existsSync(privateKeyPath)) {
      log?.debug('Private key file not found', { privateKeyPath });
      return null;
    }

    try {
      return readFileSync(privateKeyPath, 'utf-8');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      log?.warn('Failed to load private key', { privateKeyPath, error: message });
      return null;
    }
  }

  /**
   * Check if a key pair exists in the specified directory.
   *
   * @param options - Key storage options
   * @returns True if both public and private key files exist
   */
  keyPairExists(options: KeyStorageOptions): boolean {
    const {
      keyDir,
      publicKeyFileName = 'backup-signing.pub.pem',
      privateKeyFileName = 'backup-signing.key.pem',
    } = options;
    const publicKeyPath = join(keyDir, publicKeyFileName);
    const privateKeyPath = join(keyDir, privateKeyFileName);
    return existsSync(publicKeyPath) && existsSync(privateKeyPath);
  }
}
