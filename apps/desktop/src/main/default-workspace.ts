/**
 * First-launch workspace (M14 startup correction).
 *
 * The application opens straight into the workstation: with no project registered yet, Main creates
 * one default internal workspace through the established Project service, in the application data
 * folder (never the Desktop, never a folder the renderer names), registers it, and stops. It is
 * created only when the registry is empty, so later launches never add another one, and nothing
 * here opens, deletes or rewrites an existing project. The renderer opens the last used project
 * through the ordinary `openProjectById` channel; it never sees a path.
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectRegistryService, ProjectService } from '@hairuibo/project-core';
import { getRegistryDatabase } from './ipc/project-session-access';

export const DEFAULT_WORKSPACE_NAME = '我的工作区';
/** The workstation has both creative platforms (电影台 / 短剧台) inside one project; the type only names its default. */
export const DEFAULT_WORKSPACE_TYPE = 'MOVIE';

type RegistryDb = Awaited<ReturnType<typeof getRegistryDatabase>>;

export interface DefaultWorkspaceDeps {
  readonly registryDb: () => Promise<RegistryDb>;
  readonly projectService: () => Pick<ProjectService, 'create'>;
  /** The application data folder that holds internal workspaces. */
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
  // One creation at a time: a second caller waits for, and shares, the first result.
  inFlight ??= create(deps).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function create(deps: DefaultWorkspaceDeps): Promise<DefaultWorkspaceResult> {
  try {
    const registryDb = await deps.registryDb();
    const registry = new ProjectRegistryService();
    // Any registered project, available or not, means the user already has a workspace: never add one.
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
      // A workspace that cannot be listed or reopened must not stay behind.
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
