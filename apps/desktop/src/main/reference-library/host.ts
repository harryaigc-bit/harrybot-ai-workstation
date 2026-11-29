/**
 * Where the reference library package is read from, and the one open reader of it.
 *
 * The package's `database.db` is NOT the app's own database: the app keeps its own Global database at
 * `<userData>/data/database.db`, and a package unpacked over it would destroy it. So the package lives in a directory of
 * its own: the environment's `HAIRUIBO_REFERENCE_LIBRARY_DIR`, else the directory the author chose (saved in
 * `<userData>/reference-library.json`), else `<userData>/reference-library`. A database that turns out to be the app's own
 * is refused as a package.
 *
 * A replaced package (the whole-package replacement the package is delivered as) is noticed by the file signature of
 * database.db and read again; nothing is written, moved or deleted.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ReferenceLibraryStatus } from '@hairuibo/ipc-contracts';
import { DATABASE_FILE, ReferenceLibrary, ReferenceLibraryError } from './reference-library';

export const ENVIRONMENT_VARIABLE = 'HAIRUIBO_REFERENCE_LIBRARY_DIR';
export const CONFIG_FILE = 'reference-library.json';
export const DEFAULT_DIRECTORY_NAME = 'reference-library';

export interface ReferenceLibraryHostDeps {
  readonly userDataDirectory: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
}

export class ReferenceLibraryHost {
  private current: ReferenceLibrary | null = null;
  private lastError: ReferenceLibraryError | null = null;

  constructor(private readonly deps: ReferenceLibraryHostDeps) {}

  get defaultDirectory(): string {
    return join(this.deps.userDataDirectory, DEFAULT_DIRECTORY_NAME);
  }

  private get configPath(): string {
    return join(this.deps.userDataDirectory, CONFIG_FILE);
  }

  private savedDirectory(): string | null {
    try {
      const parsed = JSON.parse(readFileSync(this.configPath, 'utf8')) as { directory?: unknown };
      return typeof parsed.directory === 'string' && parsed.directory.trim() !== ''
        ? parsed.directory
        : null;
    } catch {
      return null;
    }
  }

  resolveDirectory(): { directory: string; source: ReferenceLibraryStatus['directorySource'] } {
    const fromEnvironment = this.deps.environment[ENVIRONMENT_VARIABLE];
    if (fromEnvironment !== undefined && fromEnvironment.trim() !== '')
      return { directory: resolve(fromEnvironment), source: 'environment' };
    const saved = this.savedDirectory();
    if (saved !== null) return { directory: resolve(saved), source: 'saved' };
    return { directory: this.defaultDirectory, source: 'default' };
  }

  /** The open reader, (re)opened when the directory or the package file changed; null while there is no usable package. */
  library(): ReferenceLibrary | null {
    const { directory } = this.resolveDirectory();
    const signature = ReferenceLibrary.signatureOf(directory);
    if (
      this.current &&
      this.current.directory === directory &&
      this.current.signature === signature
    )
      return this.current;
    this.dispose();
    this.lastError = null;
    if (signature === null) {
      this.lastError = new ReferenceLibraryError(
        'missing',
        `在 ${directory} 里没有找到 ${DATABASE_FILE}。`,
      );
      return null;
    }
    try {
      this.current = ReferenceLibrary.open(directory);
    } catch (error) {
      this.lastError =
        error instanceof ReferenceLibraryError
          ? error
          : new ReferenceLibraryError('invalid', '资料库数据包无法读取。');
      return null;
    }
    return this.current;
  }

  status(): ReferenceLibraryStatus {
    const { directory, source } = this.resolveDirectory();
    const library = this.library();
    const base = {
      directory,
      directorySource: source,
      defaultDirectory: this.defaultDirectory,
    };
    if (library === null) {
      const error = this.lastError;
      return {
        ...base,
        state: error?.reason === 'invalid' ? 'invalid' : 'missing',
        version: null,
        schemaVersion: null,
        releasedAt: null,
        totalRows: null,
        searchAvailable: false,
        imagesAvailable: false,
        message:
          error?.message ??
          `还没有资料库数据包。请把数据包解压到 ${directory}，或选择已解压的目录。`,
      };
    }
    const manifest = library.manifest;
    return {
      ...base,
      state: 'ready',
      version: manifest?.version ?? null,
      schemaVersion: manifest?.schema_version ?? null,
      releasedAt: manifest?.released_at ?? null,
      totalRows: manifest?.total_rows ?? null,
      searchAvailable: library.searchAvailable,
      imagesAvailable: library.imagesAvailable,
      message: library.imagesAvailable
        ? null
        : '数据包里没有 images/ 目录：条目可以浏览，图片不会显示。',
    };
  }

  /** Remember the directory the author chose; the package in it must open as a reference library. */
  chooseDirectory(directory: string): ReferenceLibraryStatus {
    const chosen = resolve(directory);
    if (ReferenceLibrary.signatureOf(chosen) === null)
      throw new ReferenceLibraryError(
        'missing',
        `在这个目录里没有找到 ${DATABASE_FILE}。请选择解压后的数据包根目录。`,
      );
    ReferenceLibrary.open(chosen).close(); // refuses the app's own database and anything that is not the package
    mkdirSync(this.deps.userDataDirectory, { recursive: true });
    writeFileSync(this.configPath, `${JSON.stringify({ directory: chosen }, null, 2)}\n`, 'utf8');
    this.dispose();
    return this.status();
  }

  /** Back to the default directory inside the app data. */
  resetDirectory(): ReferenceLibraryStatus {
    if (existsSync(this.configPath)) writeFileSync(this.configPath, '{}\n', 'utf8');
    this.dispose();
    return this.status();
  }

  dispose(): void {
    this.current?.close();
    this.current = null;
  }
}
