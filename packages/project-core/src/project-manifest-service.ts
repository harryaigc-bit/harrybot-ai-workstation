/**
 * Project Manifest Service
 *
 * Manages `project.manifest.json` at the root of each project directory.
 *
 * Key principles:
 * - Manifest is NOT the source of truth — project.db is.
 * - projectName / projectType in manifest are cache/identification only.
 * - If manifest differs from DB, DB wins and manifest is safely refreshed.
 * - Manifest write uses atomic temp + rename/replace pattern.
 * - Users cannot bypass UUID validation by forging a manifest.
 *
 * Uses:
 * - Quick identification of Hairuibo Project directories
 * - UUID validation for rebind/relocate/import/export
 * - Compatibility check (format version)
 * - Restore verification
 */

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

// ---- Constants ----

/** File name for the project manifest */
export const MANIFEST_FILE_NAME = 'project.manifest.json' as const;

/** Maximum manifest file size in bytes (64 KB) */
const MAX_MANIFEST_SIZE = 64 * 1024;

// ---- Validation Result ----

/** Result of manifest validation */
export interface ManifestValidationResult {
  /** Whether the manifest is valid */
  readonly valid: boolean;
  /** Validation errors (if any) */
  readonly errors: readonly string[];
  /** The parsed manifest (if valid) */
  readonly manifest?: ProjectManifest;
}

// ---- Manifest Service ----

/**
 * Project Manifest Service
 *
 * Handles reading, writing, validating, and refreshing project.manifest.json.
 * All writes are atomic (temp file + rename) to prevent corruption.
 */
export class ProjectManifestService {
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  // ---- Read ----

  /**
   * Read and parse project.manifest.json from a project root directory.
   *
   * Returns null if the manifest file does not exist.
   * Throws HairuiboError if the manifest exists but is invalid/corrupt.
   */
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

      // JSON parse error → invalid manifest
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

  /**
   * Read manifest, returning null for both missing and invalid manifests.
   * Useful for health checks where invalid manifest should not throw.
   */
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

  // ---- Write (Atomic) ----

