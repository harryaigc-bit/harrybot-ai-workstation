import type { PromptWorkspaceView } from '@hairuibo/ipc-contracts';
import type { PromptUiState } from './promptUiState';
export function nextPromptVersionSelection(
  state: PromptUiState,
  view: PromptWorkspaceView,
): string {
  const latest = view.state.history.core.versions.at(-1);
  const previous = state.view?.state.history.core.versions.at(-1);
  return latest?.id !== previous?.id ? (latest?.id ?? '') : state.selectedVersionId;
}
