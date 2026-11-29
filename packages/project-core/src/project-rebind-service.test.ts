/**
 * Project Rebind Service Tests
 *
 * Tests rebinding a project to a new path.
 * Uses vi.mock for external dependencies.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ProjectRebindService } from './project-rebind-service';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

// ---- Mocks ----

// Mock @hairuibo/database
const mockRegisteredProject = {
  id: 'reg-1',
  projectId: 'proj-001',
  projectPath: '/old/path',
  lastSeenAt: new Date().toISOString(),
  lastKnownStatus: 'active',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  deletedAt: null,
};

const mockRegistryRepo = {
  findByProjectId: vi.fn().mockReturnValue(mockRegisteredProject),
  update: vi.fn(),
};

vi.mock('@hairuibo/database', () => ({
  DatabaseClient: vi.fn().mockImplementation(() => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    getDb: vi.fn().mockReturnValue({}),
    dispose: vi.fn(),
  })),
  DATABASE_SCOPES: { PROJECT: 'project' },
  // require() dynamic import mock
  RegisteredProjectRepository: vi.fn().mockImplementation(() => mockRegistryRepo),
}));

const mockProject = {
  id: 'proj-001',
  name: 'Test Movie',
  type: 'MOVIE',
  description: null,
  aspectRatio: null,
  resolutionWidth: null,
  resolutionHeight: null,
  targetDurationSec: null,
  targetEpisodeCount: null,
  storagePath: '/new/path',
  projectFormatVersion: 1,
  metadata: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  lastOpenedAt: null,
  archivedAt: null,
  deletedAt: null,
};

const mockProjectRepo = {
  findById: vi.fn().mockReturnValue(mockProject),
  update: vi.fn(),
};

vi.mock('./project-repository', () => ({
  ProjectRepository: vi.fn().mockImplementation(() => mockProjectRepo),
}));

// Mock project-manifest-service
const mockManifest = {
  formatVersion: 1,
  projectId: 'proj-001',
  projectName: 'Test Movie',
  projectType: 'MOVIE',
  storagePath: '/new/path',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

vi.mock('./project-manifest-service', () => ({
  ProjectManifestService: vi.fn().mockImplementation(() => ({
    readManifest: vi.fn().mockReturnValue(mockManifest),
    verifyManifestProjectId: vi.fn(),
    refreshManifest: vi.fn(),
  })),
}));

// Mock project-health-service
vi.mock('./project-health-service', () => ({
  ProjectHealthService: vi.fn().mockImplementation(() => ({
    check: vi.fn().mockReturnValue({ status: 'AVAILABLE', details: {} }),
  })),
}));

// Mock project-operation-lock
const mockLockEntry = {
  operationId: 'lock-rebind-1',
  operationType: 'REBIND_COMMIT',
  projectId: 'proj-001',
  acquiredAt: new Date().toISOString(),
};

vi.mock('./project-operation-lock', () => ({
  ProjectOperationLock: vi.fn().mockImplementation(() => ({
    acquire: vi.fn().mockReturnValue({ acquired: true, lockEntry: mockLockEntry }),
    release: vi.fn(),
    isLocked: vi.fn().mockReturnValue(false),
    getActiveLock: vi.fn().mockReturnValue(null),
  })),
}));

// ---- Tests ----

describe('ProjectRebindService', () => {
  let service: ProjectRebindService;
  let mockRegistryDb: any;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ProjectRebindService();
    mockRegistryDb = {};

    // Reset registry repo mocks
    mockRegistryRepo.findByProjectId.mockReturnValue(mockRegisteredProject);
    mockRegistryRepo.update.mockReturnValue(undefined);

    // Reset project repo mocks
    mockProjectRepo.findById.mockReturnValue(mockProject);
    mockProjectRepo.update.mockReturnValue(undefined);
  });

  // ---- Rebind Success ----

  describe('rebind - success', () => {
    it('should return rebind result on success', async () => {
      const result = await service.rebind({
        projectId: 'proj-001',
        newPath: '/new/path',
        registryDb: mockRegistryDb,
      });

      expect(result.projectId).toBe('proj-001');
      expect(result.previousPath).toBe('/old/path');
      expect(result.newPath).toBe('/new/path');
      expect(result.manifestRefreshed).toBe(true);
    });

    it('should update registry path on success', async () => {
      await service.rebind({
        projectId: 'proj-001',
        newPath: '/new/path',
        registryDb: mockRegistryDb,
      });

      expect(mockRegistryRepo.update).toHaveBeenCalledWith('reg-1', { projectPath: '/new/path' });
    });

    it('should update storagePath in project.db', async () => {
      await service.rebind({
        projectId: 'proj-001',
        newPath: '/new/path',
        registryDb: mockRegistryDb,
      });

      expect(mockProjectRepo.update).toHaveBeenCalledWith('proj-001', { storagePath: '/new/path' });
    });
  });

  // ---- Lock Conflict ----

  describe('rebind - lock conflict', () => {
    it('should throw PROJECT_OPERATION_LOCKED when project is locked', async () => {
      const { ProjectOperationLock } = await import('./project-operation-lock');
      vi.mocked(ProjectOperationLock).mockImplementationOnce(
        () =>
          ({
            acquire: vi.fn().mockReturnValue({
              acquired: false,
              conflictingLock: {
                operationType: 'BACKUP',
                projectId: 'proj-001',
                operationId: 'lock-other',
                acquiredAt: new Date().toISOString(),
              },
            }),
            release: vi.fn(),
            isLocked: vi.fn().mockReturnValue(true),
            getActiveLock: vi.fn(),
          }) as any,
      );

      const lockedService = new ProjectRebindService();

      await expect(
        lockedService.rebind({
          projectId: 'proj-001',
          newPath: '/new/path',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED }),
      );
    });
  });

  // ---- Registry Not Found ----

  describe('rebind - not found in registry', () => {
    it('should throw PROJECT_NOT_FOUND when project not in registry', async () => {
      mockRegistryRepo.findByProjectId.mockReturnValueOnce(null);

      await expect(
        service.rebind({
          projectId: 'proj-unknown',
          newPath: '/new/path',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_NOT_FOUND }));
    });
  });

  // ---- Invalid New Path ----

  describe('rebind - invalid new path', () => {
    it('should throw PROJECT_PATH_INVALID for empty new path', async () => {
      await expect(
        service.rebind({
          projectId: 'proj-001',
          newPath: '',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_PATH_INVALID }),
      );
    });

    it('should throw PROJECT_PATH_INVALID for whitespace-only new path', async () => {
      await expect(
        service.rebind({
          projectId: 'proj-001',
          newPath: '   ',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_PATH_INVALID }),
      );
    });
  });

  // ---- Health Check Failures ----

  describe('rebind - health check failures', () => {
    it('should throw PROJECT_PATH_MISSING when health check returns MISSING', async () => {
      const { ProjectHealthService } = await import('./project-health-service');
      vi.mocked(ProjectHealthService).mockImplementationOnce(
        () =>
          ({
            check: vi.fn().mockReturnValue({ status: 'MISSING', details: {} }),
          }) as any,
      );

      const failService = new ProjectRebindService();

      await expect(
        failService.rebind({
          projectId: 'proj-001',
          newPath: '/nonexistent',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_PATH_MISSING }),
      );
    });

    it('should throw PROJECT_DB_CORRUPT when health check returns INVALID', async () => {
      const { ProjectHealthService } = await import('./project-health-service');
      vi.mocked(ProjectHealthService).mockImplementationOnce(
        () =>
          ({
            check: vi.fn().mockReturnValue({ status: 'INVALID', details: {} }),
          }) as any,
      );

      const failService = new ProjectRebindService();

      await expect(
        failService.rebind({
          projectId: 'proj-001',
          newPath: '/invalid',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_DB_CORRUPT }));
    });

    it('should throw PROJECT_FORMAT_UNSUPPORTED when health check returns UNSUPPORTED_NEWER_VERSION', async () => {
      const { ProjectHealthService } = await import('./project-health-service');
      vi.mocked(ProjectHealthService).mockImplementationOnce(
        () =>
          ({
            check: vi.fn().mockReturnValue({ status: 'UNSUPPORTED_NEWER_VERSION', details: {} }),
          }) as any,
      );

      const failService = new ProjectRebindService();

      await expect(
        failService.rebind({
          projectId: 'proj-001',
          newPath: '/unsupported',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_FORMAT_UNSUPPORTED }),
      );
    });
  });

  // ---- Manifest Issues ----

  describe('rebind - manifest issues', () => {
    it('should throw PROJECT_MANIFEST_INVALID when manifest not found', async () => {
      const { ProjectManifestService } = await import('./project-manifest-service');
      vi.mocked(ProjectManifestService).mockImplementationOnce(
        () =>
          ({
            readManifest: vi.fn().mockReturnValue(null),
            verifyManifestProjectId: vi.fn(),
            refreshManifest: vi.fn(),
          }) as any,
      );

      const failService = new ProjectRebindService();

      await expect(
        failService.rebind({
          projectId: 'proj-001',
          newPath: '/no-manifest',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID }),
      );
    });

    it('should throw when manifest UUID does not match', async () => {
      const { ProjectManifestService } = await import('./project-manifest-service');
      vi.mocked(ProjectManifestService).mockImplementationOnce(
        () =>
          ({
            readManifest: vi.fn().mockReturnValue(mockManifest),
            verifyManifestProjectId: vi.fn().mockImplementation(() => {
              throw new HairuiboError(
                PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
                'Manifest projectId does not match',
              );
            }),
            refreshManifest: vi.fn(),
          }) as any,
      );

      const failService = new ProjectRebindService();

      await expect(
        failService.rebind({
          projectId: 'proj-001',
          newPath: '/uuid-mismatch',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH }));
    });
  });

  // ---- DB Issues ----

  describe('rebind - DB issues', () => {
    it('should throw PROJECT_ID_MISMATCH when project not found in DB', async () => {
      mockProjectRepo.findById.mockReturnValueOnce(null);

      await expect(
        service.rebind({
          projectId: 'proj-001',
          newPath: '/new/path',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow(expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH }));
    });
  });

  // ---- Lock Release ----

  describe('rebind - lock release', () => {
    it('should release operation lock on success', async () => {
      const { ProjectOperationLock } = await import('./project-operation-lock');
      const mockRelease = vi.fn();
      vi.mocked(ProjectOperationLock).mockImplementationOnce(
        () =>
          ({
            acquire: vi.fn().mockReturnValue({ acquired: true, lockEntry: mockLockEntry }),
            release: mockRelease,
            isLocked: vi.fn().mockReturnValue(false),
            getActiveLock: vi.fn(),
          }) as any,
      );

      const lockService = new ProjectRebindService();

      await lockService.rebind({
        projectId: 'proj-001',
        newPath: '/new/path',
        registryDb: mockRegistryDb,
      });

      expect(mockRelease).toHaveBeenCalledWith('proj-001', 'lock-rebind-1');
    });

    it('should release operation lock on failure', async () => {
      const { ProjectOperationLock } = await import('./project-operation-lock');
      const mockRelease = vi.fn();
      vi.mocked(ProjectOperationLock).mockImplementationOnce(
        () =>
          ({
            acquire: vi.fn().mockReturnValue({ acquired: true, lockEntry: mockLockEntry }),
            release: mockRelease,
            isLocked: vi.fn().mockReturnValue(false),
            getActiveLock: vi.fn(),
          }) as any,
      );

      // Make the rebind fail
      mockRegistryRepo.findByProjectId.mockReturnValueOnce(null);

      const lockService = new ProjectRebindService();

      await expect(
        lockService.rebind({
          projectId: 'proj-001',
          newPath: '/new/path',
          registryDb: mockRegistryDb,
        }),
      ).rejects.toThrow();

      expect(mockRelease).toHaveBeenCalledWith('proj-001', 'lock-rebind-1');
    });
  });
});
