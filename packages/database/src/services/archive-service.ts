/**
 * Archive Service
 *
 * Creates and extracts .zip archives using adm-zip.
 * Includes manifest generation, hash verification, and security checks.
 *
 * Archive format:
 * - .zip container
 * - manifest.json with file list, hashes, and metadata
 * - All files with verified integrity
 *
 * Security:
 * - No path traversal (zip slip protection)
 * - No symlinks
 * - No executables (optional)
 * - No absolute paths
 * - Decompression bomb protection (max size limit)
 */

import { inflateRawSync } from 'node:zlib';
import AdmZip from 'adm-zip';
import { existsSync, lstatSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { Sha256Service } from './sha256-service';

/** Archive manifest format version */
const MANIFEST_VERSION = '1.0.0';

/** Maximum total uncompressed size (500MB) */
const MAX_UNCOMPRESSED_SIZE = 500 * 1024 * 1024;

/** Maximum number of entries in an archive */
const MAX_ENTRIES = 10000;

/** Manifest entry for a single file */
export interface ManifestEntry {
  /** Relative path within the archive */
  readonly path: string;
  /** SHA-256 hash of the file content */
  readonly sha256: string;
  /** File size in bytes */
  readonly size: number;
}

/** Archive manifest */
export interface ArchiveManifest {
  /** Manifest format version */
  readonly version: string;
  /** Application version that created the archive */
  readonly appVersion: string;
  /** Timestamp when the archive was created (ISO 8601) */
  readonly createdAt: string;
  /** Description of the archive contents */
  readonly description: string;
  /** List of files in the archive */
  readonly files: readonly ManifestEntry[];
  /** Total uncompressed size */
  readonly totalSize: number;
}

/** Options for creating an archive */
export interface ArchiveCreateOptions {
  /** Application version string */
  readonly appVersion: string;
  /** Description of the archive */
  readonly description: string;
  /** Maximum uncompressed size in bytes (default: 500MB) */
  readonly maxUncompressedSize?: number;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Options for extracting an archive */
export interface ArchiveExtractOptions {
  /** Expected app version (for compatibility check) */
  readonly expectedAppVersion?: string;
  /** Whether to verify hashes (default: true) */
  readonly verifyHashes?: boolean;
  /** Whether to forbid executables (default: true) */
  readonly forbidExecutables?: boolean;
  /** Maximum uncompressed size in bytes (default: 500MB) */
  readonly maxUncompressedSize?: number;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Dangerous executable extensions */
const DANGEROUS_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.ps1',
  '.vbs',
  '.js',
  '.wsf',
  '.msi',
  '.msp',
  '.scr',
  '.dll',
  '.sys',
  '.sh',
  '.bash', '.psm1', '.hta', '.lnk', '.url', '.desktop', '.command', '.app', '.scf', '.jse', '.vbe', '.ws', '.wsh', '.cpl', '.reg', '.node', '.mjs', '.cjs',
]);

/**
 * Archive Service
 *
 * Creates and extracts secure .zip archives with manifest and hash verification.
 */
export class ArchiveService {
  private readonly sha256: Sha256Service;
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.sha256 = new Sha256Service(logger);
    this.logger = logger;
  }

  /**
   * Create an archive from a directory.
   *
   * @param sourceDir - Directory to archive
   * @param outputPath - Path for the output .zip file
   * @param options - Archive creation options
   * @returns The manifest describing the archive contents
   */
  async createArchive(
    sourceDir: string,
    outputPath: string,
    options: ArchiveCreateOptions,
  ): Promise<ArchiveManifest> {
    const {
      appVersion,
      description,
      maxUncompressedSize = MAX_UNCOMPRESSED_SIZE,
      logger,
    } = options;
    const log = logger ?? this.logger;

    // Validate source directory exists
    if (!existsSync(sourceDir)) {
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_DOES_NOT_EXIST,
        `Source directory does not exist: ${sourceDir}`,
        { path: sourceDir },
      );
    }

    const stat = statSync(sourceDir);
    if (!stat.isDirectory()) {
      throw new HairuiboError(
        DB_ERROR_CODES.PATH_NOT_DIRECTORY,
        `Source path is not a directory: ${sourceDir}`,
        { path: sourceDir },
      );
    }

    log?.debug('Creating archive', { sourceDir, outputPath });

    const zip = new AdmZip();
    let sourceBytes = 0;
    let sourceEntries = 0;
    const addDirectory = (directory: string, prefix: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const name = prefix + entry.name;
        const file = resolve(directory, entry.name);
        if (!prefix && entry.name.toLowerCase() === 'manifest.json') continue;
        if (++sourceEntries >= MAX_ENTRIES) {
          throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_DECOMPRESSION_BOMB, 'Too many archive entries');
        }
        const info = lstatSync(file);
        if (info.isDirectory()) {
          zip.addFile(name + '/', Buffer.alloc(0));
          addDirectory(file, name + '/');
        } else if (info.isFile()) {
          sourceBytes += info.size;
          if (sourceBytes > maxUncompressedSize) {
            throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_DECOMPRESSION_BOMB, 'Archive exceeds size limit');
          }
          zip.addLocalFile(file, prefix);
        } else {
          throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID, 'Archive source includes a link or special file.');
        }
      }
    };
    if (lstatSync(sourceDir).isSymbolicLink())
      throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID, 'Archive source cannot be linked.');
    addDirectory(sourceDir, '');

    // Get entries and build manifest
    const entries = zip.getEntries();
    const manifestFiles: ManifestEntry[] = [];
    let totalSize = 0;

    for (const entry of entries) {
      if (entry.isDirectory) continue;

      const entryPath = entry.entryName;
      const content = entry.getData();
      const size = content.length;
      totalSize += size;

      // Check total size limit
      if (totalSize > maxUncompressedSize) {
        throw new HairuiboError(
          DB_ERROR_CODES.ARCHIVE_DECOMPRESSION_BOMB,
          `Archive exceeds maximum uncompressed size: ${totalSize} > ${maxUncompressedSize}`,
          {
            totalSize,
            maxSize: maxUncompressedSize,
          },
        );
      }

      // Compute hash
      const hashResult = this.sha256.hashBuffer(content);
      manifestFiles.push({
        path: entryPath,
        sha256: hashResult.hex,
        size,
      });
    }

    // Build manifest
    const manifest: ArchiveManifest = {
      version: MANIFEST_VERSION,
      appVersion,
      createdAt: new Date().toISOString(),
      description,
      files: manifestFiles,
      totalSize,
    };

    // Add manifest to archive
    const manifestJson = JSON.stringify(manifest, null, 2);
    zip.addFile('manifest.json', Buffer.from(manifestJson, 'utf-8'));

    // Ensure output directory exists
    const outputDir = resolve(outputPath, '..');
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    // Write archive
    zip.writeZip(outputPath);
    log?.info('Archive created', { outputPath, fileCount: manifestFiles.length, totalSize });

    return manifest;
  }

  /**
   * Extract an archive to a directory.
   *
   * Performs security checks and hash verification.
   *
   * @param archivePath - Path to the .zip archive
   * @param targetDir - Directory to extract to
   * @param options - Extraction options
   * @returns The manifest from the archive
   */
  async extractArchive(
    archivePath: string,
    targetDir: string,
    options: ArchiveExtractOptions = {},
  ): Promise<ArchiveManifest> {
    const {
      verifyHashes = true,
      forbidExecutables = true,
      maxUncompressedSize = MAX_UNCOMPRESSED_SIZE,
      logger,
    } = options;
    const log = logger ?? this.logger;

    // Validate archive exists
    if (!existsSync(archivePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.ARCHIVE_FILE_MISSING,
        `Archive file not found: ${archivePath}`,
        { path: archivePath },
      );
    }

    log?.debug('Extracting archive', { archivePath, targetDir });

    const zip = this.openArchive(archivePath);
    const entries = zip.getEntries();

    if (entries.length > MAX_ENTRIES) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_DECOMPRESSION_BOMB, 'Too many archive entries');
    let total = 0;
    const names = new Set<string>();
    for (const entry of entries) {
      const name = entry.entryName;
      if (this.isAbsolutePath(name)) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_ABSOLUTE_PATH_FORBIDDEN, 'Absolute archive path');
      const components = (entry.isDirectory ? name.slice(0, -1) : name).split('/');
      if (components.some((part) => !part || part === '.' || part === '..' || /[\\:\x00-\x1f<>|"?*]|[. ]$/u.test(part) || /^(?:aux|nul|con|prn|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part))) {
        throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_ZIP_SLIP, 'Invalid archive path');
      }
      const key = components.join('/').toLowerCase();
      if (names.has(key) || ((entry.attr >>> 16) & 0xf000) === 0xa000) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID, 'Duplicate or linked archive entry');
      names.add(key);
      if (forbidExecutables && components.some(part => this.isExecutable(part))) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_EXECUTABLE_FORBIDDEN, 'Executable archive entry');
      total += entry.header.size;
      if (total > maxUncompressedSize) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_DECOMPRESSION_BOMB, 'Archive exceeds size limit');
    }

    // Read and validate manifest
    const manifest = this.readManifest(zip);
    if (manifest === null) {
      throw new HairuiboError(
        DB_ERROR_CODES.ARCHIVE_MANIFEST_MISSING,
        'Archive does not contain a manifest.json',
        { archivePath },
      );
    }

    // Validate manifest version
    if (manifest.version !== MANIFEST_VERSION) {
      throw new HairuiboError(
        DB_ERROR_CODES.ARCHIVE_FORMAT_VERSION_UNSUPPORTED,
        `Unsupported manifest version: ${manifest.version}`,
        {
          version: manifest.version,
          supported: MANIFEST_VERSION,
        },
      );
    }

    this.verifyArchiveHashes(zip, manifest, verifyHashes, maxUncompressedSize);
    if (existsSync(targetDir) && (lstatSync(targetDir).isSymbolicLink() || readdirSync(targetDir).length > 0)) {
      throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID, 'Extraction requires an empty staging directory');
    }
    mkdirSync(targetDir, { recursive: true });
    for (const entry of entries) {
      if (entry.entryName === 'manifest.json') continue;
      const file = resolve(targetDir, entry.entryName);
      if (entry.isDirectory) {
        mkdirSync(file, {recursive: true});
      } else {
        mkdirSync(dirname(file), {recursive: true});
        writeFileSync(file, this.entryBytes(entry, maxUncompressedSize), { flag: 'wx' });
      }
    }
    log?.info('Archive extracted', { archivePath, targetDir, fileCount: manifest.files.length });

    return manifest;
  }

  /**
   * Read the manifest from an archive without extracting.
   *
   * @param archivePath - Path to the .zip archive
   * @returns The manifest, or null if not found
   */
  readManifestFromArchive(archivePath: string): ArchiveManifest | null {
    if (!existsSync(archivePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.ARCHIVE_FILE_MISSING,
        `Archive file not found: ${archivePath}`,
        { path: archivePath },
      );
    }
    const zip = this.openArchive(archivePath);
    return this.readManifest(zip);
  }

  /**
   * Verify an archive's integrity without extracting.
   *
   * @param archivePath - Path to the .zip archive
   * @returns true if valid, throws on error
   */
  async verifyArchive(archivePath: string): Promise<boolean> {
    if (!existsSync(archivePath)) {
      throw new HairuiboError(
        DB_ERROR_CODES.ARCHIVE_FILE_MISSING,
        `Archive file not found: ${archivePath}`,
        { path: archivePath },
      );
    }

    const zip = this.openArchive(archivePath);
    const manifest = this.readManifest(zip);
    if (manifest === null) {
      throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_MANIFEST_MISSING, 'Archive manifest missing', {
        archivePath,
      });
    }

    this.verifyArchiveHashes(zip, manifest);
    return true;
  }

  // ---- Private helpers ----

  private openArchive(archivePath: string): AdmZip {
    // adm-zip loads the whole input before reading its central directory.
    if (statSync(archivePath).size > MAX_UNCOMPRESSED_SIZE + 8 * 1024 * 1024) {
      throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_DECOMPRESSION_BOMB, 'Archive exceeds input size limit');
    }
    return new AdmZip(archivePath);
  }

  /** Read manifest from an opened zip */
  private readManifest(zip: AdmZip): ArchiveManifest | null {
    const manifestEntry = zip.getEntry('manifest.json');
    if (!manifestEntry) {
      return null;
    }

    try {
      const content = this.entryBytes(manifestEntry, 8 * 1024 * 1024).toString('utf-8');
      const manifest = JSON.parse(content) as ArchiveManifest;

      // Basic validation
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- runtime safety: parsed JSON may lack required fields
      if (!manifest.version || !manifest.files || !Array.isArray(manifest.files)) {
        throw new HairuiboError(
          DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID,
          'Archive manifest is invalid: missing required fields',
          {},
        );
      }

      return manifest;
    } catch (error: unknown) {
      if (error instanceof HairuiboError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID,
        `Failed to parse manifest: ${message}`,
        { error: message },
      );
    }
  }

  /** Verify all file hashes in the archive match the manifest */
  private entryBytes(entry: AdmZip.IZipEntry, limit: number): Buffer {
    const size = entry.header.size;
    if (size > limit) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_DECOMPRESSION_BOMB, 'Entry exceeds size limit');
    const bytes = entry.getCompressedData();
    if (entry.header.method !== 0 && entry.header.method !== 8) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID, 'Unsupported compression method');
    const content = entry.header.method === 0 ? bytes : inflateRawSync(bytes, {maxOutputLength: Math.max(1, size)});
    if (content.length !== size) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID, 'Entry size mismatch');
    return content;
  }

  private verifyArchiveHashes(zip: AdmZip, manifest: ArchiveManifest, verifyHashes = true, maxSize = MAX_UNCOMPRESSED_SIZE): void {
    const files = zip.getEntries().filter((entry) => !entry.isDirectory && entry.entryName !== 'manifest.json');
    const declared = new Set(manifest.files.map((file) => file.path));
    if (files.length > MAX_ENTRIES || files.length !== declared.size || manifest.files.length !== declared.size || files.some((entry) => !declared.has(entry.entryName))) {
      throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_MANIFEST_INVALID, 'Archive entries and manifest differ');
    }
    let remaining = maxSize;
    for (const fileEntry of manifest.files) {
      const zipEntry = zip.getEntry(fileEntry.path);
      if (!zipEntry) {
        throw new HairuiboError(
          DB_ERROR_CODES.ARCHIVE_FILE_MISSING,
          `Archive entry missing: ${fileEntry.path}`,
          { path: fileEntry.path },
        );
      }

      if (!Number.isSafeInteger(fileEntry.size) || fileEntry.size !== zipEntry.header.size) throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_HASH_MISMATCH, 'Manifest size mismatch');
      const content = this.entryBytes(zipEntry, remaining);
      remaining -= content.length;
      if (!verifyHashes) continue;
      const hashResult = this.sha256.hashBuffer(content);
      if (hashResult.hex !== fileEntry.sha256) {
        throw new HairuiboError(
          DB_ERROR_CODES.ARCHIVE_HASH_MISMATCH,
          `Hash mismatch for ${fileEntry.path}: expected ${fileEntry.sha256}, got ${hashResult.hex}`,
          {
            path: fileEntry.path,
            expected: fileEntry.sha256,
            actual: hashResult.hex,
          },
        );
      }
    }
  }

  /** Check if a path is absolute */
  private isAbsolutePath(entryPath: string): boolean {
    return entryPath.startsWith('/') || /^[A-Za-z]:/.test(entryPath);
  }

  /** Check if a file has a dangerous extension */
  private isExecutable(entryPath: string): boolean {
    const ext = extname(entryPath).toLowerCase();
    return DANGEROUS_EXTENSIONS.has(ext);
  }
}
