import { accessSync, constants, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
export const PORTABLE_USER_DATA_DIR_NAME = 'user-data';
export const STORAGE_LOCATION_FILE = 'storage-location.json';
export type UserDataStorageMode = 'portable' | 'system' | 'env';
export interface ResolvedUserDataLocation {
  readonly userDataPath: string;
  readonly mode: UserDataStorageMode;
  readonly softwareDir: string;
}
export interface ResolveAppUserDataOptions {
  readonly envUserData?: string | undefined;
  readonly isPackaged: boolean;
  readonly exePath: string;
  readonly defaultUserData: string;
}
let activeLocation: ResolvedUserDataLocation | null = null;
function readConfiguredUserDataDir(softwareDir: string): string | null {
  try {
    const raw = readFileSync(join(softwareDir, STORAGE_LOCATION_FILE), 'utf8');
    const parsed = JSON.parse(raw) as { userDataDir?: unknown };
    return typeof parsed.userDataDir === 'string' && parsed.userDataDir.trim() !== ''
      ? parsed.userDataDir.trim()
      : null;
  } catch {
    return null;
  }
}
function isWritableDirectory(dirPath: string): boolean {
  try {
    mkdirSync(dirPath, { recursive: true });
    accessSync(dirPath, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}
export function resolveAppUserDataPath(options: ResolveAppUserDataOptions): ResolvedUserDataLocation {
  const softwareDir = dirname(resolve(options.exePath));
  const envDir = options.envUserData?.trim();
  if (envDir) {
    return {
      userDataPath: resolve(envDir),
      mode: 'env',
      softwareDir,
    };
  }
  if (options.isPackaged) {
    const configured = readConfiguredUserDataDir(softwareDir);
    const candidate = configured
      ? resolve(softwareDir, configured)
      : join(softwareDir, PORTABLE_USER_DATA_DIR_NAME);
    if (isWritableDirectory(candidate)) {
      return {
        userDataPath: candidate,
        mode: 'portable',
        softwareDir,
      };
    }
  }
  return {
    userDataPath: resolve(options.defaultUserData),
    mode: 'system',
    softwareDir,
  };
}
export function setActiveStorageLocation(location: ResolvedUserDataLocation): void {
  activeLocation = location;
}
export function getConfiguredUserDataPath(): string | null {
  if (activeLocation) return activeLocation.userDataPath;
  const envDir = process.env['HAIRUIBO_AGENT_USER_DATA']?.trim();
  return envDir ? resolve(envDir) : null;
}
export function getActiveStorageLocation(
  fallback: Omit<ResolvedUserDataLocation, 'mode'>,
): ResolvedUserDataLocation {
  if (activeLocation) return activeLocation;
  return {
    ...fallback,
    mode: process.env['HAIRUIBO_AGENT_USER_DATA']?.trim() ? 'env' : 'system',
  };
}
