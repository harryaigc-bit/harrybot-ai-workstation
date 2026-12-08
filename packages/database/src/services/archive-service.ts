import { inflateRawSync } from 'node:zlib';
import AdmZip from 'adm-zip';
import { existsSync, lstatSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { Sha256Service } from './sha256-service';
const MANIFEST_VERSION = '1.0.0';
const MAX_UNCOMPRESSED_SIZE = 500 * 1024 * 1024;
const MAX_ENTRIES = 10000;
export interface ManifestEntry {
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
}
export interface ArchiveManifest {
  readonly version: string;
  readonly appVersion: string;
  readonly createdAt: string;
  readonly description: string;
  readonly files: readonly ManifestEntry[];
  readonly totalSize: number;
}
export interface ArchiveCreateOptions {
  readonly appVersion: string;
  readonly description: string;
  readonly maxUncompressedSize?: number;
  readonly logger?: ILogger;
}
export interface ArchiveExtractOptions {
  readonly expectedAppVersion?: string;
  readonly verifyHashes?: boolean;
  readonly forbidExecutables?: boolean;
  readonly maxUncompressedSize?: number;
  readonly logger?: ILogger;
}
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
export class ArchiveService {
  private readonly sha256: Sha256Service;
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.sha256 = new Sha256Service(logger);
    this.logger = logger;
  }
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
    const entries = zip.getEntries();
    const manifestFiles: ManifestEntry[] = [];
    let totalSize = 0;
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const entryPath = entry.entryName;
      const content = entry.getData();
      const size = content.length;
      totalSize += size;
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
      const hashResult = this.sha256.hashBuffer(content);
      manifestFiles.push({
        path: entryPath,
        sha256: hashResult.hex,
        size,
      });
    }
    const manifest: ArchiveManifest = {
      version: MANIFEST_VERSION,
      appVersion,
      createdAt: new Date().toISOString(),
      description,
      files: manifestFiles,
      totalSize,
    };
    const manifestJson = JSON.stringify(manifest, null, 2);
    zip.addFile('manifest.json', Buffer.from(manifestJson, 'utf-8'));
    const outputDir = resolve(outputPath, '..');
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }
    zip.writeZip(outputPath);
    log?.info('Archive created', { outputPath, fileCount: manifestFiles.length, totalSize });
    return manifest;
  }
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
    const manifest = this.readManifest(zip);
    if (manifest === null) {
      throw new HairuiboError(
        DB_ERROR_CODES.ARCHIVE_MANIFEST_MISSING,
        'Archive does not contain a manifest.json',
        { archivePath },
      );
    }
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
  private openArchive(archivePath: string): AdmZip {
    if (statSync(archivePath).size > MAX_UNCOMPRESSED_SIZE + 8 * 1024 * 1024) {
      throw new HairuiboError(DB_ERROR_CODES.ARCHIVE_DECOMPRESSION_BOMB, 'Archive exceeds input size limit');
    }
    return new AdmZip(archivePath);
  }
  private readManifest(zip: AdmZip): ArchiveManifest | null {
    const manifestEntry = zip.getEntry('manifest.json');
    if (!manifestEntry) {
      return null;
    }
    try {
      const content = this.entryBytes(manifestEntry, 8 * 1024 * 1024).toString('utf-8');
      const manifest = JSON.parse(content) as ArchiveManifest;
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
  private isAbsolutePath(entryPath: string): boolean {
    return entryPath.startsWith('/') || /^[A-Za-z]:/.test(entryPath);
  }
  private isExecutable(entryPath: string): boolean {
    const ext = extname(entryPath).toLowerCase();
    return DANGEROUS_EXTENSIONS.has(ext);
  }
}
