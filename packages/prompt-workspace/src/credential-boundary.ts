import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { DirectorCorePublicApi } from '@hairuibo/prompt-engine';
import type { PromptWorkspaceState } from './workspace-state';

/** Only Core Prompt Version subtrees may contain Core's recognized model reference tokens. */
export function assertWorkspaceCredentialBoundary(
  state: PromptWorkspaceState,
  core: DirectorCorePublicApi,
): void {
  const { history, executionPackages, ...workspaceFields } = state;
  const { core: archive, ...historyFields } = history;
  const { versions, ...archiveFields } = archive;
  core.assertNoCredentials(workspaceFields);
  core.assertNoCredentials(historyFields);
  core.assertNoCredentials(archiveFields);
  const inspect = (version: unknown): void => {
    if (core.findPromptCredentialKeys(version).length) invalid();
  };
  for (const version of versions) inspect(version);
  for (const pkg of executionPackages) {
    const { promptVersion, ...packageFields } = pkg;
    core.assertNoCredentials(packageFields);
    inspect(promptVersion);
  }
  function invalid(): never {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_PERSISTENCE_INVALID,
      'Credentials are forbidden in persisted Prompt Workspace state.',
    );
  }
}
