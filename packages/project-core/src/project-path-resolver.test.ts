/**
 * Project Path Resolver Tests
 *
 * Tests path resolution, validation, and directory creation.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {
  ProjectPathResolver,
  PROJECT_DB_FILE_NAME,
  PROJECT_SUBDIRS,
} from './project-path-resolver';

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'path-resolver-test-'));
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe('ProjectPathResolver', () => {
  describe('getProjectRoot', () => {
    it('should normalize and return absolute path', () => {
      const resolver = new ProjectPathResolver();
      const root = resolver.getProjectRoot(tempDir);
      expect(root).toBe(resolve(tempDir));
    });
  });

  describe('resolveProjectRoot', () => {
    it('should resolve project root from base dir and project ID', () => {
      const resolver = new ProjectPathResolver();
      const projectId = '550e8400-e29b-41d4-a716-446655440000';
      const root = resolver.resolveProjectRoot(tempDir, projectId);
      expect(root).toBe(resolve(join(tempDir, projectId)));
    });

    it('should throw for invalid project ID', () => {
      const resolver = new ProjectPathResolver();
      expect(() => resolver.resolveProjectRoot(tempDir, '')).toThrow();
      expect(() => resolver.resolveProjectRoot(tempDir, 'not-a-uuid')).toThrow();
    });

    it('should throw for invalid base dir', () => {
      const resolver = new ProjectPathResolver();
      expect(() =>
        resolver.resolveProjectRoot('', '550e8400-e29b-41d4-a716-446655440000'),
      ).toThrow();
    });
  });

  describe('getProjectDbPath', () => {
    it('should return path ending with project.db', () => {
      const resolver = new ProjectPathResolver();
      const dbPath = resolver.getProjectDbPath(tempDir);
      expect(dbPath).toBe(join(resolve(tempDir), PROJECT_DB_FILE_NAME));
    });
  });

  describe('getProjectManifestPath', () => {
    it('should return path ending with project.manifest.json', () => {
      const resolver = new ProjectPathResolver();
      const manifestPath = resolver.getProjectManifestPath(tempDir);
      expect(manifestPath).toBe(join(resolve(tempDir), 'project.manifest.json'));
    });
  });

  describe('getAssetRoot / getWorkflowRoot / getTempRoot / getLogRoot', () => {
    it('should return correct subdirectory paths', () => {
      const resolver = new ProjectPathResolver();
      const root = resolve(tempDir);

      expect(resolver.getAssetRoot(tempDir)).toBe(join(root, PROJECT_SUBDIRS.assets));
      expect(resolver.getWorkflowRoot(tempDir)).toBe(join(root, PROJECT_SUBDIRS.workflows));
      expect(resolver.getTempRoot(tempDir)).toBe(join(root, PROJECT_SUBDIRS.temp));
      expect(resolver.getLogRoot(tempDir)).toBe(join(root, PROJECT_SUBDIRS.logs));
    });
  });

  describe('ensureProjectDirectories', () => {
    it('should create all standard project directories', () => {
      const resolver = new ProjectPathResolver();
      const projectRoot = join(tempDir, 'test-project');

      const paths = resolver.ensureProjectDirectories(projectRoot);

      expect(existsSync(paths.projectRoot)).toBe(true);
      expect(existsSync(paths.assetRoot)).toBe(true);
      expect(existsSync(paths.workflowRoot)).toBe(true);
      expect(existsSync(paths.tempRoot)).toBe(true);
      expect(existsSync(paths.logRoot)).toBe(true);
    });

    it('should not throw if directories already exist', () => {
      const resolver = new ProjectPathResolver();
      const projectRoot = join(tempDir, 'existing-project');
      mkdirSync(projectRoot, { recursive: true });

      expect(() => resolver.ensureProjectDirectories(projectRoot)).not.toThrow();
    });
  });

  describe('resolveAllPaths', () => {
    it('should resolve all paths at once', () => {
      const resolver = new ProjectPathResolver();
      const paths = resolver.resolveAllPaths(tempDir);
      const root = resolve(tempDir);

      expect(paths.projectRoot).toBe(root);
      expect(paths.projectDbPath).toBe(join(root, PROJECT_DB_FILE_NAME));
      expect(paths.manifestPath).toBe(join(root, 'project.manifest.json'));
      expect(paths.assetRoot).toBe(join(root, PROJECT_SUBDIRS.assets));
      expect(paths.workflowRoot).toBe(join(root, PROJECT_SUBDIRS.workflows));
      expect(paths.tempRoot).toBe(join(root, PROJECT_SUBDIRS.temp));
      expect(paths.logRoot).toBe(join(root, PROJECT_SUBDIRS.logs));
    });
  });

  describe('validateProjectRoot', () => {
    it('should return valid for existing project root with db', () => {
      const resolver = new ProjectPathResolver();
      const projectRoot = join(tempDir, 'valid-project');
      mkdirSync(projectRoot, { recursive: true });
      writeFileSync(join(projectRoot, PROJECT_DB_FILE_NAME), 'fake db');

      const result = resolver.validateProjectRoot(projectRoot);
      expect(result.valid).toBe(true);
    });

    it('should return valid for non-existent path (valid for creation)', () => {
      const resolver = new ProjectPathResolver();
      const result = resolver.validateProjectRoot(join(tempDir, 'nonexistent'));
      expect(result.valid).toBe(true);
      expect(result.dbExists).toBe(false);
      expect(result.manifestExists).toBe(false);
    });
  });
});
