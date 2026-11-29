import type {
  PromptWorkspaceView,
  PromptWorkspaceDraft,
  PromptWorkspaceApi,
  PromptRequestScope,
} from '@hairuibo/ipc-contracts';
import { draftFromView, compilationOnlyChange } from './promptUiState';

/** Syncs user controls through typed Main operations; it does not interpret facts or IR. */
export async function savePromptDraft(
  view: PromptWorkspaceView,
  draft: PromptWorkspaceDraft,
  targetModelProfileId: string,
  api: Pick<PromptWorkspaceApi, 'COMPILE' | 'BUILD_CONTEXT' | 'SAVE'>,
  scope: () => PromptRequestScope,
): Promise<PromptWorkspaceView> {
  if (JSON.stringify(draft) !== JSON.stringify(draftFromView(view))) {
    if (view.state.director && compilationOnlyChange(draftFromView(view), draft))
      await api.COMPILE({
        ...scope(),
        configuration: draft.configuration,
        ...(targetModelProfileId ? { targetModelProfileId } : {}),
      });
    else await api.BUILD_CONTEXT({ ...scope(), draft });
  }
  return api.SAVE(scope());
}
