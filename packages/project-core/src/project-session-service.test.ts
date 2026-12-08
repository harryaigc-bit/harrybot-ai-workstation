import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ProjectSessionService } from './project-session-service';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
const mockDb = {
  prepare: vi.fn().mockReturnValue({
    get: vi.fn().mockReturnValue(null),
    run: vi.fn(),
    all: vi.fn().mockReturnValue([]),
  }),
};
const mockDbClient = {
  connect: vi.fn(),
  disconnect: vi.fn(),
  getDb: vi.fn().mockReturnValue(mockDb),
  dispose: vi.fn(),
};
vi.mock('@hairuibo/database', () => ({
  DatabaseClient: vi.fn().mockImplementation(() => mockDbClient),
  DATABASE_SCOPES: { PROJECT: 'project', APP_REGISTRY: 'app-registry' },
  MigrationRunner: vi.fn().mockImplementation(() => ({
    run: vi.fn().mockReturnValue({ errors: [] }),
  })),
  getMigrationsForScope: vi.fn().mockReturnValue([]),
  ensurePerformanceIndexes: vi.fn(),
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
  storagePath: '/tmp/test-project',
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
const mockAiSettingsRepo = {
  getByProjectId: vi.fn().mockReturnValue(null),
};
vi.mock('./project-ai-settings-repository', () => ({
  ProjectAISettingsRepository: vi.fn().mockImplementation(() => mockAiSettingsRepo),
}));
vi.mock('./project-health-service', () => ({
  ProjectHealthService: vi.fn().mockImplementation(() => ({
    check: vi.fn().mockReturnValue({ status: 'AVAILABLE', details: {} }),
  })),
  // Export the type for use in the service
}));
vi.mock('./project-operation-lock', () => ({
  ProjectOperationLock: vi.fn().mockImplementation(() => ({
    acquire: vi.fn().mockReturnValue({ acquired: true, lockEntry: { operationId: 'lock-1' } }),
    release: vi.fn(),
    isLocked: vi.fn().mockReturnValue(false),
    getActiveLock: vi.fn().mockReturnValue(null),
  })),
}));
vi.mock('./project-path-resolver', () => ({
  ProjectPathResolver: vi.fn().mockImplementation(() => ({
    getProjectDbPath: vi.fn().mockReturnValue('/tmp/test-project/project.db'),
  })),
}));
describe('ProjectSessionService', () => {
  let service: ProjectSessionService;
  beforeEach(() => {
    vi.clearAllMocks();
    service = new ProjectSessionService();
  });
  describe('initial state', () => {
    it('should not be open initially', () => {
      expect(service.isOpen()).toBe(false);
    });
    it('should have no current context', () => {
      expect(service.getCurrentContext()).toBeNull();
    });
    it('should have no current project ID', () => {
      expect(service.getCurrentProjectId()).toBeNull();
    });
    it('should throw when getting DB with no session', () => {
      expect(() => service.getDb()).toThrow();
    });
  });
  describe('open - validation', () => {
    it('should throw PROJECT_OPEN_FAILED for empty projectId', async () => {
      await expect(service.open({ projectId: '', projectRoot: '/tmp/test' })).rejects.toThrow(
        HairuiboError,
      );
      await expect(service.open({ projectId: '', projectRoot: '/tmp/test' })).rejects.toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_OPEN_FAILED }),
      );
    });
    it('should throw PROJECT_OPEN_FAILED for whitespace-only projectId', async () => {
      await expect(service.open({ projectId: '   ', projectRoot: '/tmp/test' })).rejects.toThrow(
        HairuiboError,
      );
    });
    it('should throw PROJECT_OPEN_FAILED for empty projectRoot', async () => {
      await expect(service.open({ projectId: 'proj-1', projectRoot: '' })).rejects.toThrow(
        HairuiboError,
      );
    });
    it('should throw PROJECT_OPEN_FAILED for whitespace-only projectRoot', async () => {
      await expect(service.open({ projectId: 'proj-1', projectRoot: '   ' })).rejects.toThrow(
        HairuiboError,
      );
    });
  });
  describe('open - already open', () => {
    it('should throw PROJECT_ALREADY_OPEN when a project is already open', async () => {
      await service.open({ projectId: 'proj-1', projectRoot: '/tmp/test' });
      await expect(
        service.open({ projectId: 'proj-2', projectRoot: '/tmp/test2' }),
      ).rejects.toThrow(HairuiboError);
      await expect(
        service.open({ projectId: 'proj-2', projectRoot: '/tmp/test2' }),
      ).rejects.toThrow(
        expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_ALREADY_OPEN }),
      );
    });
  });
  describe('open - success', () => {
    it('should establish session on successful open', async () => {
      const result = await service.open({
        projectId: 'proj-1',
        projectRoot: '/tmp/test-project',
      });
      expect(result.context).toBeDefined();
      expect(result.context.projectId).toBe('proj-1');
      expect(result.context.projectRoot).toBe('/tmp/test-project');
      expect(result.project).toBeDefined();
      expect(result.project.id).toBe('proj-001');
    });
    it('should set isOpen to true after open', async () => {
      await service.open({ projectId: 'proj-1', projectRoot: '/tmp/test' });
      expect(service.isOpen()).toBe(true);
    });
    it('should set current project ID after open', async () => {
      await service.open({ projectId: 'proj-1', projectRoot: '/tmp/test' });
      expect(service.getCurrentProjectId()).toBe('proj-1');
    });
    it('should return current context after open', async () => {
      await service.open({ projectId: 'proj-1', projectRoot: '/tmp/test' });
      const ctx = service.getCurrentContext();
      expect(ctx).not.toBeNull();
      expect(ctx!.projectId).toBe('proj-1');
    });
    it('should update lastOpenedAt on open', async () => {
      await service.open({ projectId: 'proj-1', projectRoot: '/tmp/test' });
      expect(mockProjectRepo.update).toHaveBeenCalledWith(
        'proj-1',
        expect.objectContaining({ lastOpenedAt: expect.any(String) }),
      );
    });
    it('should return AI settings from DB', async () => {
      const mockSettings = {
        id: 'ai-1',
        projectId: 'proj-1',
        defaultTextModelProfileId: 'model-1',
        defaultImageModelProfileId: null,
        defaultRoutingMode: 'MANUAL',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      mockAiSettingsRepo.getByProjectId.mockReturnValueOnce(mockSettings);
      const result = await service.open({
        projectId: 'proj-1',
        projectRoot: '/tmp/test',
      });
      expect(result.aiSettings).toEqual(mockSettings);
    });
    it('should return null AI settings when not found', async () => {
      mockAiSettingsRepo.getByProjectId.mockReturnValueOnce(null);
      const result = await service.open({
        projectId: 'proj-1',
        projectRoot: '/tmp/test',
      });
      expect(result.aiSettings).toBeNull();
    });
  });
  describe('open - health check failures', () => {
    it('should throw PROJECT_PATH_MISSING when health check returns MISSING', async () => {
      const { ProjectHealthService } = await import('./project-health-service');
      vi.mocked(ProjectHealthService).mockImplementationOnce(
        () =>
          ({
            check: vi.fn().mockReturnValue({ status: 'MISSING', details: {} }),
          }) as any,
      );
      const failService = new ProjectSessionService();
      await expect(
        failService.open({ projectId: 'proj-1', projectRoot: '/nonexistent' }),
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
      const failService = new ProjectSessionService();
      await expect(
        failService.open({ projectId: 'proj-1', projectRoot: '/invalid' }),
      ).rejects.toThrow(expect.objectContaining({ code: PROJECT_ERROR_CODES.PROJECT_DB_CORRUPT }));
    });
    it('should skip health check when skipHealthCheck is true', async () => {
      const { ProjectHealthService } = await import('./project-health-service');
      vi.mocked(ProjectHealthService).mockImplementationOnce(
        () =>
          ({
            check: vi.fn().mockReturnValue({ status: 'MISSING', details: {} }),
          }) as any,
      );
      const skipService = new ProjectSessionService();
      const result = await skipService.open({
        projectId: 'proj-1',
        projectRoot: '/tmp/test',
        skipHealthCheck: true,
      });
      expect(result.context).toBeDefined();
    });
  });
  describe('close', () => {
    it('should return without error when no session is open', async () => {
      await service.close();
    });
    it('should clear session on close', async () => {
      await service.open({ projectId: 'proj-1', projectRoot: '/tmp/test' });
      expect(service.isOpen()).toBe(true);
      await service.close();
      expect(service.isOpen()).toBe(false);
      expect(service.getCurrentContext()).toBeNull();
      expect(service.getCurrentProjectId()).toBeNull();
    });
    it('should dispose DB client on close', async () => {
      await service.open({ projectId: 'proj-1', projectRoot: '/tmp/test' });
      await service.close();
      expect(mockDbClient.dispose).toHaveBeenCalled();
    });
  });
  describe('switch', () => {
    it('should open new project when no current session', async () => {
      const result = await service.switch({
        projectId: 'proj-1',
        projectRoot: '/tmp/test',
      });
      expect(result.context.projectId).toBe('proj-1');
    });
    it('should close current and open new project', async () => {
      await service.open({ projectId: 'proj-1', projectRoot: '/tmp/test1' });
      const result = await service.switch({
        projectId: 'proj-2',
        projectRoot: '/tmp/test2',
      });
      expect(result.context.projectId).toBe('proj-2');
      expect(service.getCurrentProjectId()).toBe('proj-2');
    });
  });
  describe('getSessionState', () => {
    it('should return the session state instance', () => {
      const state = service.getSessionState();
      expect(state).toBeDefined();
      expect(state.isOpen).toBe(false);
    });
  });
});