  /**
   * Write project.manifest.json atomically.
   *
   * Uses temp file + rename pattern to prevent corruption:
   * 1. Write to temp file in same directory
   * 2. Rename temp file to final name (atomic on same filesystem)
   *
   * If the write fails, the original manifest (if any) is preserved.
   */
  writeManifest(projectRoot: string, manifest: ProjectManifest): void {
    const manifestPath = join(projectRoot, MANIFEST_FILE_NAME);
    const tempFileName = `.manifest-${randomUUID()}.tmp`;
    const tempPath = join(projectRoot, tempFileName);

    // Validate before writing
    const result = this.validateManifest(manifest);
    if (!result.valid) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
        `Cannot write invalid manifest: ${result.errors.join('; ')}`,
        { errors: result.errors },
      );
    }

    // Ensure project root exists
    if (!existsSync(projectRoot)) {
      mkdirSync(projectRoot, { recursive: true });
    }

    try {
      // Step 1: Write to temp file
      const content = JSON.stringify(manifest, null, 2) + '\n';
      writeFileSync(tempPath, content, 'utf-8');

      // Step 2: Atomic rename (same filesystem = atomic on most OS)
      renameSync(tempPath, manifestPath);

      this.logger?.debug('project.manifest.json written', {
        projectId: manifest.projectId,
        path: manifestPath,
      });
    } catch (error: unknown) {
      // Clean up temp file on failure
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

  // ---- Validate ----

  /**
   * Validate a parsed manifest object.
   *
   * Checks:
   * - format field is 'hairuibo-project'
   * - formatVersion is a positive number
   * - projectId is a valid UUID string
   * - projectName is a non-empty string
   * - projectType is a non-empty string
   * - projectFormatVersion is a positive number
   * - createdAt is a valid ISO 8601 string
   * - updatedAt is a valid ISO 8601 string
   * - optional fields have correct types if present
   */
  validateManifest(data: unknown): ManifestValidationResult {
    const errors: string[] = [];

    if (data === null || data === undefined || typeof data !== 'object' || Array.isArray(data)) {
      return {
        valid: false,
        errors: ['Manifest must be a non-null object'],
      };
    }

    const obj = data as Record<string, unknown>;

    // format
    if (obj['format'] !== PROJECT_MANIFEST_FORMAT) {
      errors.push(`Invalid format: expected '${PROJECT_MANIFEST_FORMAT}', got '${obj['format']}'`);
    }

    // formatVersion
    if (
      typeof obj['formatVersion'] !== 'number' ||
      obj['formatVersion'] < 1 ||
      !Number.isInteger(obj['formatVersion'])
    ) {
      errors.push(
        `Invalid formatVersion: expected positive integer, got '${obj['formatVersion']}'`,
      );
    }

    // projectId
    if (typeof obj['projectId'] !== 'string' || !isValidUUID(obj['projectId'])) {
      errors.push(`Invalid projectId: expected valid UUID, got '${obj['projectId']}'`);
    }

    // projectName
    if (typeof obj['projectName'] !== 'string' || obj['projectName'].trim().length === 0) {
      errors.push(`Invalid projectName: expected non-empty string, got '${obj['projectName']}'`);
    }

    // projectType
    if (typeof obj['projectType'] !== 'string' || obj['projectType'].trim().length === 0) {
      errors.push(`Invalid projectType: expected non-empty string, got '${obj['projectType']}'`);
    }

    // projectFormatVersion
    if (
      typeof obj['projectFormatVersion'] !== 'number' ||
      obj['projectFormatVersion'] < 1 ||
      !Number.isInteger(obj['projectFormatVersion'])
    ) {
      errors.push(
        `Invalid projectFormatVersion: expected positive integer, got '${obj['projectFormatVersion']}'`,
      );
    }

    // createdAt
    if (typeof obj['createdAt'] !== 'string' || !isValidISO(obj['createdAt'])) {
      errors.push(`Invalid createdAt: expected ISO 8601 string, got '${obj['createdAt']}'`);
    }

    // updatedAt
    if (typeof obj['updatedAt'] !== 'string' || !isValidISO(obj['updatedAt'])) {
      errors.push(`Invalid updatedAt: expected ISO 8601 string, got '${obj['updatedAt']}'`);
    }

    // Optional fields type check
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

    // Build the typed manifest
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

  // ---- Create from Project ----

  /**
   * Create a new manifest from a Project entity.
   *
   * This is used when:
   * - Creating a new project
   * - Refreshing a manifest from DB data
   */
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

  // ---- Refresh (DB wins) ----

  /**
   * Refresh manifest from project.db data.
   *
   * If the manifest cache differs from the DB, the DB wins.
   * This is called during project open to ensure consistency.
   *
   * Returns the refreshed manifest (also writes it to disk).
   */
  refreshManifest(
    projectRoot: string,
    project: Project,
    options?: {
      readonly appLastOpenedVersion?: string;
    },
  ): ProjectManifest {
    const existing = this.readManifestSafe(projectRoot);
    const existingManifest = existing.manifest;

    // Verify UUID match — if manifest exists, its projectId must match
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

    // Build updated manifest from DB data (DB is source of truth)
    const refreshed: ProjectManifest = {
      format: PROJECT_MANIFEST_FORMAT,
      formatVersion: PROJECT_MANIFEST_FORMAT_VERSION,
      projectId: project.id,
      projectName: project.name, // DB wins over manifest cache
      projectType: project.type, // DB wins over manifest cache
      projectFormatVersion: project.projectFormatVersion,
      createdAt: project.createdAt,
      updatedAt: new Date().toISOString(),
      // Preserve optional fields from existing manifest if present
      ...(existingManifest?.appMinVersion ? { appMinVersion: existingManifest.appMinVersion } : {}),
      ...(options?.appLastOpenedVersion
        ? { appLastOpenedVersion: options.appLastOpenedVersion }
        : existingManifest?.appLastOpenedVersion
          ? { appLastOpenedVersion: existingManifest.appLastOpenedVersion }
          : {}),
      ...(existingManifest?.integrity ? { integrity: existingManifest.integrity } : {}),
      ...(existingManifest?.metadata ? { metadata: existingManifest.metadata } : {}),
    };

    // Write the refreshed manifest
    this.writeManifest(projectRoot, refreshed);

    return refreshed;
  }

  // ---- Verify UUID ----

  /**
   * Verify that a manifest's projectId matches an expected projectId.
   *
   * Used during rebind, relocate, restore, import to prevent UUID spoofing.
   * Users cannot bypass UUID validation by forging a manifest.
   */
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

  // ---- Check Format Compatibility ----

  /**
   * Check if a manifest's format version is compatible with the current app.
   *
   * Returns:
   * - 'COMPATIBLE' — can open normally
   * - 'NEEDS_MIGRATION' — older format, needs migration
   * - 'UNSUPPORTED_NEWER_VERSION' — newer format, cannot open
   */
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

  // ---- Manifest Exists ----

  /**
   * Check if a manifest file exists at the project root.
   */
  manifestExists(projectRoot: string): boolean {
    return existsSync(join(projectRoot, MANIFEST_FILE_NAME));
  }
}

// ---- Helpers ----

/** Validate UUID format (v4-like) */
function isValidUUID(value: string): boolean {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(value);
}

/** Validate ISO 8601 date string */
function isValidISO(value: string): boolean {
  const isoRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;
  if (!isoRegex.test(value)) {
    return false;
  }
  const date = new Date(value);
  return !isNaN(date.getTime());
}
