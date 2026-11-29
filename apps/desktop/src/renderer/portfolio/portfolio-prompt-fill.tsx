import type { WorkspaceDirectorResult } from '@hairuibo/prompt-domain';
import { PortfolioPromptSaveDialog } from './portfolio-prompt-save';
export function PortfolioPromptFillDialog({
  director,
  versionIds,
  onClose,
}: {
  director: WorkspaceDirectorResult;
  versionIds: string[];
  onClose(): void;
}): React.ReactElement {
  return (
    <PortfolioPromptSaveDialog
      projectId={director.context.coreContext.project?.id ?? ''}
      versionId={versionIds[0] ?? ''}
      focusWorkId={director.portfolioFill?.workId}
      initialDivisionId={director.portfolioFill?.actOrEpisodeId}
      generatedResult={
        director.resultId
          ? {
              resultId: director.resultId,
              versionIds,
              durationSeconds: director.planning.directorIR.legacy.segments.reduce(
                (sum, clip) => sum + clip.durationSeconds,
                0,
              ),
              ...(director.portfolioFill?.targets.length
                ? { targetSegmentCount: director.portfolioFill.targets.length }
                : {}),
            }
          : undefined
      }
      onClose={onClose}
    />
  );
}
