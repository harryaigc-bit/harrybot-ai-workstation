import type { PromptWorkspaceDraft, PromptWorkspaceState } from '@hairuibo/prompt-domain';

export function populatedState(
  draft: PromptWorkspaceDraft,
): Promise<PromptWorkspaceState & { history: NonNullable<PromptWorkspaceState['history']> }>;
