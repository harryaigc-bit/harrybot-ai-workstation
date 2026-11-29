/**
 * Writing Desk workspace state IPC handlers — Pre-M14 DEC-03.
 *
 * Sender, open-Project and project-id checks and exact request schemas come from the shared
 * project-scoped registrar. The story must exist in the open Project; the state itself is stored
 * in the application registry (device-local), see `WorkspaceStateService`.
 */

import { WorkspaceStateService } from '@hairuibo/database';
import { requireLiveStory } from '@hairuibo/story-engine';
import { WORKSPACE_CHANNELS as C, WORKSPACE_WRITE_CHANNELS } from '@hairuibo/ipc-contracts';
import { id, obj } from './request-schema';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectScopedDeps,
} from './project-scoped-ipc';
import { getRegistryDatabase } from './project-session-access';

/** Register the workspace state channels. Returns a disposer (tests). */
export function registerWorkspaceHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const write = (channel: string): boolean => WORKSPACE_WRITE_CHANNELS.includes(channel);

  registrar.handle(
    C.WRITING_GET,
    { required: { storyId: id } },
    { write: write(C.WRITING_GET) },
    async ({ request, db }) => {
      const r = request as unknown as { projectId: string; storyId: string };
      requireLiveStory(db, r.projectId, r.storyId);
      return new WorkspaceStateService(await getRegistryDatabase()).getWriting(
        r.projectId,
        r.storyId,
      );
    },
  );

  registrar.handle(
    C.WRITING_SET,
    { required: { storyId: id, state: obj } },
    { write: write(C.WRITING_SET) },
    async ({ request, db }) => {
      const r = request as unknown as { projectId: string; storyId: string; state: unknown };
      requireLiveStory(db, r.projectId, r.storyId);
      return new WorkspaceStateService(await getRegistryDatabase()).setWriting(
        r.projectId,
        r.storyId,
        r.state,
      );
    },
  );

  registrar.handle(
    C.WRITING_CLEAR,
    { required: { storyId: id } },
    { write: write(C.WRITING_CLEAR) },
    async ({ request, db }) => {
      const r = request as unknown as { projectId: string; storyId: string };
      requireLiveStory(db, r.projectId, r.storyId);
      new WorkspaceStateService(await getRegistryDatabase()).clearWriting(r.projectId, r.storyId);
      return { cleared: true };
    },
  );

  return () => registrar.dispose();
}
