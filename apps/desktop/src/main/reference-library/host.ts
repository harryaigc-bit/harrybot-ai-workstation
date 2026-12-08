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
  private cachedDir: { readonly value: { directory: string; source: ReferenceLibraryStatus['directorySource'] }; readonly expiresAt: number } | null = null;
  private cachedSignature: { readonly directory: string; readonly value: string | null; readonly expiresAt: number } | null = null;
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
    const now = Date.now();
    if (this.cachedDir && now < this.cachedDir.expiresAt) return this.cachedDir.value;
    const fromEnvironment = this.deps.environment[ENVIRONMENT_VARIABLE];
    const resolved =
      fromEnvironment !== undefined && fromEnvironment.trim() !== ''
        ? { directory: resolve(fromEnvironment), source: 'environment' as const }
        : (() => {
            const saved = this.savedDirectory();
            return saved !== null
              ? { directory: resolve(saved), source: 'saved' as const }
              : { directory: this.defaultDirectory, source: 'default' as const };
          })();
    this.cachedDir = { value: resolved, expiresAt: now + 2000 };
    return resolved;
  }
  library(): ReferenceLibrary | null {
    const { directory } = this.resolveDirectory();
    const now = Date.now();
    const signature =
      this.cachedSignature && this.cachedSignature.directory === directory && now < this.cachedSignature.expiresAt
        ? this.cachedSignature.value
        : (() => {
            const s = ReferenceLibrary.signatureOf(directory);
            this.cachedSignature = { directory, value: s, expiresAt: now + 2000 };
            return s;
          })();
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
  chooseDirectory(directory: string): ReferenceLibraryStatus {
    const chosen = resolve(directory);
    if (ReferenceLibrary.signatureOf(chosen) === null)
      throw new ReferenceLibraryError(
        'missing',
        `在这个目录里没有找到 ${DATABASE_FILE}。请选择解压后的数据包根目录。`,
      );
    ReferenceLibrary.open(chosen).close();
    mkdirSync(this.deps.userDataDirectory, { recursive: true });
    writeFileSync(this.configPath, `${JSON.stringify({ directory: chosen }, null, 2)}\n`, 'utf8');
    this.dispose();
    return this.status();
  }
  resetDirectory(): ReferenceLibraryStatus {
    if (existsSync(this.configPath)) writeFileSync(this.configPath, '{}\n', 'utf8');
    this.dispose();
    return this.status();
  }
  dispose(): void {
    this.cachedDir = null;
    this.cachedSignature = null;
    this.current?.close();
    this.current = null;
  }
}
