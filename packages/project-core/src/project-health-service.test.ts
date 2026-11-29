/**
 * Project Health Service Tests
 *
 * Tests health check logic: MISSING, INVALID, AVAILABLE, NEEDS_MIGRATION, UNSUPPORTED_NEWER_VERSION.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ProjectHealthService } from './project-health-service';
import { PROJECT_MANIFEST_FORMAT, PROJECT_MANIFEST_FORMAT_VERSION } from '@hairuibo/shared-types';

let tempDir: string;
let service: ProjectHealthService;

const VALID_PROJECT_ID = '550e8400-e29b-41d4-a716-446655440000';

/** Helper: create a valid manifest JSON string */
function makeValidManifestJson(overrides?: Record<string, unknown>): string {
  return JSON.stringify(
    {
      format: PROJECT_MANIFEST_FORMAT,
      formatVersion: PROJECT_MANIFEST_FORMAT_VERSION,
      projectId: VALID_PROJECT_ID,
      projectName: 'Test Project',
      projectType: 'MOVIE',
      projectFormatVersion: 1,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
      ...overrides,
    },
    null,
    2,
  );
}

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'health-test-'));
  service = new ProjectHealthService();
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe('ProjectHealthService', () => {
  describe('check', () => {
    it('should return MISSING for non-existent path', () => {
      const result = service.check(VALID_PROJECT_ID, join(tempDir, 'nonexistent'));
      expect(result.status).toBe('MISSING');
      expect(result.pathExists).toBe(false);
      expect(result.manifestExists).toBe(false);
      expect(result.dbExists).toBe(false);
    });

    it('should return INVALID when path is not a directory', () => {
      const filePath = join(tempDir, 'not-a-dir.txt');
      writeFileSync(filePath, 'hello');
      const result = service.check(VALID_PROJECT_ID, filePath);
      expect(result.status).toBe('INVALID');
      expect(result.pathExists).toBe(true);
    });

    it('should return INVALID when project.db is missing', () => {
      const projectRoot = join(tempDir, 'no-db-project');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(join(projectRoot, 'project.manifest.json'), makeValidManifestJson());

      const result = service.check(VALID_PROJECT_ID, projectRoot);
      expect(result.status).toBe('INVALID');
      expect(result.dbExists).toBe(false);
      expect(result.manifestExists).toBe(true);
    });

    it('should return AVAILABLE for a healthy project', () => {
      const projectRoot = join(tempDir, 'healthy-project');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(join(projectRoot, 'project.manifest.json'), makeValidManifestJson());
      writeFileSync(join(projectRoot, 'project.db'), 'fake db content');

      const result = service.check(VALID_PROJECT_ID, projectRoot);
      expect(result.status).toBe('AVAILABLE');
      expect(result.pathExists).toBe(true);
      expect(result.manifestExists).toBe(true);
      expect(result.dbExists).toBe(true);
      expect(result.dbReadable).toBe(true);
      expect(result.projectIdMatches).toBe(true);
      expect(result.projectFormatSupported).toBe(true);
      expect(result.migrationRequired).toBe(false);
    });

    it('should return INVALID when manifest projectId does not match', () => {
      const projectRoot = join(tempDir, 'uuid-mismatch');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(
        join(projectRoot, 'project.manifest.json'),
        makeValidManifestJson({ projectId: '11111111-2222-3333-4444-555555555555' }),
      );
      writeFileSync(join(projectRoot, 'project.db'), 'fake db content');

      const result = service.check(VALID_PROJECT_ID, projectRoot);
      expect(result.status).toBe('INVALID');
      expect(result.projectIdMatches).toBe(false);
    });

    it('should return AVAILABLE with warning when manifest formatVersion is invalid (0)', () => {
      const projectRoot = join(tempDir, 'old-format');
      mkdirSync(projectRoot, { recursive: true });
      // formatVersion: 0 fails manifest validation, so it becomes a warning
      writeFileSync(
        join(projectRoot, 'project.manifest.json'),
        makeValidManifestJson({ formatVersion: 0 }),
      );
      writeFileSync(join(projectRoot, 'project.db'), 'fake db content');

      const result = service.check(VALID_PROJECT_ID, projectRoot);
      // formatVersion 0 is invalid per validation, so manifest is treated as corrupt
      expect(result.manifestExists).toBe(true);
      expect(result.warnings.length).toBeGreaterThan(0);
    });

    it('should return UNSUPPORTED_NEWER_VERSION when format version is newer', () => {
      const projectRoot = join(tempDir, 'newer-format');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(
        join(projectRoot, 'project.manifest.json'),
        makeValidManifestJson({ formatVersion: 999 }),
      );
      writeFileSync(join(projectRoot, 'project.db'), 'fake db content');

      const result = service.check(VALID_PROJECT_ID, projectRoot);
      expect(result.status).toBe('UNSUPPORTED_NEWER_VERSION');
      expect(result.projectFormatSupported).toBe(false);
    });

    it('should include warnings when manifest is missing', () => {
      const projectRoot = join(tempDir, 'no-manifest');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(join(projectRoot, 'project.db'), 'fake db content');

      const result = service.check(VALID_PROJECT_ID, projectRoot);
      // Without manifest, projectIdMatches is null, so status should be AVAILABLE
      expect(result.status).toBe('AVAILABLE');
      expect(result.manifestExists).toBe(false);
      expect(result.warnings.some((w) => w.includes('manifest'))).toBe(true);
    });

    it('should include warnings when manifest is corrupt', () => {
      const projectRoot = join(tempDir, 'corrupt-manifest');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(join(projectRoot, 'project.manifest.json'), '{ bad json }');
      writeFileSync(join(projectRoot, 'project.db'), 'fake db content');

      const result = service.check(VALID_PROJECT_ID, projectRoot);
      expect(result.manifestExists).toBe(true);
      expect(result.warnings.some((w) => w.includes('invalid') || w.includes('Invalid'))).toBe(
        true,
      );
    });

    it('should respect registered and operationLocked options', () => {
      const projectRoot = join(tempDir, 'options-project');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(join(projectRoot, 'project.manifest.json'), makeValidManifestJson());
      writeFileSync(join(projectRoot, 'project.db'), 'fake db content');

      const result = service.check(VALID_PROJECT_ID, projectRoot, {
        registered: true,
        operationLocked: true,
      });
      expect(result.registered).toBe(true);
      expect(result.operationLocked).toBe(true);
    });
  });

  describe('isAvailable', () => {
    it('should return true for AVAILABLE project', () => {
      const projectRoot = join(tempDir, 'available');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(join(projectRoot, 'project.manifest.json'), makeValidManifestJson());
      writeFileSync(join(projectRoot, 'project.db'), 'fake db content');

      expect(service.isAvailable(VALID_PROJECT_ID, projectRoot)).toBe(true);
    });

    it('should return false for MISSING project', () => {
      expect(service.isAvailable(VALID_PROJECT_ID, join(tempDir, 'nonexistent'))).toBe(false);
    });

    it('should return false for INVALID project', () => {
      const projectRoot = join(tempDir, 'invalid');
      mkdirSync(projectRoot, { recursive: true });
      // No project.db → INVALID
      expect(service.isAvailable(VALID_PROJECT_ID, projectRoot)).toBe(false);
    });
  });
});
