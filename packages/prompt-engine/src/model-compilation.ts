import { updatePromptConfiguration, type PromptConfiguration } from '@hairuibo/prompt-domain';
import type { ModelAdapterOptions } from '@prompt-skills/h3-prompt-director';
import type { WorkspaceDirectorResult } from './director-bridge';
import type { WorkspacePromptHistory } from './variant-history';
import { createWorkspaceModelAdapter } from './model-selection';
import { compileWorkspaceVariant } from './variant-lifecycle';
export interface WorkspaceModelCompilationInput {
  director: WorkspaceDirectorResult;
  selection: Pick<
    PromptConfiguration,
    'targetModel' | 'modelVersion' | 'outputMode' | 'generationMode' | 'outputLanguages'
  >;
  createdAt: string;
  history?: WorkspacePromptHistory;
  adapterOptions?: ModelAdapterOptions;
  shotId?: string;
}
export async function compileWorkspaceModel(
  input: WorkspaceModelCompilationInput,
): Promise<Awaited<ReturnType<typeof compileWorkspaceVariant>>> {
  const configuration = updatePromptConfiguration(
    input.director.context.configuration,
    input.selection,
  );
  const selected = await createWorkspaceModelAdapter(configuration, input.adapterOptions);
  return compileWorkspaceVariant({
    resultId: input.director.resultId,
    planning: input.director.planning,
    ...(input.director.generationPlanning
      ? { generationPlanning: input.director.generationPlanning }
      : {}),
    context: { ...input.director.context, configuration },
    adapter: selected.adapter,
    adapterOptions: selected.adapterOptions,
    createdAt: input.createdAt,
    ...(input.history ? { history: input.history } : {}),
    ...(input.shotId !== undefined ? { shotId: input.shotId } : {}),
  });
}
