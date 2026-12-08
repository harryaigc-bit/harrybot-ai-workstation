import { emitStructureChanged } from '../../shell/structure-events';
import { WorkIntroPage } from '../../work-intro/WorkIntroPage';
import { useSaveTracker } from '../../work-intro/use-save-tracker';
import type { IntroSaveStatus } from '../../work-intro/use-save-tracker';
import { useEffect } from 'react';
import type { WorkCategoryDto } from '@hairuibo/ipc-contracts';
export function IntroPane({
  projectId,
  storyId,
  category,
  readOnly = false,
  onOpenWriting,
  onRenamed,
  onSaveStatus,
}: {
  readonly projectId: string;
  readonly storyId: string;
  readonly category?: WorkCategoryDto;
  readonly readOnly?: boolean;
  readonly onOpenWriting: () => void;
  readonly onRenamed?: () => void;
  readonly onSaveStatus?: (status: IntroSaveStatus) => void;
}): React.ReactElement {
  const { status, trackSave } = useSaveTracker();
  useEffect(() => {
    onSaveStatus?.(status);
  }, [status, onSaveStatus]);
  return (
    <WorkIntroPage
      host="portfolio"
      projectId={projectId}
      storyId={storyId}
      category={category}
      readOnly={readOnly}
      trackSave={trackSave}
      onOpenWriting={onOpenWriting}
      renameWork={async (title) => {
        await trackSave(window.hairuiboAPI.renameWork({ projectId, storyId, title }));
        onRenamed?.();
        emitStructureChanged({ projectId, storyId, scope: 'work', source: 'portfolio' });
      }}
    />
  );
}
