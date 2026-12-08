import {
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  unlinkSync,
  mkdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  PROJECT_MANIFEST_FORMAT,
  PROJECT_MANIFEST_FORMAT_VERSION,
  type ProjectManifest,
} from '@hairuibo/shared-types';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type { Project } from './project-repository';
import { assertDefined } from '@hairuibo/shared-types';
export const MANIFEST_FILE_NAME = 'project.manifest.json' as const;
const MAX_MANIFEST_SIZE = 64 * 1024;
export interface ManifestValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly manifest?: ProjectManifest;
}
export class ProjectManifestService {
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.logger = logger;
  }
  readManifest(projectRoot: string): ProjectManifest | null {
    const manifestPath = join(projectRoot, MANIFEST_FILE_NAME);
    if (!existsSync(manifestPath)) {
      return null;
    }
    try {
      const raw = readFileSync(manifestPath, 'utf-8');
      if (raw.length > MAX_MANIFEST_SIZE) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
          `Manifest file exceeds maximum size (${MAX_MANIFEST_SIZE} bytes)`,
          { path: manifestPath, size: raw.length },
        );
      }
      const parsed = JSON.parse(raw) as unknown;
      const result = this.validateManifest(parsed);
      if (!result.valid) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
          `Invalid manifest: ${result.errors.join('; ')}`,
          { path: manifestPath, errors: result.errors },
        );
      }
      return assertDefined(
        result.manifest,
        'Expected defined value (result.manifest) in project-manifest-service.ts',
      );
    } catch (error: unknown) {
      if (error instanceof HairuiboError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('JSON') || message.includes('parse') || message.includes('Unexpected')) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
          `Failed to parse manifest: ${message}`,
          { path: manifestPath },
        );
      }
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
        `Failed to read manifest: ${message}`,
        { path: manifestPath },
      );
    }
  }
  readManifestSafe(projectRoot: string): {
    manifest: ProjectManifest | null;
    error: string | null;
  } {
    try {
      const manifest = this.readManifest(projectRoot);
      return { manifest, error: null };
    } catch (error: unknown) {
      if (error instanceof HairuiboError) {
        return { manifest: null, error: error.message };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { manifest: null, error: message };
    }
  }
  writeManifest(projectRoot: string, manifest: ProjectManifest): void {
    const manifestPath = join(projectRoot, MANIFEST_FILE_NAME);
    const tempFileName = `.manifest-${randomUUID()}.tmp`;
    const tempPath = join(projectRoot, tempFileName);
    const result = this.validateManifest(manifest);
    if (!result.valid) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
        `Cannot write invalid manifest: ${result.errors.join('; ')}`,
        { errors: result.errors },
      );
    }
    if (!existsSync(projectRoot)) {
      mkdirSync(projectRoot, { recursive: true });
    }
    try {
      const content = JSON.stringify(manifest, null, 2) + '\n';
      writeFileSync(tempPath, content, 'utf-8');
      renameSync(tempPath, manifestPath);
      this.logger?.debug('project.manifest.json written', {
        projectId: manifest.projectId,
        path: manifestPath,
      });
    } catch (error: unknown) {
      try {
        if (existsSync(tempPath)) {
          unlinkSync(tempPath);
        }
      } catch {
        // Best-effort cleanup
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
        `Failed to write manifest: ${message}`,
        { path: manifestPath },
      );
    }
  }
  validateManifest(data: unknown): ManifestValidationResult {
    const errors: string[] = [];
    if (data === null || data === undefined || typeof data !== 'object' || Array.isArray(data)) {
      return {
        valid: false,
        errors: ['Manifest must be a non-null object'],
      };
    }
    const obj = data as Record<string, unknown>;
    if (obj['format'] !== PROJECT_MANIFEST_FORMAT) {
      errors.push(`Invalid format: expected '${PROJECT_MANIFEST_FORMAT}', got '${obj['format']}'`);
    }
    if (
      typeof obj['formatVersion'] !== 'number' ||
      obj['formatVersion'] < 1 ||
      !Number.isInteger(obj['formatVersion'])
    ) {
      errors.push(
        `Invalid formatVersion: expected positive integer, got '${obj['formatVersion']}'`,
      );
    }
    if (typeof obj['projectId'] !== 'string' || !isValidUUID(obj['projectId'])) {
      errors.push(`Invalid projectId: expected valid UUID, got '${obj['projectId']}'`);
    }
    if (typeof obj['projectName'] !== 'string' || obj['projectName'].trim().length === 0) {
      errors.push(`Invalid projectName: expected non-empty string, got '${obj['projectName']}'`);
    }
    if (typeof obj['projectType'] !== 'string' || obj['projectType'].trim().length === 0) {
      errors.push(`Invalid projectType: expected non-empty string, got '${obj['projectType']}'`);
    }
    if (
      typeof obj['projectFormatVersion'] !== 'number' ||
      obj['projectFormatVersion'] < 1 ||
      !Number.isInteger(obj['projectFormatVersion'])
    ) {
      errors.push(
        `Invalid projectFormatVersion: expected positive integer, got '${obj['projectFormatVersion']}'`,
      );
    }
    if (typeof obj['createdAt'] !== 'string' || !isValidISO(obj['createdAt'])) {
      errors.push(`Invalid createdAt: expected ISO 8601 string, got '${obj['createdAt']}'`);
    }
    if (typeof obj['updatedAt'] !== 'string' || !isValidISO(obj['updatedAt'])) {
      errors.push(`Invalid updatedAt: expected ISO 8601 string, got '${obj['updatedAt']}'`);
    }
    if (obj['appMinVersion'] !== undefined && typeof obj['appMinVersion'] !== 'string') {
      errors.push(`Invalid appMinVersion: expected string, got '${typeof obj['appMinVersion']}'`);
    }
    if (
      obj['appLastOpenedVersion'] !== undefined &&
      typeof obj['appLastOpenedVersion'] !== 'string'
    ) {
      errors.push(
        `Invalid appLastOpenedVersion: expected string, got '${typeof obj['appLastOpenedVersion']}'`,
      );
    }
    if (
      obj['integrity'] !== undefined &&
      (typeof obj['integrity'] !== 'object' ||
        obj['integrity'] === null ||
        Array.isArray(obj['integrity']))
    ) {
      errors.push(`Invalid integrity: expected object, got '${typeof obj['integrity']}'`);
    }
    if (
      obj['metadata'] !== undefined &&
      (typeof obj['metadata'] !== 'object' ||
        obj['metadata'] === null ||
        Array.isArray(obj['metadata']))
    ) {
      errors.push(`Invalid metadata: expected object, got '${typeof obj['metadata']}'`);
    }
    if (errors.length > 0) {
      return { valid: false, errors };
    }
    const manifest: ProjectManifest = {
      format: obj['format'] as typeof PROJECT_MANIFEST_FORMAT,
      formatVersion: obj['formatVersion'] as number,
      projectId: obj['projectId'] as string,
      projectName: obj['projectName'] as string,
      projectType: obj['projectType'] as string,
      projectFormatVersion: obj['projectFormatVersion'] as number,
      createdAt: obj['createdAt'] as string,
      updatedAt: obj['updatedAt'] as string,
      ...(obj['appMinVersion'] !== undefined
        ? { appMinVersion: obj['appMinVersion'] as string }
        : {}),
      ...(obj['appLastOpenedVersion'] !== undefined
        ? { appLastOpenedVersion: obj['appLastOpenedVersion'] as string }
        : {}),
      ...(obj['integrity'] !== undefined
        ? { integrity: obj['integrity'] as Record<string, unknown> }
        : {}),
      ...(obj['metadata'] !== undefined
        ? { metadata: obj['metadata'] as Record<string, unknown> }
        : {}),
    };
    return { valid: true, errors: [], manifest };
  }
  createManifestFromProject(
    project: Project,
    options?: {
      readonly appMinVersion?: string;
      readonly appLastOpenedVersion?: string;
      readonly metadata?: Record<string, unknown>;
    },
  ): ProjectManifest {
    const now = new Date().toISOString();
    return {
      format: PROJECT_MANIFEST_FORMAT,
      formatVersion: PROJECT_MANIFEST_FORMAT_VERSION,
      projectId: project.id,
      projectName: project.name,
      projectType: project.type,
      projectFormatVersion: project.projectFormatVersion,
      createdAt: project.createdAt,
      updatedAt: now,
      ...(options?.appMinVersion ? { appMinVersion: options.appMinVersion } : {}),
      ...(options?.appLastOpenedVersion
        ? { appLastOpenedVersion: options.appLastOpenedVersion }
        : {}),
      ...(options?.metadata ? { metadata: options.metadata } : {}),
    };
  }
  refreshManifest(
    projectRoot: string,
    project: Project,
    options?: {
      readonly appLastOpenedVersion?: string;
    },
  ): ProjectManifest {
    const existing = this.readManifestSafe(projectRoot);
    const existingManifest = existing.manifest;
    if (existingManifest !== null && existingManifest.projectId !== project.id) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
        `Manifest projectId (${existingManifest.projectId}) does not match DB projectId (${project.id})`,
        {
          manifestProjectId: existingManifest.projectId,
          dbProjectId: project.id,
        },
      );
    }
    const refreshed: ProjectManifest = {
      format: PROJECT_MANIFEST_FORMAT,
      formatVersion: PROJECT_MANIFEST_FORMAT_VERSION,
      projectId: project.id,
      projectName: project.name, // DB wins over manifest cache
      projectType: project.type, // DB wins over manifest cache
      projectFormatVersion: project.projectFormatVersion,
      createdAt: project.createdAt,
      updatedAt: new Date().toISOString(),
      ...(existingManifest?.appMinVersion ? { appMinVersion: existingManifest.appMinVersion } : {}),
      ...(options?.appLastOpenedVersion
        ? { appLastOpenedVersion: options.appLastOpenedVersion }
        : existingManifest?.appLastOpenedVersion
          ? { appLastOpenedVersion: existingManifest.appLastOpenedVersion }
          : {}),
      ...(existingManifest?.integrity ? { integrity: existingManifest.integrity } : {}),
      ...(existingManifest?.metadata ? { metadata: existingManifest.metadata } : {}),
    };
    this.writeManifest(projectRoot, refreshed);
    return refreshed;
  }
  verifyManifestProjectId(manifest: ProjectManifest, expectedProjectId: string): void {
    if (manifest.projectId !== expectedProjectId) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
        `Manifest projectId (${manifest.projectId}) does not match expected (${expectedProjectId})`,
        {
          manifestProjectId: manifest.projectId,
          expectedProjectId,
        },
      );
    }
  }
  checkFormatCompatibility(
    manifest: ProjectManifest,
  ): 'COMPATIBLE' | 'NEEDS_MIGRATION' | 'UNSUPPORTED_NEWER_VERSION' {
    const currentVersion = PROJECT_MANIFEST_FORMAT_VERSION;
    if (manifest.formatVersion === currentVersion) {
      return 'COMPATIBLE';
    }
    if (manifest.formatVersion < currentVersion) {
      return 'NEEDS_MIGRATION';
    }
    return 'UNSUPPORTED_NEWER_VERSION';
  }
  manifestExists(projectRoot: string): boolean {
    return existsSync(join(projectRoot, MANIFEST_FILE_NAME));
  }
}
function isValidUUID(value: string): boolean {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(value);
}
function isValidISO(value: string): boolean {
  const isoRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;
  if (!isoRegex.test(value)) {
    return false;
  }
  const date = new Date(value);
  return !isNaN(date.getTime());
}
