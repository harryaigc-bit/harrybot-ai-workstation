import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectRegistryService, ProjectService } from '@hairuibo/project-core';
import { getRegistryDatabase } from './ipc/project-session-access';
export const DEFAULT_WORKSPACE_NAME = '我的工作区';
export const DEFAULT_WORKSPACE_TYPE = 'MOVIE';
type RegistryDb = Awaited<ReturnType<typeof getRegistryDatabase>>;
export interface DefaultWorkspaceDeps {
  readonly registryDb: () => Promise<RegistryDb>;
  readonly projectService: () => Pick<ProjectService, 'create'>;
  readonly workspacesFolder: () => string;
}
export type DefaultWorkspaceResult =
  | { readonly status: 'EXISTING_PROJECTS' }
  | { readonly status: 'CREATED'; readonly projectId: string }
  | { readonly status: 'FAILED'; readonly reason: string };
let inFlight: Promise<DefaultWorkspaceResult> | null = null;
export function ensureDefaultWorkspace(
  deps: DefaultWorkspaceDeps,
): Promise<DefaultWorkspaceResult> {
  inFlight ??= create(deps).finally(() => {
    inFlight = null;
  });
  return inFlight;
}
async function create(deps: DefaultWorkspaceDeps): Promise<DefaultWorkspaceResult> {
  try {
    const registryDb = await deps.registryDb();
    const registry = new ProjectRegistryService();
    if (registry.listRecentProjects(registryDb, { limit: 1 }).length > 0) {
      return { status: 'EXISTING_PROJECTS' };
    }
    const parent = deps.workspacesFolder();
    mkdirSync(parent, { recursive: true });
    const created = await deps.projectService().create({
      name: DEFAULT_WORKSPACE_NAME,
      type: DEFAULT_WORKSPACE_TYPE,
      storageParent: parent,
    });
    try {
      registry.registerProject(created.project.id, created.projectRoot, registryDb);
      registry.updateRecentMetadata(created.project.id, registryDb);
    } catch (error) {
      if (existsSync(created.projectRoot) && created.projectRoot.startsWith(parent)) {
        rmSync(created.projectRoot, { recursive: true, force: true });
      }
      throw error;
    }
    return { status: 'CREATED', projectId: created.project.id };
  } catch (error) {
    return {
      status: 'FAILED',
      reason: error instanceof Error ? error.message : '默认工作区创建失败。',
    };
  }
}
export function defaultWorkspaceDeps(userDataPath: string): DefaultWorkspaceDeps {
  return {
    registryDb: getRegistryDatabase,
    projectService: () => new ProjectService(),
    workspacesFolder: () => join(userDataPath, 'workspaces'),
  };
}
