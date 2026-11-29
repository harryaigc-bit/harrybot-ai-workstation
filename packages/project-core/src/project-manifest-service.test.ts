/**
 * Project Manifest Service Tests
 *
 * Tests manifest read, write, validate, refresh, UUID verification, and format compatibility.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ProjectManifestService, MANIFEST_FILE_NAME } from './project-manifest-service';
import type { Project } from './project-repository';
import {
  PROJECT_MANIFEST_FORMAT,
  PROJECT_MANIFEST_FORMAT_VERSION,
  type ProjectManifest,
} from '@hairuibo/shared-types';
import { HairuiboError } from '@hairuibo/error-codes';

let tempDir: string;
let service: ProjectManifestService;

/** Helper: create a valid manifest for testing */
function makeValidManifest(overrides?: Partial<ProjectManifest>): ProjectManifest {
  return {
    format: PROJECT_MANIFEST_FORMAT,
    formatVersion: PROJECT_MANIFEST_FORMAT_VERSION,
    projectId: '550e8400-e29b-41d4-a716-446655440000',
    projectName: 'Test Project',
    projectType: 'MOVIE',
    projectFormatVersion: 1,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'manifest-test-'));
  service = new ProjectManifestService();
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe('ProjectManifestService', () => {
  describe('validateManifest', () => {
    it('should validate a correct manifest', () => {
      const manifest = makeValidManifest();
      const result = service.validateManifest(manifest);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.manifest).toBeDefined();
      expect(result.manifest!.projectId).toBe('550e8400-e29b-41d4-a716-446655440000');
    });

    it('should reject null', () => {
      const result = service.validateManifest(null);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should reject array', () => {
      const result = service.validateManifest([]);
      expect(result.valid).toBe(false);
    });

    it('should reject wrong format field', () => {
      const result = service.validateManifest(makeValidManifest({ format: 'wrong-format' as any }));
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('format'))).toBe(true);
    });

    it('should reject invalid projectId (non-UUID)', () => {
      const result = service.validateManifest(makeValidManifest({ projectId: 'not-a-uuid' }));
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('projectId'))).toBe(true);
    });

    it('should reject empty projectName', () => {
      const result = service.validateManifest(makeValidManifest({ projectName: '   ' }));
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('projectName'))).toBe(true);
    });

    it('should reject non-integer formatVersion', () => {
      const result = service.validateManifest(makeValidManifest({ formatVersion: 1.5 }));
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('formatVersion'))).toBe(true);
    });

    it('should reject invalid createdAt', () => {
      const result = service.validateManifest(makeValidManifest({ createdAt: 'not-a-date' }));
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('createdAt'))).toBe(true);
    });

    it('should accept optional appMinVersion', () => {
      const result = service.validateManifest(makeValidManifest({ appMinVersion: '1.0.0' }));
      expect(result.valid).toBe(true);
    });

    it('should reject invalid optional appMinVersion type', () => {
      const result = service.validateManifest(makeValidManifest({ appMinVersion: 123 as any }));
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('appMinVersion'))).toBe(true);
    });
  });

  describe('writeManifest + readManifest', () => {
    it('should write and read back a valid manifest', () => {
      const manifest = makeValidManifest();
      service.writeManifest(tempDir, manifest);

      const read = service.readManifest(tempDir);
      expect(read).not.toBeNull();
      expect(read!.projectId).toBe(manifest.projectId);
      expect(read!.projectName).toBe(manifest.projectName);
      expect(read!.format).toBe(PROJECT_MANIFEST_FORMAT);
    });

    it('should return null for missing manifest', () => {
      const read = service.readManifest(tempDir);
      expect(read).toBeNull();
    });

    it('should throw HairuiboError for corrupt JSON', () => {
      writeFileSync(join(tempDir, MANIFEST_FILE_NAME), '{ invalid json }');
      expect(() => service.readManifest(tempDir)).toThrow(HairuiboError);
    });

    it('should throw HairuiboError for manifest with wrong format', () => {
      const badManifest = { ...makeValidManifest(), format: 'wrong' };
      writeFileSync(join(tempDir, MANIFEST_FILE_NAME), JSON.stringify(badManifest));
      expect(() => service.readManifest(tempDir)).toThrow(HairuiboError);
    });

    it('should throw HairuiboError when writing invalid manifest', () => {
      const badManifest = makeValidManifest({ projectId: '' });
      expect(() => service.writeManifest(tempDir, badManifest)).toThrow(HairuiboError);
    });

    it('should create project root directory if missing', () => {
      const newRoot = join(tempDir, 'new-project');
      const manifest = makeValidManifest();
      service.writeManifest(newRoot, manifest);
      expect(existsSync(join(newRoot, MANIFEST_FILE_NAME))).toBe(true);
    });
  });

  describe('readManifestSafe', () => {
    it('should return manifest for valid file', () => {
      const manifest = makeValidManifest();
      service.writeManifest(tempDir, manifest);
      const result = service.readManifestSafe(tempDir);
      expect(result.manifest).not.toBeNull();
      expect(result.error).toBeNull();
    });

    it('should return null manifest and error for invalid file', () => {
      writeFileSync(join(tempDir, MANIFEST_FILE_NAME), 'bad json');
      const result = service.readManifestSafe(tempDir);
      expect(result.manifest).toBeNull();
      expect(result.error).not.toBeNull();
    });

    it('should return null manifest and null error for missing file', () => {
      const result = service.readManifestSafe(tempDir);
      expect(result.manifest).toBeNull();
      expect(result.error).toBeNull();
    });
  });

  describe('verifyManifestProjectId', () => {
    it('should not throw when IDs match', () => {
      const manifest = makeValidManifest();
      expect(() => service.verifyManifestProjectId(manifest, manifest.projectId)).not.toThrow();
    });

    it('should throw HairuiboError when IDs mismatch', () => {
      const manifest = makeValidManifest();
      expect(() => service.verifyManifestProjectId(manifest, 'different-uuid')).toThrow(
        HairuiboError,
      );
    });
  });

  describe('checkFormatCompatibility', () => {
    it('should return COMPATIBLE for same version', () => {
      const manifest = makeValidManifest();
      expect(service.checkFormatCompatibility(manifest)).toBe('COMPATIBLE');
    });

    it('should return NEEDS_MIGRATION for older version', () => {
      const manifest = makeValidManifest({ formatVersion: 0 });
      expect(service.checkFormatCompatibility(manifest)).toBe('NEEDS_MIGRATION');
    });

    it('should return UNSUPPORTED_NEWER_VERSION for newer version', () => {
      const manifest = makeValidManifest({ formatVersion: 999 });
      expect(service.checkFormatCompatibility(manifest)).toBe('UNSUPPORTED_NEWER_VERSION');
    });
  });

  describe('manifestExists', () => {
    it('should return false when no manifest', () => {
      expect(service.manifestExists(tempDir)).toBe(false);
    });

    it('should return true when manifest exists', () => {
      service.writeManifest(tempDir, makeValidManifest());
      expect(service.manifestExists(tempDir)).toBe(true);
    });
  });

  describe('createManifestFromProject', () => {
    it('should create manifest from a project object', () => {
      const project: Project = {
        id: '550e8400-e29b-41d4-a716-446655440000',
        name: 'My Movie',
        type: 'MOVIE',
        description: null,
        aspectRatio: null,
        resolutionWidth: null,
        resolutionHeight: null,
        targetDurationSec: null,
        targetEpisodeCount: null,
        storagePath: '/tmp/test-project',
        projectFormatVersion: 1,
        metadata: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
        lastOpenedAt: null,
        archivedAt: null,
        deletedAt: null,
      };
      const manifest = service.createManifestFromProject(project, {
        appMinVersion: '1.0.0',
      });
      expect(manifest.format).toBe(PROJECT_MANIFEST_FORMAT);
      expect(manifest.projectId).toBe(project.id);
      expect(manifest.projectName).toBe(project.name);
      expect(manifest.appMinVersion).toBe('1.0.0');
    });
  });
});
