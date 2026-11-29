import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DATABASE_SCOPES,
  DatabaseClient,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ProjectRegistryService, ProjectService } from '@hairuibo/project-core';
import {
  DEFAULT_WORKSPACE_NAME,
  DEFAULT_WORKSPACE_TYPE,
  ensureDefaultWorkspace,
} from './default-workspace';
import type { DefaultWorkspaceDeps } from './default-workspace';

let base: string;
let registry: DatabaseClient;

function deps(overrides: Partial<DefaultWorkspaceDeps> = {}): DefaultWorkspaceDeps {
  return {
    registryDb: async () => registry.getDb(),
    projectService: () => new ProjectService(),
    workspacesFolder: () => join(base, 'userData', 'workspaces'),
    ...overrides,
  };
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'hairuibo-default-workspace-'));
  const directoryPath = join(base, 'registry');
  mkdirSync(directoryPath, { recursive: true });
  registry = new DatabaseClient({ scope: DATABASE_SCOPES.APP_REGISTRY, directoryPath });
  registry.connect();
  const result = new MigrationRunner().run(
    registry.getDb(),
    getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY),
  );
  expect(result.errors).toEqual([]);
});
afterEach(() => {
  registry.disconnect();
  rmSync(base, { recursive: true, force: true });
});

describe('default workspace (first launch)', () => {
  it('creates one workspace in the application data folder, registers it, and never opens or lists a path', async () => {
    const result = await ensureDefaultWorkspace(deps());
    expect(result.status).toBe('CREATED');
    const listed = new ProjectRegistryService().listRecentProjects(registry.getDb(), { limit: 10 });
    expect(listed).toHaveLength(1);
    const root = listed[0]?.registration.projectPath ?? '';
    expect(root.startsWith(join(base, 'userData', 'workspaces'))).toBe(true);
    expect(existsSync(join(root, 'project.db'))).toBe(true);
    expect(readdirSync(join(base, 'userData', 'workspaces'))).toHaveLength(1);
    // the project is a normal Movie project named for the workspace
    const verify = new DatabaseClient({
      scope: DATABASE_SCOPES.PROJECT,
      directoryPath: root,
      readonly: true,
    });
    verify.connect();
    const row = verify.getDb().prepare('SELECT name, type FROM t_project').get() as {
      name: string;
      type: string;
    };
    verify.disconnect();
    expect(row).toEqual({ name: DEFAULT_WORKSPACE_NAME, type: DEFAULT_WORKSPACE_TYPE });
  });

  it('creates it only once: later launches and concurrent callers add nothing', async () => {
    const [first, second] = await Promise.all([
      ensureDefaultWorkspace(deps()),
      ensureDefaultWorkspace(deps()),
    ]);
    expect([first.status, second.status]).toEqual(['CREATED', 'CREATED']);
    expect(await ensureDefaultWorkspace(deps())).toEqual({ status: 'EXISTING_PROJECTS' });
    expect(readdirSync(join(base, 'userData', 'workspaces'))).toHaveLength(1);
    expect(
      new ProjectRegistryService().listRecentProjects(registry.getDb(), { limit: 10 }),
    ).toHaveLength(1);
  });

  it('adds nothing when the user already has a registered project, even one that is no longer available', async () => {
    const lost = join(base, 'gone', 'proj');
    new ProjectRegistryService().registerProject(
      '11111111-1111-4111-8111-111111111111',
      lost,
      registry.getDb(),
    );
    expect(await ensureDefaultWorkspace(deps())).toEqual({ status: 'EXISTING_PROJECTS' });
    expect(existsSync(join(base, 'userData', 'workspaces'))).toBe(false);
  });

  it('reports a failure without throwing and leaves nothing half-registered', async () => {
    const result = await ensureDefaultWorkspace(
      deps({
        projectService: () => ({
          create: async () => {
            throw new Error('磁盘已满');
          },
        }),
      }),
    );
    expect(result).toEqual({ status: 'FAILED', reason: '磁盘已满' });
    expect(
      new ProjectRegistryService().listRecentProjects(registry.getDb(), { limit: 10 }),
    ).toHaveLength(0);
  });
});
