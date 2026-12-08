import { generateKeyPairSync, createSign, createVerify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
export interface KeyPair {
  readonly privateKey: string;
  readonly publicKey: string;
}
export interface SignatureResult {
  readonly signature: string;
  readonly algorithm: 'ed25519';
}
export interface VerificationResult {
  readonly valid: boolean;
  readonly algorithm: 'ed25519';
}
export interface KeyPairOptions {
  readonly logger?: ILogger;
}
export interface SignOptions {
  readonly privateKey: string;
  readonly logger?: ILogger;
}
export interface VerifyOptions {
  readonly publicKey: string;
  readonly signature: string;
  readonly logger?: ILogger;
}
export interface KeyStorageOptions {
  readonly keyDir: string;
  readonly publicKeyFileName?: string;
  readonly privateKeyFileName?: string;
  readonly logger?: ILogger;
}
export class SignatureService {
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.logger = logger;
  }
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
